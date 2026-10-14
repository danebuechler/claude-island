// SPDX-License-Identifier: GPL-3.0-or-later
// The shelf: files you drag onto Claude Island are held here, to open,
// copy (then paste them anywhere with Ctrl+V), show in Files, or attach to
// a quick-ask question. Only the files' paths are kept (in GSettings); the
// files themselves stay where they are.
//
// Dropping: GNOME Shell's own interface can't receive files dropped from
// apps on Wayland, so while files are being dragged DropZone shows a small
// helper window (drop-helper.js, GTK 4 run by gjs) just under the top bar
// and keeps it above everything. The helper starts with the first drag and
// quits after 2 minutes without one.
//
// The drop-to-hold idea follows Coucou (https://github.com/Louis-CFM/coucou,
// MIT, Copyright (c) 2026 Louis Raillé); no code from it is used here.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const MAX_FILES = 30;
const HIDE_DELAY_MS = 450;      // let the drop reach the helper first
const QUIT_AFTER_S = 120;
const GAP_BELOW_BAR = 6;
// Formats only file drags offer (the file portal's, and Files' own).
const FILE_TYPES = ['application/vnd.portal.files', 'application/vnd.portal.filetransfer',
    'x-special/gnome-copied-files'];

/** The list of held files, kept in the 'shelf-files' setting. */
export class Shelf {
    constructor(settings, onChange) {
        this._settings = settings;
        this._settings.connectObject('changed::shelf-files', () => onChange?.(this.files), this);
    }

    get files() {
        return this._settings.get_strv('shelf-files');
    }

    add(paths) {
        const files = this.files.filter(f => !paths.includes(f));
        files.unshift(...paths.filter(p => GLib.path_is_absolute(p)));
        this._settings.set_strv('shelf-files', files.slice(0, MAX_FILES));
    }

    remove(path) {
        this._settings.set_strv('shelf-files', this.files.filter(f => f !== path));
    }

    clear() {
        this._settings.set_strv('shelf-files', []);
    }

    destroy() {
        this._settings.disconnectObject(this);
    }
}

/** Copy files so Ctrl+V pastes them in Files, a chat or an email. */
export function copyFiles(paths) {
    // The clipboard holds one format at a time here; text/uri-list is the
    // one Files, browsers and most apps paste files from.
    const uris = paths.map(p => Gio.File.new_for_path(p).get_uri());
    St.Clipboard.get_default().set_content(St.ClipboardType.CLIPBOARD, 'text/uri-list',
        new GLib.Bytes(new TextEncoder().encode(`${uris.join('\r\n')}\r\n`)));
}

function launch(uri) {
    try {
        Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
    } catch (e) {
        logError(e, 'Claude Island: could not open');
    }
}

export function openFile(path) {
    launch(Gio.File.new_for_path(path).get_uri());
}

export function showInFolder(path) {
    // Files' own "show this item" call, so the file is selected.
    Gio.DBus.session.call('org.freedesktop.FileManager1', '/org/freedesktop/FileManager1',
        'org.freedesktop.FileManager1', 'ShowItems',
        new GLib.Variant('(ass)', [[Gio.File.new_for_path(path).get_uri()], '']),
        null, Gio.DBusCallFlags.NONE, -1, null, (conn, res) => {
            try {
                conn.call_finish(res);
            } catch (e) {
                launch(Gio.File.new_for_path(GLib.path_get_dirname(path)).get_uri());
            }
        });
}

function fileIcon(path) {
    try {
        return Gio.File.new_for_path(path)
            .query_info('standard::icon', Gio.FileQueryInfoFlags.NONE, null).get_icon();
    } catch (e) {
        return null; // gone
    }
}

/** Shows the helper drop window under the top bar while a drag is going on. */
export class DropZone {
    /**
     * @param {string} helperPath - drop-helper.js
     * @param {Function} onDrop - (paths, target) where target is 'hold' or 'ask'
     */
    constructor(helperPath, onDrop) {
        this._helperPath = helperPath;
        this._onDrop = onDrop;
        this._proc = null;
        this._hideId = 0;
        this._quitId = 0;
        this._dragging = false;
        this._showing = false;
        this._dragSerial = 0;
        const dnd = global.backend.get_dnd();
        dnd.connectObject(
            'dnd-enter', () => this._dragStart(),
            'dnd-leave', () => this._dragEnd(),
            this);
        global.display.connectObject('window-created', (_d, win) => this._onWindow(win), this);
    }

    _dragStart() {
        this._dragging = true;
        const drag = ++this._dragSerial;
        this._isFileDrag(isFiles => {
            // Only files: text, links, tabs and the like don't open the zone.
            if (!isFiles || !this._dragging || drag !== this._dragSerial)
                return;
            if (this._hideId)
                GLib.source_remove(this._hideId);
            this._hideId = 0;
            if (this._quitId)
                GLib.source_remove(this._quitId);
            this._quitId = 0;
            this._showing = true;
            if (this._proc)
                this._command('show');
            else
                this._spawn();
        });
    }

    // Is the drag that just started carrying files? Apps that drag files
    // offer the file portal's formats or a list of file:// links; a web
    // link's list holds http(s) links instead, so that one is read.
    _isFileDrag(callback) {
        const sel = global.display.get_selection();
        const types = sel.get_mimetypes(Meta.SelectionType.SELECTION_DND);
        if (FILE_TYPES.some(t => types.includes(t))) {
            callback(true);
            return;
        }
        if (!types.includes('text/uri-list')) {
            callback(false);
            return;
        }
        const out = Gio.MemoryOutputStream.new_resizable();
        sel.transfer_async(Meta.SelectionType.SELECTION_DND, 'text/uri-list', 64 * 1024, out, null,
            (s, res) => {
                let uris = [];
                try {
                    s.transfer_finish(res);
                    out.close(null);
                    uris = new TextDecoder().decode(out.steal_as_bytes().toArray())
                        .split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
                } catch (e) {
                    // the drag ended or the app didn't answer
                }
                callback(uris.length > 0 && uris.every(u => u.startsWith('file://')));
            });
    }

    _dragEnd() {
        this._dragging = false;
        if (!this._showing || this._hideId)
            return;
        this._showing = false;
        this._hideId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HIDE_DELAY_MS, () => {
            this._hideId = 0;
            if (!this._dragging)
                this._command('hide');
            return GLib.SOURCE_REMOVE;
        });
        if (!this._quitId) {
            this._quitId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, QUIT_AFTER_S, () => {
                this._quitId = 0;
                this._stop();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _spawn() {
        const gjs = GLib.find_program_in_path('gjs');
        if (!gjs)
            return;
        try {
            this._proc = Gio.Subprocess.new([gjs, '-m', this._helperPath],
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
        } catch (e) {
            logError(e, 'Claude Island: could not start the drop zone');
            return;
        }
        this._pid = Number(this._proc.get_identifier());
        const proc = this._proc;
        this._stdin = proc.get_stdin_pipe();
        this._stdout = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
        this._readLine(proc);
        proc.wait_async(null, () => {
            if (this._proc === proc)
                this._proc = null;
        });
    }

    _readLine(proc) {
        this._stdout.read_line_async(GLib.PRIORITY_DEFAULT, null, (s, res) => {
            let line;
            try {
                [line] = s.read_line_finish_utf8(res);
            } catch (e) {
                return;
            }
            if (line === null || this._proc !== proc)
                return;
            try {
                const msg = JSON.parse(line);
                if (Array.isArray(msg.drop))
                    this._onDrop(msg.drop.filter(p => typeof p === 'string'), msg.target === 'ask' ? 'ask' : 'hold');
            } catch (e) {
                // not a message
            }
            this._readLine(proc);
        });
    }

    _command(cmd) {
        if (!this._stdin)
            return;
        this._stdin.write_all_async(new TextEncoder().encode(`${cmd}\n`), GLib.PRIORITY_DEFAULT, null,
            (s, res) => {
                try {
                    s.write_all_finish(res);
                } catch (e) {
                    // the helper is gone
                }
            });
    }

    // The helper's window: kept out of the dock and window switcher, on
    // top, on every workspace, just under the bar.
    _onWindow(win) {
        if (!this._proc || win.get_pid() !== this._pid)
            return;
        win.set_type(Meta.WindowType.UTILITY);
        const actor = win.get_compositor_private();
        actor?.connectObject('first-frame', () => {
            if (!win.get_compositor_private())
                return;
            win.make_above();
            win.stick();
            const m = Main.layoutManager.primaryMonitor;
            const {panelBox} = Main.layoutManager;
            const r = win.get_frame_rect();
            win.move_frame(true, Math.round(m.x + (m.width - r.width) / 2),
                Math.round(panelBox.y + panelBox.height + GAP_BELOW_BAR));
        }, this);
        // A drag that ended before the window showed up.
        if (!this._dragging && !this._hideId)
            this._command('hide');
    }

    _stop() {
        this._command('quit');
        this._stdin = null;
        const proc = this._proc;
        this._proc = null;
        if (proc) {
            // Give it a moment to quit by itself.
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
                proc.force_exit();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    destroy() {
        global.backend.get_dnd().disconnectObject(this);
        global.display.disconnectObject(this);
        for (const id of [this._hideId, this._quitId]) {
            if (id)
                GLib.source_remove(id);
        }
        this._hideId = this._quitId = 0;
        this._stop();
    }
}

/** The shelf's list in the dropdown. */
export const ShelfView = GObject.registerClass({
    Signals: {
        'resized': {},
        'attach': {param_types: [GObject.TYPE_STRING]},
    },
}, class ShelfView extends St.BoxLayout {
    _init(shelf) {
        super._init({
            style_class: 'claude-island-shelf',
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._shelf = shelf;
        this._list = new St.BoxLayout({
            style_class: 'claude-island-shelf-list',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._scroll = new St.ScrollView({
            style_class: 'claude-island-tray-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            child: this._list,
        });
        this.add_child(this._scroll);
        this._empty = new St.Label({
            text: 'Drag files onto the top bar to hold them here.',
            style_class: 'claude-island-tray-empty',
        });
        this._empty.clutter_text.line_wrap = true;
        this.add_child(this._empty);

        const foot = new St.BoxLayout({style_class: 'claude-island-tray-foot', x_align: Clutter.ActorAlign.END});
        this._copyAll = this._textButton('Copy all', () => copyFiles(this._shelf.files));
        this._clear = this._textButton('Clear', () => this._shelf.clear());
        foot.add_child(this._copyAll);
        foot.add_child(this._clear);
        this._foot = foot;
        this.add_child(foot);
        this.refresh();
    }

    _textButton(label, fn) {
        const b = new St.Button({label, style_class: 'claude-island-tray-button', can_focus: true});
        b.connect('clicked', fn);
        return b;
    }

    _iconButton(icon, name, fn) {
        const b = new St.Button({
            style_class: 'claude-island-tray-icon',
            can_focus: true,
            accessible_name: name,
            child: new St.Icon({icon_name: icon, icon_size: 14}),
        });
        b.connect('clicked', fn);
        return b;
    }

    refresh() {
        this._list.destroy_all_children();
        const files = this._shelf.files;
        for (const path of files)
            this._list.add_child(this._row(path));
        const any = files.length > 0;
        this._scroll.visible = any;
        this._foot.visible = any;
        this._empty.visible = !any;
        this.emit('resized');
    }

    _row(path) {
        const gicon = fileIcon(path);
        const row = new St.BoxLayout({style_class: `claude-island-shelf-row${gicon ? '' : ' gone'}`});
        const open = new St.Button({
            style_class: 'claude-island-shelf-open',
            can_focus: true,
            x_expand: true,
            accessible_name: `Open ${GLib.path_get_basename(path)}`,
        });
        const inner = new St.BoxLayout({x_expand: true});
        inner.add_child(new St.Icon({
            gicon,
            fallback_icon_name: 'text-x-generic-symbolic',
            icon_size: 20,
            style_class: 'claude-island-shelf-icon',
        }));
        const words = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        const name = new St.Label({text: GLib.path_get_basename(path), style_class: 'claude-island-shelf-name'});
        name.clutter_text.ellipsize = Pango.EllipsizeMode.MIDDLE;
        words.add_child(name);
        const dir = new St.Label({
            text: gicon ? GLib.path_get_dirname(path).replace(GLib.get_home_dir(), '~') : 'moved or deleted',
            style_class: 'claude-island-shelf-dir',
        });
        dir.clutter_text.ellipsize = Pango.EllipsizeMode.START;
        words.add_child(dir);
        inner.add_child(words);
        open.child = inner;
        open.connect('clicked', () => gicon && openFile(path));
        row.add_child(open);
        if (gicon) {
            row.add_child(this._iconButton('chat-message-new-symbolic', 'Ask Claude about it',
                () => this.emit('attach', path)));
            row.add_child(this._iconButton('edit-copy-symbolic', 'Copy (paste it anywhere)',
                () => copyFiles([path])));
            row.add_child(this._iconButton('folder-open-symbolic', 'Show in Files',
                () => showInFolder(path)));
        }
        row.add_child(this._iconButton('window-close-symbolic', 'Remove from shelf',
            () => this._shelf.remove(path)));
        return row;
    }
});
