// SPDX-License-Identifier: GPL-3.0-or-later
// Live session view: what each running Claude Code session is doing, read
// from Claude Code's own transcript (~/.claude/projects/*/<session>.jsonl).
//
// For the latest prompt of each live session it lists the steps (files read,
// commands run, searches...) and the files edited with +N −M; tap a file to
// see its diff. Live sessions are the ones the status hook has heard from in
// the last 30 minutes (~/.cache/claude-island/sessions).
//
// Light on CPU: nothing is read while the dropdown is closed. While it is
// open, only the last 512 KB of each transcript is read, and again at most
// once a second while it changes.
//
// Follows Coucou's session ticker (https://github.com/Louis-CFM/coucou,
// MIT, Copyright (c) 2026 Louis Raillé); no code from it is used here.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {WORK_DIR} from './ask.js';

const SESSIONS_DIR = GLib.build_filenamev([GLib.get_user_cache_dir(), 'claude-island', 'sessions']);
const PROJECTS_DIR = GLib.build_filenamev([GLib.get_home_dir(), '.claude', 'projects']);
const LIVE_S = 30 * 60;           // same as the status hook's stale limit
const MAX_SESSIONS = 3;
const TAIL_BYTES = 512 * 1024;
const MAX_STEPS = 6;
const MAX_DIFF_LINES = 400;
const SESSION_ID = /^[A-Za-z0-9_.-]+$/;

const STATE_TEXT = {working: 'working', waiting: 'needs you', done: 'done', idle: 'idle'};

const base = p => GLib.path_get_basename(String(p ?? ''));

function oneLine(text, max = 80) {
    const s = String(text ?? '').replace(/\s+/g, ' ').trim();
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// A tool call in plain words.
function describeStep(name, input = {}) {
    switch (name) {
    case 'Read': return `Read ${base(input.file_path)}`;
    case 'Edit':
    case 'MultiEdit': return `Edited ${base(input.file_path)}`;
    case 'Write': return `Wrote ${base(input.file_path)}`;
    case 'NotebookEdit': return `Edited ${base(input.notebook_path)}`;
    case 'Bash': return input.description ? oneLine(input.description, 60) : `Ran ${oneLine(input.command, 60)}`;
    case 'Grep': return `Searched for “${oneLine(input.pattern, 40)}”`;
    case 'Glob': return `Looked for ${oneLine(input.pattern, 40)}`;
    case 'WebFetch': return `Opened ${/^https?:\/\/([^/?#]+)/i.exec(input.url ?? '')?.[1] ?? 'a web page'}`;
    case 'WebSearch': return `Searched the web for “${oneLine(input.query, 40)}”`;
    case 'Task':
    case 'Agent': return `Started a helper: ${oneLine(input.description, 50)}`;
    case 'TodoWrite': return 'Updated its to-do list';
    case 'AskUserQuestion': return 'Asked you a question';
    default: return name.startsWith('mcp__') ? `Used ${name.split('__').slice(1).join(' ')}` : `Used ${name}`;
    }
}

// The text of a user prompt (not a tool result), or null.
function promptText(msg) {
    const c = msg?.content;
    if (typeof c === 'string')
        return c;
    if (Array.isArray(c)) {
        if (c.some(x => x?.type === 'tool_result'))
            return null;
        const t = c.find(x => x?.type === 'text');
        return t?.text ?? null;
    }
    return null;
}

/**
 * Parse the end of a transcript: the latest prompt, its steps and edits.
 * @returns {{cwd, prompt, steps: string[], edits: {file, added, removed, lines}[]}}
 */
export function parseTranscript(text) {
    let cwd = '';
    const newTurn = prompt => ({prompt, steps: [], calls: new Map(), edits: new Map()});
    // A long turn can start before the part that was read: show its steps
    // anyway, without the prompt.
    let turn = newTurn('');
    for (const line of text.split('\n')) {
        if (!line.startsWith('{'))
            continue;
        let d;
        try {
            d = JSON.parse(line);
        } catch (e) {
            continue; // the cut-off first line, or one being written
        }
        if (d.cwd)
            cwd = d.cwd;
        if (d.isSidechain)
            continue;
        if (d.type === 'user') {
            const p = promptText(d.message);
            if (p !== null && !d.isMeta && !d.toolUseResult) {
                // Commands and other wrapped input start with "<".
                if (!p.trimStart().startsWith('<'))
                    turn = newTurn(oneLine(p, 120));
                continue;
            }
            const r = d.toolUseResult;
            if (r && typeof r === 'object' && r.filePath) {
                let lines = [];
                if (Array.isArray(r.structuredPatch) && r.structuredPatch.length) {
                    for (const h of r.structuredPatch) {
                        lines.push(`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`);
                        lines.push(...(h.lines ?? []));
                    }
                } else if (r.type === 'create' && typeof r.content === 'string') {
                    lines = r.content.replace(/\n$/, '').split('\n').map(l => `+${l}`);
                }
                if (!lines.length)
                    continue;
                const e = turn.edits.get(r.filePath) ?? {file: r.filePath, added: 0, removed: 0, lines: []};
                for (const l of lines) {
                    if (l.startsWith('+'))
                        e.added++;
                    else if (l.startsWith('-'))
                        e.removed++;
                }
                e.lines.push(...lines);
                turn.edits.set(r.filePath, e);
            }
        } else if (d.type === 'assistant') {
            for (const c of d.message?.content ?? []) {
                if (c?.type === 'tool_use' && !turn.calls.has(c.id)) {
                    turn.calls.set(c.id, true);
                    turn.steps.push(describeStep(String(c.name ?? 'a tool'), c.input ?? {}));
                }
            }
        }
    }
    return {
        cwd,
        prompt: turn.prompt,
        steps: turn.steps.slice(-MAX_STEPS),
        stepCount: turn.steps.length,
        edits: [...turn.edits.values()],
    };
}

// The folder the session started in, from the transcript's first lines
// (later lines follow wherever its commands cd to).
function startFolder(path) {
    const stream = Gio.File.new_for_path(path).read(null);
    try {
        const text = new TextDecoder().decode(stream.read_bytes(16384, null).toArray());
        return /"cwd":"((?:[^"\\]|\\.)*)"/.exec(text)?.[1]?.replace(/\\(.)/g, '$1') ?? '';
    } finally {
        stream.close(null);
    }
}

function readTail(path) {
    const file = Gio.File.new_for_path(path);
    const size = file.query_info('standard::size', Gio.FileQueryInfoFlags.NONE, null).get_size();
    const stream = file.read(null);
    try {
        const from = Math.max(0, size - TAIL_BYTES);
        if (from > 0)
            stream.seek(from, GLib.SeekType.SET, null);
        const bytes = stream.read_bytes(size - from, null);
        return new TextDecoder().decode(bytes.toArray());
    } finally {
        stream.close(null);
    }
}

function diffMarkup(lines) {
    const esc = s => GLib.markup_escape_text(s, -1);
    const shown = lines.slice(0, MAX_DIFF_LINES).map(l => {
        if (l.startsWith('@@'))
            return `<span foreground="#8a93b8">${esc(l)}</span>`;
        if (l.startsWith('+'))
            return `<span foreground="#7ee08a">${esc(l)}</span>`;
        if (l.startsWith('-'))
            return `<span foreground="#ff8a80">${esc(l)}</span>`;
        return `<span foreground="#b8bccc">${esc(l)}</span>`;
    });
    if (lines.length > MAX_DIFF_LINES)
        shown.push(`<i>… ${lines.length - MAX_DIFF_LINES} more lines</i>`);
    return shown.join('\n');
}

function ago(unixS) {
    const s = Math.max(0, Math.floor(Date.now() / 1000) - unixS);
    if (s < 60)
        return 'just now';
    if (s < 3600)
        return `${Math.floor(s / 60)} min ago`;
    return `${Math.floor(s / 3600)} h ago`;
}

export const SessionView = GObject.registerClass({
    Signals: {'resized': {}},
}, class SessionView extends St.BoxLayout {
    _init() {
        super._init({
            style_class: 'claude-island-sessions',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
        });
        this._active = false;
        this._monitors = [];
        this._refreshId = 0;
        this._transcripts = new Map(); // session id -> path
        this._folders = new Map();     // session id -> folder it started in
        this._openDiff = null;         // `${sid}:${file}` shown expanded
        this._key = '';

        this._list = new St.BoxLayout({
            style_class: 'claude-island-sessions-list',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._scroll = new St.ScrollView({
            style_class: 'claude-island-sessions-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            child: this._list,
        });
        this.add_child(this._scroll);
        this.connect('destroy', () => this.setActive(false));
    }

    /** Watch while the dropdown is open; sleep while it's closed. */
    setActive(active) {
        if (active === this._active)
            return;
        this._active = active;
        if (active) {
            this._refresh();
        } else {
            this._unwatch();
            if (this._refreshId)
                GLib.source_remove(this._refreshId);
            this._refreshId = 0;
        }
    }

    _queueRefresh() {
        if (this._refreshId || !this._active)
            return;
        this._refreshId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 1000, () => {
            this._refreshId = 0;
            this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    _unwatch() {
        for (const m of this._monitors)
            m.cancel();
        this._monitors = [];
    }

    _watch(path) {
        try {
            const file = Gio.File.new_for_path(path);
            const m = GLib.file_test(path, GLib.FileTest.IS_DIR)
                ? file.monitor_directory(Gio.FileMonitorFlags.NONE, null)
                : file.monitor_file(Gio.FileMonitorFlags.NONE, null);
            m.connect('changed', () => this._queueRefresh());
            this._monitors.push(m);
        } catch (e) {
            // missing: nothing to watch
        }
    }

    // Live sessions, most recent first: [{sid, state, time}]
    _liveSessions() {
        const now = Math.floor(Date.now() / 1000);
        const out = [];
        try {
            const dir = Gio.File.new_for_path(SESSIONS_DIR);
            const iter = dir.enumerate_children('standard::name,time::modified', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = iter.next_file(null))) {
                const sid = info.get_name();
                const time = info.get_modification_date_time()?.to_unix() ?? 0;
                if (!SESSION_ID.test(sid) || sid.startsWith('.') || now - time > LIVE_S)
                    continue;
                let state = 'idle';
                try {
                    const [, bytes] = dir.get_child(sid).load_contents(null);
                    state = new TextDecoder().decode(bytes).trim();
                } catch (e) {
                    continue;
                }
                out.push({sid, state, time});
            }
            iter.close(null);
        } catch (e) {
            // no sessions yet
        }
        return out.sort((a, b) => b.time - a.time).slice(0, MAX_SESSIONS);
    }

    _transcriptFor(sid) {
        const known = this._transcripts.get(sid);
        if (known && GLib.file_test(known, GLib.FileTest.EXISTS))
            return known;
        try {
            const iter = Gio.File.new_for_path(PROJECTS_DIR)
                .enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = iter.next_file(null))) {
                if (info.get_file_type() !== Gio.FileType.DIRECTORY)
                    continue;
                const path = GLib.build_filenamev([PROJECTS_DIR, info.get_name(), `${sid}.jsonl`]);
                if (GLib.file_test(path, GLib.FileTest.EXISTS)) {
                    iter.close(null);
                    this._transcripts.set(sid, path);
                    return path;
                }
            }
            iter.close(null);
        } catch (e) {
            // no projects folder
        }
        return null;
    }

    _refresh() {
        if (!this._active)
            return;
        const sessions = [];
        for (const s of this._liveSessions()) {
            const path = this._transcriptFor(s.sid);
            if (!path)
                continue;
            try {
                const parsed = parseTranscript(readTail(path));
                this._folders.set(s.sid, this._folders.get(s.sid) || startFolder(path) || parsed.cwd);
                sessions.push({...s, path, ...parsed, cwd: this._folders.get(s.sid)});
            } catch (e) {
                // unreadable right now; try again on the next change
            }
        }

        // Watch the sessions folder and the transcripts on show.
        const watchKey = [SESSIONS_DIR, ...sessions.map(s => s.path)].join('|');
        if (watchKey !== this._watchKey || !this._monitors.length) {
            this._unwatch();
            this._watch(SESSIONS_DIR);
            for (const s of sessions)
                this._watch(s.path);
            this._watchKey = watchKey;
        }

        const key = JSON.stringify(sessions.map(s => [s.sid, s.state, s.prompt, s.stepCount, s.steps,
            s.edits.map(e => [e.file, e.added, e.removed])])) + this._openDiff;
        if (key === this._key)
            return;
        this._key = key;
        this._render(sessions);
    }

    _render(sessions) {
        this._list.destroy_all_children();
        for (const s of sessions)
            this._list.add_child(this._sessionBox(s));
        this.visible = sessions.length > 0;
        this.emit('resized');
    }

    _sessionBox(s) {
        const box = new St.BoxLayout({
            style_class: 'claude-island-session',
            orientation: Clutter.Orientation.VERTICAL,
        });
        const head = new St.BoxLayout({style_class: 'claude-island-session-head'});
        head.add_child(new St.Widget({
            style_class: `claude-island-session-dot ${STATE_TEXT[s.state] ? s.state : 'idle'}`,
            y_align: Clutter.ActorAlign.CENTER,
        }));
        const name = new St.Label({
            // The dropdown's own questions run in its private folder.
            text: s.cwd === WORK_DIR ? 'Quick ask' : base(s.cwd) || 'Claude Code',
            style_class: 'claude-island-session-name',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        head.add_child(name);
        head.add_child(new St.Label({
            text: `${STATE_TEXT[s.state] ?? s.state} · ${ago(s.time)}`,
            style_class: 'claude-island-session-state',
            y_align: Clutter.ActorAlign.CENTER,
        }));
        box.add_child(head);

        if (s.prompt) {
            const prompt = new St.Label({text: `“${s.prompt}”`, style_class: 'claude-island-session-prompt'});
            prompt.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            box.add_child(prompt);
        }
        if (s.stepCount > s.steps.length) {
            box.add_child(new St.Label({
                text: `… ${s.stepCount - s.steps.length} earlier steps`,
                style_class: 'claude-island-session-more',
            }));
        }
        s.steps.forEach((step, i) => {
            const last = i === s.steps.length - 1 && s.state === 'working';
            const label = new St.Label({
                text: `${last ? '▸' : '·'} ${step}`,
                style_class: `claude-island-session-step${last ? ' current' : ''}`,
            });
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            box.add_child(label);
        });

        for (const e of s.edits) {
            const id = `${s.sid}:${e.file}`;
            const open = this._openDiff === id;
            const row = new St.Button({
                style_class: 'claude-island-session-edit',
                can_focus: true,
                x_expand: true,
                accessible_name: `${base(e.file)}, ${e.added} added, ${e.removed} removed. Show the diff.`,
            });
            const inner = new St.BoxLayout({x_expand: true});
            const file = new St.Label({
                text: `${open ? '▾' : '▸'} ${base(e.file)}`,
                style_class: 'claude-island-session-file',
                x_expand: true,
            });
            file.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
            inner.add_child(file);
            inner.add_child(new St.Label({text: `+${e.added}`, style_class: 'claude-island-session-added'}));
            inner.add_child(new St.Label({text: `−${e.removed}`, style_class: 'claude-island-session-removed'}));
            row.child = inner;
            row.connect('clicked', () => {
                this._openDiff = open ? null : id;
                this._key = '';
                this._refresh();
            });
            box.add_child(row);
            if (open) {
                const diff = new St.Label({style_class: 'claude-island-session-diff'});
                diff.clutter_text.set_markup(diffMarkup(e.lines));
                diff.clutter_text.line_wrap = true;
                diff.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
                diff.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
                box.add_child(new St.Label({
                    text: e.file,
                    style_class: 'claude-island-session-path',
                }));
                box.add_child(diff);
            }
        }
        return box;
    }
});
