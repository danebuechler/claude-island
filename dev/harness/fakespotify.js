// Fake Spotify-like MPRIS player: real song metadata, live Position, Seeked.
// SIGUSR1 = seek to 60s (to test re-sync).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GLibUnix from 'gi://GLibUnix';
const XML = `<node>
<interface name="org.mpris.MediaPlayer2"><property name="Identity" type="s" access="read"/></interface>
<interface name="org.mpris.MediaPlayer2.Player">
  <property name="PlaybackStatus" type="s" access="read"/><property name="Metadata" type="a{sv}" access="read"/>
  <property name="Position" type="x" access="read"/>
  <property name="CanGoNext" type="b" access="read"/><property name="CanGoPrevious" type="b" access="read"/>
  <property name="CanPlay" type="b" access="read"/><property name="CanPause" type="b" access="read"/>
  <method name="PlayPause"/><method name="Next"/><method name="Previous"/>
  <signal name="Seeked"><arg type="x" name="Position"/></signal>
</interface></node>`;
const info = Gio.DBusNodeInfo.new_for_xml(XML);
let status = 'Playing', base = 20e6, since = GLib.get_monotonic_time();   // start 20 s in
const pos = () => status === 'Playing' ? base + (GLib.get_monotonic_time() - since) : base;
const meta = () => new GLib.Variant('a{sv}', {
    'mpris:trackid': new GLib.Variant('o', '/com/spotify/track/6wWaVoUOzLQJHd3bWAUpdZ'),
    'xesam:title': new GLib.Variant('s', 'Never Recover (Lil Baby & Gunna, Drake)'),
    'xesam:artist': new GLib.Variant('as', ['Lil Baby']),
    'xesam:album': new GLib.Variant('s', 'Harder Than Ever'),
    'mpris:length': new GLib.Variant('t', 194779000),
    'mpris:artUrl': new GLib.Variant('s', 'https://i.scdn.co/image/ab67616d0000b273ce159a3ba2096e13fa9d4b4c'),
});
const root = Gio.DBusExportedObject.wrapJSObject(info.interfaces[0], {Identity: 'Spotify'});
const player = Gio.DBusExportedObject.wrapJSObject(info.interfaces[1], {
    get PlaybackStatus() { return status; }, get Metadata() { return meta().deepUnpack(); },
    get Position() { return pos(); },
    CanGoNext: true, CanGoPrevious: true, CanPlay: true, CanPause: true,
    PlayPause() { base = pos(); since = GLib.get_monotonic_time(); status = status === 'Playing' ? 'Paused' : 'Playing'; player.emit_property_changed('PlaybackStatus', new GLib.Variant('s', status)); },
    Next() {}, Previous() {},
});
root.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
player.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
Gio.bus_own_name(Gio.BusType.SESSION, 'org.mpris.MediaPlayer2.spotify', Gio.BusNameOwnerFlags.NONE, null, null, null);
GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, 10, () => {
    base = 60e6; since = GLib.get_monotonic_time();
    player.emit_signal('Seeked', new GLib.Variant('(x)', [base]));
    print('seeked to 60s'); return true;
});
new GLib.MainLoop(null, false).run();
