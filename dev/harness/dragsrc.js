// Test app: a window whose label can be dragged out as file(s).
// Usage: gjs -m dragsrc.js /path/one [/path/two ...]
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import System from 'system';
const paths = ARGV.length ? ARGV : System.programArgs;
const app = new Gtk.Application({application_id: 'org.test.DragSrc', flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', () => {
    const w = new Gtk.ApplicationWindow({application: app, title: 'dragsrc', default_width: 220, default_height: 120});
    const label = new Gtk.Label({label: 'drag me'});
    const src = new Gtk.DragSource({actions: Gdk.DragAction.COPY});
    src.connect('prepare', () => {
        printerr('SRC paths ' + JSON.stringify(paths));
        // Offer text/uri-list directly (MODE=filelist offers a GdkFileList
        // instead, MODE=text plain text, MODE=link a web link).
        if (GLib.getenv('MODE') === 'text')
            return Gdk.ContentProvider.new_for_bytes('text/plain;charset=utf-8', new GLib.Bytes(new TextEncoder().encode('some dragged text')));
        if (GLib.getenv('MODE') === 'link') {
            return Gdk.ContentProvider.new_union([
                Gdk.ContentProvider.new_for_bytes('text/uri-list', new GLib.Bytes(new TextEncoder().encode('https://example.com/page\r\n'))),
                Gdk.ContentProvider.new_for_bytes('text/plain;charset=utf-8', new GLib.Bytes(new TextEncoder().encode('https://example.com/page'))),
            ]);
        }
        if (GLib.getenv('MODE') === 'filelist') {
            const v = new GObject.Value();
            v.init(Gdk.FileList.$gtype);
            v.set_boxed(Gdk.FileList.new_from_array(paths.map(p => Gio.File.new_for_path(p))));
            return Gdk.ContentProvider.new_for_value(v);
        }
        const uris = paths.map(p => Gio.File.new_for_path(p).get_uri()).join('\r\n') + '\r\n';
        return Gdk.ContentProvider.new_for_bytes('text/uri-list', new GLib.Bytes(new TextEncoder().encode(uris)));
    });
    label.add_controller(src);
    w.set_child(label);
    w.present();
});
app.run([]);
