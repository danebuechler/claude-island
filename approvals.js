// SPDX-License-Identifier: GPL-3.0-or-later
// Claude's permission requests, answered from the dropdown.
//
// permission-hook.sh drops each request into PERMISSION_DIR as <id>.json and
// waits for <id>.answer. Requests come from two places:
//   p-<id>  the dropdown's own `claude -p` runs
//   s-<id>  any Claude Code session (the hook in ~/.claude/settings.json),
//           which also shows its own prompt in the terminal
// While Claude Island runs it keeps GNOME Shell's process id in .listening;
// without it the --all hook steps aside and Claude asks in the terminal.
//
// The Always and "reply in terminal" choices follow Coucou
// (https://github.com/Louis-CFM/coucou, MIT, Copyright (c) 2026 Louis Raillé).

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

export const PERMISSION_DIR = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'claude-island', 'permissions']);
const LISTENING = GLib.build_filenamev([PERMISSION_DIR, '.listening']);

function hookReply(decision) {
    return JSON.stringify({hookSpecificOutput: {hookEventName: 'PermissionRequest', decision}});
}

/** One "don't ask again" rule from Claude, in plain words. */
export function describeSuggestion(s) {
    const where = {
        session: 'this session',
        localSettings: 'this project',
        projectSettings: 'this project (shared)',
        userSettings: 'all projects',
    }[s.destination] ?? 'this session';
    switch (s.type) {
    case 'addRules': {
        const rules = (s.rules ?? []).map(r => r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName);
        return `${s.behavior === 'deny' ? 'deny' : 'allow'} ${rules.join(', ')} in ${where}`;
    }
    case 'addDirectories':
        return `allow access to ${(s.directories ?? []).join(', ')} in ${where}`;
    case 'setMode':
        return s.mode === 'acceptEdits' ? `accept all edits in ${where}` : `switch to ${s.mode} mode`;
    default:
        return `${s.type} in ${where}`;
    }
}

export class ApprovalBroker {
    constructor() {
        this._requests = [];
        this._key = '';
        this._listeners = new Set();
        this._scanId = 0;

        GLib.mkdir_with_parents(PERMISSION_DIR, 0o700);
        // Private, whatever it was before.
        GLib.chmod(PERMISSION_DIR, 0o700);
        this._dir = Gio.File.new_for_path(PERMISSION_DIR);
        // Clear what earlier runs left behind: requests whose hook has
        // ended. A hook that is still waiting (the phone may be answering
        // it while the screen was locked) and the phone bridge's own
        // .listening-bridge are kept.
        this._eachFile(name => {
            if (name === '.listening-bridge')
                return;
            const pid = /^[ps]-[0-9]+-([0-9]+)\.(json|answer)$/.exec(name)?.[1];
            if (pid && GLib.file_test(`/proc/${pid}`, GLib.FileTest.EXISTS))
                return;
            this._dir.get_child(name).delete(null);
        });
        this._monitor = this._dir.monitor_directory(Gio.FileMonitorFlags.NONE, null);
        this._monitor.connect('changed', () => this._queueScan());
        const pid = new Gio.Credentials().get_unix_pid();
        GLib.file_set_contents(LISTENING, `${pid}`);
        this._scan();
    }

    /** Pending requests, oldest first: {id, origin, tool, input, cwd, suggestions}. */
    get requests() {
        return this._requests;
    }

    /** Call fn(requests) whenever they change. Returns a function that stops it. */
    watch(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    }

    _queueScan() {
        if (this._scanId)
            return;
        this._scanId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
            this._scanId = 0;
            this._scan();
            return GLib.SOURCE_REMOVE;
        });
    }

    _scan() {
        const requests = [];
        this._eachFile(name => {
            if (!name.endsWith('.json') || !/^[ps]-[0-9]+-[0-9]+\.json$/.test(name))
                return;
            const id = name.slice(0, -'.json'.length);
            if (GLib.file_test(GLib.build_filenamev([PERMISSION_DIR, `${id}.answer`]), GLib.FileTest.EXISTS))
                return; // answered, the hook is about to clean up
            try {
                const [, bytes] = this._dir.get_child(name).load_contents(null);
                const req = JSON.parse(new TextDecoder().decode(bytes));
                requests.push({
                    id,
                    origin: id.startsWith('p-') ? 'panel' : 'session',
                    tool: req.tool_name ?? 'a tool',
                    input: req.tool_input ?? {},
                    cwd: req.cwd ?? '',
                    suggestions: Array.isArray(req.permission_suggestions) ? req.permission_suggestions : [],
                });
            } catch (e) {
                // half-written or unreadable: skip, the next event rescans
            }
        });
        // Oldest first: ids start with the time in nanoseconds.
        const time = r => BigInt(r.id.split('-')[1]);
        requests.sort((a, b) => (time(a) < time(b) ? -1 : time(a) > time(b) ? 1 : 0));

        const key = requests.map(r => r.id).join(',');
        if (key === this._key)
            return;
        this._key = key;
        this._requests = requests;
        for (const fn of this._listeners)
            fn(requests);
    }

    /**
     * Answer a request.
     * @param {string} id
     * @param {'allow'|'always'|'deny'|'terminal'} choice
     */
    answer(id, choice) {
        const req = this._requests.find(r => r.id === id);
        if (!req)
            return;
        let text;
        if (choice === 'terminal')
            text = 'pass';
        else if (choice === 'deny')
            text = hookReply({behavior: 'deny', message: 'The user chose Deny in Claude Island.'});
        else if (choice === 'always' && req.suggestions.length)
            text = hookReply({behavior: 'allow', updatedPermissions: req.suggestions});
        else
            text = hookReply({behavior: 'allow'});
        this._write(id, text);
        this._scan();
    }

    /**
     * Answer Claude's question(s) (AskUserQuestion).
     * @param {string} id
     * @param {object} answers - {question text: answer}
     */
    answerQuestions(id, answers) {
        const req = this._requests.find(r => r.id === id);
        if (!req)
            return;
        this._write(id, hookReply({behavior: 'allow', updatedInput: {...req.input, answers}}));
        this._scan();
    }

    /** Leave Claude's question unanswered. */
    skipQuestions(id) {
        if (!this._requests.some(r => r.id === id))
            return;
        this._write(id, hookReply({behavior: 'deny', message: 'The user skipped these questions in Claude Island.'}));
        this._scan();
    }

    /** Deny everything the dropdown's own run left waiting (it ended). */
    denyPanel() {
        for (const r of this._requests) {
            if (r.origin === 'panel')
                this._write(r.id, 'deny');
        }
        this._scan();
    }

    _write(id, text) {
        try {
            GLib.file_set_contents(GLib.build_filenamev([PERMISSION_DIR, `${id}.answer`]), text);
        } catch (e) {
            logError(e, 'Claude Island: could not answer permission request');
        }
    }

    _eachFile(fn) {
        try {
            const iter = this._dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = iter.next_file(null))) {
                try {
                    fn(info.get_name());
                } catch (e) {
                    // the hook removed it meanwhile
                }
            }
            iter.close(null);
        } catch (e) {
            // directory missing
        }
    }

    destroy() {
        // Terminal sessions go back to asking in the terminal; the dropdown's
        // own runs are stopped (and their requests denied) by the runner.
        GLib.unlink(LISTENING);
        this.denyPanel();
        if (this._scanId)
            GLib.source_remove(this._scanId);
        this._scanId = 0;
        this._monitor?.cancel();
        this._monitor = null;
        this._listeners.clear();
    }
}
