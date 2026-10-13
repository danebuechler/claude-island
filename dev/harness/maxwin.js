import Gtk from 'gi://Gtk?version=4.0';
const app = new Gtk.Application({application_id: 'org.test.Max'});
app.connect('activate', () => { const w = new Gtk.ApplicationWindow({application: app, title: 'max'}); w.maximize(); w.present(); });
app.run([]);
