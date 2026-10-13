// SPDX-License-Identifier: GPL-3.0-or-later
// Claude Island drop zone: a small GTK window that receives dropped files.
//
// GNOME Shell's own interface can't receive files dropped from apps on
// Wayland (it only sees a drag pass over), so while you drag a file the
// extension shows this window just under the top bar and places it there.
// It has two targets: "Hold" (put the files on the shelf) and "Ask Claude"
// (also attach them to the quick-ask). It reports drops on stdout as one
// JSON line, {"drop": [paths], "target": "hold"|"ask"}, and takes "show",
// "hide" and "quit" on stdin. It never reads the files.
//
// Run by the extension as: gjs -m drop-helper.js

import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';

const TITLE = 'Claude Island drop zone';
const CSS = `
window { background: transparent; }
.zone {
    background-color: rgba(17, 19, 30, 0.96);
    border: 2px solid rgba(255, 255, 255, 0.12);
    border-radius: 16px;
    padding: 6px;
}
.target {
    border-radius: 11px;
    border: 2px dashed rgba(255, 255, 255, 0.25);
    padding: 10px 14px;
    color: rgba(255, 255, 255, 0.85);
    font-weight: 700;
}
.target.hold:drop(active) { background-color: rgba(110, 160, 255, 0.28); border-color: rgb(110, 160, 255); }
.target.ask:drop(active) { background-color: rgba(217, 119, 87, 0.30); border-color: rgb(217, 119, 87); }
.hint { font-size: 0.8em; font-weight: 400; color: rgba(255, 255, 255, 0.55); }
`;

function send(obj) {
    print(JSON.stringify(obj));
}

function target(win, kind, title, hint, icon) {
    const box = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 10,
        hexpand: true,
        css_classes: ['target', kind],
    });
    box.append(new Gtk.Image({icon_name: icon, pixel_size: 22}));
    const words = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER});
    words.append(new Gtk.Label({label: title, xalign: 0}));
    words.append(new Gtk.Label({label: hint, xalign: 0, css_classes: ['hint']}));
    box.append(words);

    // text/uri-list is read directly (Files, browsers and most apps offer
    // it), so a drop never depends on the document portal; GTK's own file
    // list is the fallback.
    const formats = new Gdk.ContentFormatsBuilder();
    formats.add_mime_type('text/uri-list');
    formats.add_gtype(Gdk.FileList.$gtype);
    const drop = new Gtk.DropTargetAsync({
        actions: Gdk.DragAction.COPY,
        formats: formats.to_formats(),
    });
    // Take a copy/link only: the file itself stays where it is.
    drop.connect('drag-enter', () => Gdk.DragAction.COPY);
    drop.connect('drag-motion', () => Gdk.DragAction.COPY);
    drop.connect('drop', (_t, gdkDrop) => {
        const done = paths => {
            paths = paths.filter(Boolean);
            if (paths.length)
                send({drop: paths, target: kind});
            gdkDrop.finish(paths.length ? Gdk.DragAction.COPY : 0);
        };
        if (gdkDrop.get_formats().contain_mime_type('text/uri-list')) {
            gdkDrop.read_async(['text/uri-list'], GLib.PRIORITY_DEFAULT, null, (d, res) => {
                try {
                    const [stream] = d.read_finish(res);
                    const out = Gio.MemoryOutputStream.new_resizable();
                    out.splice_async(stream, Gio.OutputStreamSpliceFlags.CLOSE_SOURCE |
                        Gio.OutputStreamSpliceFlags.CLOSE_TARGET, GLib.PRIORITY_DEFAULT, null, (o, r) => {
                        try {
                            o.splice_finish(r);
                            const text = new TextDecoder().decode(o.steal_as_bytes().toArray());
                            done(text.split(/\r?\n/).filter(l => l && !l.startsWith('#'))
                                .map(u => Gio.File.new_for_uri(u.trim()).get_path()));
                        } catch (e) {
                            done([]);
                        }
                    });
                } catch (e) {
                    done([]);
                }
            });
        } else {
            gdkDrop.read_value_async(Gdk.FileList.$gtype, GLib.PRIORITY_DEFAULT, null, (d, res) => {
                try {
                    done(d.read_value_finish(res).get_files().map(f => f.get_path()));
                } catch (e) {
                    done([]);
                }
            });
        }
        return true;
    });
    box.add_controller(drop);
    return box;
}

const app = new Gtk.Application({
    application_id: 'io.github.danebuechler.ClaudeIslandDrop',
    flags: Gio.ApplicationFlags.NON_UNIQUE,
});

app.connect('activate', () => {
    const provider = new Gtk.CssProvider();
    provider.load_from_string(CSS);
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), provider,
        Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    const win = new Gtk.ApplicationWindow({
        application: app,
        title: TITLE,
        decorated: false,
        resizable: false,
        default_width: 400,
        default_height: 64,
    });
    const zone = new Gtk.Box({spacing: 6, css_classes: ['zone']});
    zone.append(target(win, 'hold', 'Hold', 'Keep it on the shelf', 'folder-download-symbolic'));
    zone.append(target(win, 'ask', 'Ask Claude', 'Attach to a question', 'chat-message-new-symbolic'));
    win.set_child(zone);

    // Commands from the extension, one per line.
    const input = new Gio.DataInputStream({
        base_stream: new GioUnix.InputStream({fd: 0, close_fd: false}),
    });
    const readLine = () => {
        input.read_line_async(GLib.PRIORITY_DEFAULT, null, (s, res) => {
            let line;
            try {
                [line] = s.read_line_finish_utf8(res);
            } catch (e) {
                line = null;
            }
            if (line === null || line === 'quit') {
                app.quit();
                return;
            }
            if (line === 'show')
                win.present();
            else if (line === 'hide')
                win.set_visible(false);
            readLine();
        });
    };
    readLine();
    win.present();
    send({ready: true});
});

app.hold();
app.run([]);
