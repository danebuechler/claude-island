// SPDX-License-Identifier: GPL-3.0-or-later
// Clipboard history: the last 5 things you copied (text, images or files),
// kept until the computer restarts. Click one to copy it again.
//
// Kept in /tmp/claude-island-<uid>, a private (0700) folder. /tmp is in
// memory on Ubuntu and is emptied on every restart, so the history survives
// logging out but not a reboot. Copies that password managers mark as
// secret (x-kde-passwordManagerHint) are never kept. Nothing is sent
// anywhere. Turn it off with:
//   gsettings set org.gnome.shell.extensions.claude-island clipboard-history false
// (needs --schemadir pointing at the extension's schemas folder).

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import St from 'gi://St';

const MAX_CLIPS = 5;
const MAX_TEXT = 100 * 1024;          // characters kept of a long copy
const MAX_IMAGE = 15 * 1024 * 1024;
const TEXT_TYPES = ['text/plain;charset=utf-8', 'UTF8_STRING', 'text/plain', 'STRING'];
const IMAGE_TYPE = 'image/png';
const SECRET_HINT = 'x-kde-passwordManagerHint';
const SETTLE_MS = 250;

const STORE = GLib.build_filenamev([GLib.get_tmp_dir(), `claude-island-${new Gio.Credentials().get_unix_user()}`]);
const INDEX = GLib.build_filenamev([STORE, 'clipboard.json']);

// The private folder in /tmp, refusing one that someone else made or a
// link pointing elsewhere.
function privateStore() {
    GLib.mkdir_with_parents(STORE, 0o700);
    const info = Gio.File.new_for_path(STORE).query_info('unix::uid,unix::mode,standard::type',
        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    if (info.get_file_type() !== Gio.FileType.DIRECTORY ||
        info.get_attribute_uint32('unix::uid') !== new Gio.Credentials().get_unix_user())
        throw new Error(`${STORE} is not a private folder`);
    if ((info.get_attribute_uint32('unix::mode') & 0o077) !== 0)
        GLib.chmod(STORE, 0o700);
    return STORE;
}

function writePrivate(path, bytes) {
    const file = Gio.File.new_for_path(path);
    const out = file.replace(null, false, Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null);
    out.write_bytes(bytes, null);
    out.close(null);
}

const encode = s => new GLib.Bytes(new TextEncoder().encode(s));

export class ClipboardHistory {
    /**
     * @param {Gio.Settings} settings
     * @param {Function} onChange - (clips) the history changed
     */
    constructor(settings, onChange) {
        this._settings = settings;
        this._onChange = onChange;
        this._clips = [];
        this._clipboard = St.Clipboard.get_default();
        this._load();
        // An app's copy arrives in steps (its formats are announced one by
        // one, a password manager's "secret" mark among them), so read it
        // once things have settled.
        this._captureId = 0;
        global.display.get_selection().connectObject('owner-changed', (_s, type) => {
            if (type !== Meta.SelectionType.SELECTION_CLIPBOARD)
                return;
            if (this._captureId)
                GLib.source_remove(this._captureId);
            this._captureId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_MS, () => {
                this._captureId = 0;
                this._capture();
                return GLib.SOURCE_REMOVE;
            });
        }, this);
        this._settings.connectObject('changed::clipboard-history', () => {
            if (!this.enabled)
                this.clear();
            this._onChange?.(this.clips);
        }, this);
    }

    get enabled() {
        return this._settings.get_boolean('clipboard-history');
    }

    /** Newest first: {id, kind: 'text'|'image'|'files', text?, file?, paths?, time} */
    get clips() {
        return this._clips;
    }

    _load() {
        try {
            const [, bytes] = GLib.file_get_contents(INDEX);
            const clips = JSON.parse(new TextDecoder().decode(bytes));
            if (Array.isArray(clips))
                this._clips = clips.filter(c => c && typeof c.id === 'string').slice(0, MAX_CLIPS);
        } catch (e) {
            // nothing since the computer started
        }
    }

    _save() {
        try {
            privateStore();
            writePrivate(INDEX, encode(JSON.stringify(this._clips)));
        } catch (e) {
            logError(e, 'Claude Island: could not save the clipboard history');
        }
    }

    _capture() {
        if (!this.enabled)
            return;
        const types = this._clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD);
        if (!types.length || types.includes(SECRET_HINT))
            return;
        const time = Math.floor(Date.now() / 1000);
        if (types.includes('text/uri-list') && !types.some(t => t.startsWith('image/'))) {
            this._clipboard.get_content(St.ClipboardType.CLIPBOARD, 'text/uri-list', (_c, bytes) => {
                const text = bytes ? new TextDecoder().decode(bytes.toArray()) : '';
                const paths = text.split(/\r?\n/).filter(l => l && !l.startsWith('#'))
                    .map(u => Gio.File.new_for_uri(u.trim()).get_path()).filter(Boolean);
                if (paths.length)
                    this._add({kind: 'files', paths, time});
                else
                    this._captureText(time);
            });
        } else if (types.includes(IMAGE_TYPE)) {
            this._clipboard.get_content(St.ClipboardType.CLIPBOARD, IMAGE_TYPE, (_c, bytes) => {
                if (!bytes || bytes.get_size() === 0 || bytes.get_size() > MAX_IMAGE)
                    return;
                this._addImage(bytes, time);
            });
        } else if (types.some(t => TEXT_TYPES.includes(t))) {
            this._captureText(time);
        }
    }

    _captureText(time) {
        this._clipboard.get_text(St.ClipboardType.CLIPBOARD, (_c, text) => {
            if (text && text.trim())
                this._add({kind: 'text', text: text.slice(0, MAX_TEXT), time});
        });
    }

    _addImage(bytes, time) {
        // The same picture copied again: move it up instead of keeping two.
        const sum = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes);
        const same = this._clips.find(c => c.kind === 'image' && c.sum === sum);
        if (same) {
            this._add({...same, time});
            return;
        }
        try {
            const id = `${time}-${GLib.random_int()}`;
            const file = GLib.build_filenamev([privateStore(), `clip-${id}.png`]);
            writePrivate(file, bytes);
            this._add({kind: 'image', file, sum, time, id});
        } catch (e) {
            logError(e, 'Claude Island: could not keep the copied image');
        }
    }

    _add(clip) {
        const key = c => c.kind === 'text' ? `t:${c.text}` : c.kind === 'files' ? `f:${c.paths.join('\n')}` : `i:${c.sum}`;
        clip.id ??= `${clip.time}-${GLib.random_int()}`;
        // Copying something already in the list moves it to the top.
        const old = this._clips.filter(c => key(c) === key(clip));
        this._clips = [clip, ...this._clips.filter(c => key(c) !== key(clip))];
        for (const c of old) {
            if (c.file && c.file !== clip.file)
                this._deleteFile(c);
        }
        for (const c of this._clips.splice(MAX_CLIPS))
            this._deleteFile(c);
        this._save();
        this._onChange?.(this._clips);
    }

    _deleteFile(clip) {
        if (clip.kind === 'image' && clip.file?.startsWith(`${STORE}/`))
            GLib.unlink(clip.file);
    }

    /** Put a clip back on the clipboard (it moves to the top). */
    copy(id) {
        const clip = this._clips.find(c => c.id === id);
        if (!clip)
            return;
        if (clip.kind === 'text') {
            this._clipboard.set_text(St.ClipboardType.CLIPBOARD, clip.text);
        } else if (clip.kind === 'files') {
            const uris = clip.paths.map(p => Gio.File.new_for_path(p).get_uri());
            this._clipboard.set_content(St.ClipboardType.CLIPBOARD, 'text/uri-list',
                encode(`${uris.join('\r\n')}\r\n`));
        } else {
            try {
                const [, data] = GLib.file_get_contents(clip.file);
                this._clipboard.set_content(St.ClipboardType.CLIPBOARD, IMAGE_TYPE, new GLib.Bytes(data));
            } catch (e) {
                this.remove(id); // its picture is gone
            }
        }
    }

    remove(id) {
        const clip = this._clips.find(c => c.id === id);
        if (!clip)
            return;
        this._deleteFile(clip);
        this._clips = this._clips.filter(c => c !== clip);
        this._save();
        this._onChange?.(this._clips);
    }

    clear() {
        for (const c of this._clips)
            this._deleteFile(c);
        this._clips = [];
        this._save();
        this._onChange?.(this._clips);
    }

    destroy() {
        if (this._captureId)
            GLib.source_remove(this._captureId);
        this._captureId = 0;
        global.display.get_selection().disconnectObject(this);
        this._settings.disconnectObject(this);
        this._onChange = null;
    }
}

function ago(unixS) {
    const s = Math.max(0, Math.floor(Date.now() / 1000) - unixS);
    if (s < 60)
        return 'just now';
    if (s < 3600)
        return `${Math.floor(s / 60)} min ago`;
    if (s < 86400)
        return `${Math.floor(s / 3600)} h ago`;
    return `${Math.floor(s / 86400)} d ago`;
}

/** The history's list in the dropdown. */
export const ClipboardView = GObject.registerClass({
    Signals: {'resized': {}},
}, class ClipboardView extends St.BoxLayout {
    _init(history) {
        super._init({
            style_class: 'claude-island-clips',
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._history = history;
        this._list = new St.BoxLayout({
            style_class: 'claude-island-clips-list',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this.add_child(this._list);
        this._empty = new St.Label({style_class: 'claude-island-tray-empty'});
        this._empty.clutter_text.line_wrap = true;
        this.add_child(this._empty);
        const foot = new St.BoxLayout({style_class: 'claude-island-tray-foot', x_align: Clutter.ActorAlign.END});
        this._hint = new St.Label({
            text: 'Click to copy again · kept until restart',
            style_class: 'claude-island-clips-hint',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        foot.add_child(this._hint);
        const clear = new St.Button({label: 'Clear', style_class: 'claude-island-tray-button', can_focus: true});
        clear.connect('clicked', () => this._history.clear());
        foot.add_child(clear);
        this._foot = foot;
        this.add_child(foot);
        this.refresh();
    }

    refresh() {
        this._list.destroy_all_children();
        const clips = this._history.clips;
        for (const clip of clips)
            this._list.add_child(this._row(clip));
        const any = clips.length > 0;
        this._list.visible = any;
        this._foot.visible = any;
        this._empty.visible = !any;
        this._empty.text = this._history.enabled
            ? 'Copy something and it shows up here (the last 5, until you restart).'
            : 'Clipboard history is off.';
        this.emit('resized');
    }

    _row(clip) {
        const row = new St.BoxLayout({style_class: 'claude-island-clip-row', x_expand: true});
        const button = new St.Button({
            style_class: 'claude-island-clip',
            can_focus: true,
            x_expand: true,
        });
        const inner = new St.BoxLayout({x_expand: true, style_class: 'claude-island-clip-inner'});
        let label;
        if (clip.kind === 'image') {
            inner.add_child(new St.Icon({
                gicon: Gio.FileIcon.new(Gio.File.new_for_path(clip.file)),
                icon_size: 40,
                style_class: 'claude-island-clip-thumb',
            }));
            label = 'Image';
        } else if (clip.kind === 'files') {
            inner.add_child(new St.Icon({icon_name: 'folder-documents-symbolic', icon_size: 16, y_align: Clutter.ActorAlign.START}));
            label = clip.paths.map(p => GLib.path_get_basename(p)).join(', ');
        } else {
            label = clip.text.replace(/\s+/g, ' ').trim();
        }
        // About two lines' worth.
        if (label.length > 140)
            label = `${label.slice(0, 139)}…`;
        const words = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        const text = new St.Label({text: label, style_class: 'claude-island-clip-text'});
        text.clutter_text.line_wrap = true;
        text.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        text.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        words.add_child(text);
        const meta = new St.Label({text: ago(clip.time), style_class: 'claude-island-clip-meta'});
        words.add_child(meta);
        inner.add_child(words);
        button.child = inner;
        button.accessible_name = `Copy again: ${label.slice(0, 80)}`;
        button.connect('clicked', () => {
            this._history.copy(clip.id);
            meta.text = 'Copied';
        });
        row.add_child(button);

        const remove = new St.Button({
            style_class: 'claude-island-tray-icon',
            can_focus: true,
            accessible_name: 'Remove from history',
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
            y_align: Clutter.ActorAlign.START,
        });
        remove.connect('clicked', () => this._history.remove(clip.id));
        row.add_child(remove);
        return row;
    }
});
