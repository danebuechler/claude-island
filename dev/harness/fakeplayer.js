// Fake MPRIS player for the test shell. Logs every call it receives.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
const TRACKS = [['Bohemian Rhapsody', ['Queen']], ['Take On Me', ['a-ha']]];
const XML = `<node>
<interface name="org.mpris.MediaPlayer2"><property name="Identity" type="s" access="read"/></interface>
<interface name="org.mpris.MediaPlayer2.Player">
  <property name="PlaybackStatus" type="s" access="read"/><property name="Metadata" type="a{sv}" access="read"/>
  <property name="CanGoNext" type="b" access="read"/><property name="CanGoPrevious" type="b" access="read"/>
  <property name="CanPlay" type="b" access="read"/><property name="CanPause" type="b" access="read"/>
  <method name="PlayPause"/><method name="Next"/><method name="Previous"/>
</interface></node>`;
const info = Gio.DBusNodeInfo.new_for_xml(XML);
let i = 0, status = 'Playing';
const meta = () => new GLib.Variant('a{sv}', {
    'mpris:trackid': new GLib.Variant('o', `/fake/track/${i}`),
    'xesam:title': new GLib.Variant('s', TRACKS[i][0]),
    'xesam:artist': new GLib.Variant('as', TRACKS[i][1]),
});
const log = m => print(`${m} -> ${status} "${TRACKS[i][0]}"`);
const root = Gio.DBusExportedObject.wrapJSObject(info.interfaces[0], {Identity: 'Fake Player'});
const player = Gio.DBusExportedObject.wrapJSObject(info.interfaces[1], {
    get PlaybackStatus() { return status; }, get Metadata() { return meta().deepUnpack(); },
    CanGoNext: true, CanGoPrevious: true, CanPlay: true, CanPause: true,
    PlayPause() { status = status === 'Playing' ? 'Paused' : 'Playing'; changed(); log('PlayPause'); },
    Next() { i = (i + 1) % TRACKS.length; changed(true); log('Next'); },
    Previous() { i = (i + TRACKS.length - 1) % TRACKS.length; changed(true); log('Previous'); },
});
function changed(track) {
    player.emit_property_changed('PlaybackStatus', new GLib.Variant('s', status));
    if (track) player.emit_property_changed('Metadata', meta());
}
root.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
player.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
Gio.bus_own_name(Gio.BusType.SESSION, 'org.mpris.MediaPlayer2.fakeplayer', Gio.BusNameOwnerFlags.NONE, null, () => log('owned name'), null);
new GLib.MainLoop(null, false).run();
