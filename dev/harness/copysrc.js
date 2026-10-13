// Test app: puts something on the clipboard and stays alive to serve it.
// Usage: gjs -m copysrc.js text "hello" | secret "hunter2" | image /path/to.png
import Gtk from 'gi://Gtk?version=4.0';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
const [mode, arg] = ARGV;
const bytes = s => new GLib.Bytes(new TextEncoder().encode(s));
const app = new Gtk.Application({application_id: 'org.test.CopySrc', flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', () => {
    const w = new Gtk.ApplicationWindow({application: app, title: 'copysrc', default_width: 160, default_height: 60});
    w.present();
    const cb = w.get_display().get_clipboard();
    let provider;
    if (mode === 'secret') {
        // Like KeePassXC: the text plus the password-manager hint.
        provider = Gdk.ContentProvider.new_union([
            Gdk.ContentProvider.new_for_bytes('text/plain;charset=utf-8', bytes(arg)),
            Gdk.ContentProvider.new_for_bytes('x-kde-passwordManagerHint', bytes('secret')),
        ]);
    } else if (mode === 'image') {
        provider = Gdk.ContentProvider.new_for_bytes('image/png', new GLib.Bytes(GLib.file_get_contents(arg)[1]));
    } else {
        provider = Gdk.ContentProvider.new_for_bytes('text/plain;charset=utf-8', bytes(arg));
    }
    // A Wayland app may only set the clipboard while it has focus.
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => { cb.set_content(provider); print('copied'); return GLib.SOURCE_REMOVE; });
});
app.run([]);
