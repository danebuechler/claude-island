// SPDX-License-Identifier: GPL-3.0-or-later
// MPRIS media detection and controls.
//
// Adapted from Dynamic Music Pill by Andbal23
// https://github.com/Andbal23/dynamic-music-pill  (GPL-3.0, src/controller.js):
//   - MPRIS_IFACE: the org.mpris.MediaPlayer2.Player interface XML (trimmed
//     to the properties and methods used here)
//   - _scan(): player discovery with ListNames plus a NameOwnerChanged
//     subscription, adding/removing one proxy per org.mpris.MediaPlayer2.* name
//   - _pickActive(): the active-player scoring (Playing with a title beats
//     Paused with a title; ties go to the most recently playing; the player
//     you last pressed a button on stays selected for 3 seconds)
//   - playPause()/next()/previous() via the proxies' *Remote methods

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup';

const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
const MPRIS_PATH = '/org/mpris/MediaPlayer2';

// Cover art is fetched only from Spotify's own image servers; covers from any
// other address are ignored (an app must not make the shell fetch arbitrary
// URLs). Downloads are cached in ~/.cache/claude-island/art.
const SPOTIFY_ART = /^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)\/[^\s]*$/i;
const ART_DIR = GLib.build_filenamev([GLib.get_user_cache_dir(), 'claude-island', 'art']);
const ART_MAX_BYTES = 3 * 1024 * 1024;

const MPRIS_IFACE = `
<node>
  <interface name="org.mpris.MediaPlayer2.Player">
    <property name="Metadata" type="a{sv}" access="read" />
    <property name="PlaybackStatus" type="s" access="read" />
    <property name="CanControl" type="b" access="read" />
    <property name="CanPlay" type="b" access="read" />
    <property name="CanPause" type="b" access="read" />
    <property name="CanGoNext" type="b" access="read" />
    <property name="CanGoPrevious" type="b" access="read" />
    <method name="PlayPause"/>
    <method name="Next"/>
    <method name="Previous"/>
    <signal name="Seeked">
      <arg type="x" name="Position"/>
    </signal>
  </interface>
</node>`;

const PlayerProxy = Gio.DBusProxy.makeProxyWrapper(MPRIS_IFACE);

function prop(proxy, name) {
    return proxy.get_cached_property(name)?.recursiveUnpack();
}

export class MediaWatcher {
    /** @param {(track: object|null) => void} onChange */
    constructor(onChange) {
        this._onChange = onChange;
        this._bus = Gio.DBus.session;
        this._proxies = new Map();
        this._cancellable = new Gio.Cancellable();
        this._lastActionTime = 0;
        this._lastWinner = null;
        this._track = null;
        this._pos = {value: 0, at: 0, playing: false}; // seconds, monotonic µs
        this._artSession = new Soup.Session({timeout: 20});
        this._artPending = new Set();

        this._ownerId = this._bus.signal_subscribe(
            'org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged',
            '/org/freedesktop/DBus', null, Gio.DBusSignalFlags.NONE,
            (conn, sender, path, iface, signal, params) => {
                const [name] = params.deepUnpack();
                if (name.startsWith(MPRIS_PREFIX))
                    this._scan();
            });
        this._scan();
    }

    /** The track shown in the UI, or null when no player has one. */
    get track() {
        return this._track;
    }

    _scan() {
        this._bus.call(
            'org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'ListNames',
            null, null, Gio.DBusCallFlags.NONE, -1, this._cancellable,
            (conn, res) => {
                let names;
                try {
                    [names] = conn.call_finish(res).deepUnpack();
                } catch (e) {
                    return; // cancelled on destroy, or the bus went away
                }
                const players = names.filter(n => n.startsWith(MPRIS_PREFIX));
                for (const name of players) {
                    if (!this._proxies.has(name))
                        this._add(name);
                }
                for (const name of [...this._proxies.keys()]) {
                    if (!players.includes(name))
                        this._remove(name);
                }
                this._update();
            });
    }

    _add(name) {
        this._proxies.set(name, null); // reserve: creation is async
        PlayerProxy(this._bus, name, MPRIS_PATH, (proxy, error) => {
            if (error || !this._proxies.has(name)) {
                this._proxies.delete(name);
                return;
            }
            proxy._busName = name;
            proxy._lastPlayingTime = prop(proxy, 'PlaybackStatus') === 'Playing' ? Date.now() : 0;
            proxy._propsId = proxy.connect('g-properties-changed', () => {
                if (prop(proxy, 'PlaybackStatus') === 'Playing')
                    proxy._lastPlayingTime = Date.now();
                this._update();
            });
            proxy._seekId = proxy.connectSignal('Seeked', (_p, _sender, [usec]) => {
                if (name === this._lastWinner)
                    this._setPosition(usec);
            });
            this._proxies.set(name, proxy);
            this._update();
        }, this._cancellable, Gio.DBusProxyFlags.NONE);
    }

    _remove(name) {
        const proxy = this._proxies.get(name);
        if (proxy?._propsId)
            proxy.disconnect(proxy._propsId);
        if (proxy?._seekId)
            proxy.disconnectSignal(proxy._seekId);
        this._proxies.delete(name);
    }

    _pickActive() {
        const players = [...this._proxies.values()].filter(p => p);
        if (!players.length)
            return null;

        if (Date.now() - this._lastActionTime < 3000 && this._lastWinner) {
            const locked = players.find(p => p._busName === this._lastWinner);
            if (locked)
                return locked;
        }

        const scored = players.map(p => {
            const status = prop(p, 'PlaybackStatus');
            const hasTitle = !!prop(p, 'Metadata')?.['xesam:title'];
            let score = 0;
            if (status === 'Playing' && hasTitle)
                score = 500;
            else if (status === 'Paused' && hasTitle)
                score = 100;
            return {p, score};
        });
        scored.sort((a, b) => b.score - a.score || b.p._lastPlayingTime - a.p._lastPlayingTime);
        return scored[0].score > 0 ? scored[0].p : null;
    }

    _update() {
        const p = this._pickActive();
        this._lastWinner = p?._busName ?? null;

        let track = null;
        if (p) {
            const meta = prop(p, 'Metadata') ?? {};
            let artist = meta['xesam:artist'] ?? '';
            if (Array.isArray(artist))
                artist = artist.join(', ');
            const artUrl = meta['mpris:artUrl'] ?? '';
            track = {
                busName: p._busName,
                app: p._busName.slice(MPRIS_PREFIX.length).split('.')[0],
                title: meta['xesam:title'] ?? '',
                artist,
                album: meta['xesam:album'] ?? '',
                length: Number(meta['mpris:length'] ?? 0) / 1e6, // seconds
                artUrl,
                art: this._localArt(artUrl), // a file:// cover, or ''
                playing: prop(p, 'PlaybackStatus') === 'Playing',
                canPrev: prop(p, 'CanGoPrevious') ?? true,
                canNext: prop(p, 'CanGoNext') ?? true,
                canPlayPause: (prop(p, 'CanPlay') ?? true) || (prop(p, 'CanPause') ?? true),
            };
        }

        const key = JSON.stringify(track);
        if (key === this._lastKey)
            return;
        const songChanged = track?.title !== this._track?.title || track?.busName !== this._track?.busName;
        this._lastKey = key;
        this._track = track;
        // Any change (new song, play/pause) re-reads the exact position.
        if (track)
            this.syncPosition();
        if (songChanged && track)
            this._pos = {value: 0, at: GLib.get_monotonic_time(), playing: track.playing};
        this._onChange?.(track);
    }

    // ---- playback position (for synced lyrics) -----------------------------

    /** Current position in seconds, extrapolated between reads. */
    getPosition() {
        const p = this._pos;
        return p.playing ? p.value + (GLib.get_monotonic_time() - p.at) / 1e6 : p.value;
    }

    _setPosition(usec) {
        this._pos = {
            value: Number(usec) / 1e6,
            at: GLib.get_monotonic_time(),
            playing: !!this._track?.playing,
        };
    }

    /** Ask the player for its exact position (cheap; done every few seconds). */
    syncPosition() {
        const name = this._lastWinner;
        if (!name)
            return;
        this._bus.call(name, MPRIS_PATH, 'org.freedesktop.DBus.Properties', 'Get',
            new GLib.Variant('(ss)', ['org.mpris.MediaPlayer2.Player', 'Position']),
            null, Gio.DBusCallFlags.NONE, 2000, this._cancellable, (conn, res) => {
                try {
                    const [v] = conn.call_finish(res).deepUnpack();
                    if (name === this._lastWinner)
                        this._setPosition(v.deepUnpack());
                } catch (e) {
                    // player gone, or no Position support
                }
            });
    }

    // ---- Spotify cover art ---------------------------------------------------

    _localArt(url) {
        if (/^file:\/\//i.test(url))
            return url;
        if (!SPOTIFY_ART.test(url))
            return '';
        const path = GLib.build_filenamev([ART_DIR,
            `${GLib.compute_checksum_for_string(GLib.ChecksumType.SHA1, url, -1)}.img`]);
        if (GLib.file_test(path, GLib.FileTest.EXISTS))
            return Gio.File.new_for_path(path).get_uri();
        this._downloadArt(url, path);
        return '';
    }

    _downloadArt(url, path) {
        if (this._artPending.has(url))
            return;
        this._artPending.add(url);
        const msg = Soup.Message.new('GET', url);
        this._artSession.send_and_read_async(msg, GLib.PRIORITY_LOW, this._cancellable, (s, res) => {
            this._artPending.delete(url);
            try {
                const bytes = s.send_and_read_finish(res);
                const type = msg.response_headers.get_content_type()[0] ?? '';
                if (msg.status_code !== 200 || !type.startsWith('image/') || bytes.get_size() > ART_MAX_BYTES)
                    return;
                GLib.mkdir_with_parents(ART_DIR, 0o700);
                GLib.file_set_contents(path, bytes.get_data());
                this._lastKey = null;  // the track now has a cover: tell the UI
                this._update();
            } catch (e) {
                // no cover this time
            }
        });
    }

    _active() {
        this._lastActionTime = Date.now();
        return this._proxies.get(this._lastWinner) ?? null;
    }

    playPause() {
        this._active()?.PlayPauseRemote(() => {});
    }

    next() {
        this._active()?.NextRemote(() => {});
    }

    previous() {
        this._active()?.PreviousRemote(() => {});
    }

    destroy() {
        this._cancellable.cancel();
        this._artSession.abort();
        if (this._ownerId)
            this._bus.signal_unsubscribe(this._ownerId);
        this._ownerId = 0;
        for (const name of [...this._proxies.keys()])
            this._remove(name);
        this._onChange = null;
    }
}
