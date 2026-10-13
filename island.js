// SPDX-License-Identifier: GPL-3.0-or-later
// Claude Island in the top bar: the whole bar becomes the robots' meadow
// (scene.js), drawn behind every existing button. Nothing in the bar is
// moved or replaced. A click on any empty part of the bar opens the Claude
// panel, which grows out of the spot that was clicked.

import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {TopBarScene} from './scene.js';
import {LyricsFetcher} from './lyrics.js';

const DONE_FLASH_MS = 2600;
const LYRIC_TICK_MS = 125;    // karaoke highlight refresh while playing
const RESYNC_EVERY_MS = 2000; // re-read the player's exact position

export const ClaudeIsland = GObject.registerClass({
    Signals: {'activate': {}},
}, class ClaudeIsland extends TopBarScene {
    _init() {
        super._init();
        this._status = 'idle';
        this._track = null;
        this._flashId = 0;
        this._laterId = 0;
        this._lyricsFetcher = new LyricsFetcher();
        this._lyrics = null;       // [{time, text}] for the current song
        this._media = null;

        // An invisible spot the panel grows out of: where the bar was clicked.
        this._anchor = new St.Widget({opacity: 0});
        this.add_child(this._anchor);

        this.connect('destroy', () => {
            if (this._flashId)
                GLib.source_remove(this._flashId);
            this._flashId = 0;
            if (this._laterId)
                global.compositor.get_laters().remove(this._laterId);
            this._laterId = 0;
            this._panel?.disconnectObject(this);
            this._panel?._clickGesture?.disconnectObject(this);
            global.display.disconnectObject(this);
            if (this._grabEndId)
                global.display.disconnect(this._grabEndId);
            this._grabEndId = 0;
            for (const b of this._boxes ?? [])
                b.disconnectObject(this);
            this._stopLyrics();
            if (this._retryId)
                GLib.source_remove(this._retryId);
            this._retryId = 0;
            this._lyricsFetcher.destroy();
        });
        this._render();
    }

    /**
     * Put the scene into the top bar, underneath its three button sections.
     * The bar lays out only its own sections, so we size the scene to the bar
     * whenever the bar is laid out, and again before the next frame if the
     * scene itself asks for it.
     */
    attach(panel) {
        this._panel = panel;
        panel.insert_child_below(this, panel.get_first_child());
        panel.connectObject('notify::allocation', () => this._fit(), this);
        this.connect('queue-relayout', () => this._queueFit());
        // A click on any empty part of the bar opens the panel. The bar's own
        // gesture already claims presses on empty space (to drag maximized
        // windows), so we listen to it rather than compete with it.
        panel._clickGesture?.connectObject('recognize', () => this._onBarPress(), this);
        global.display.connectObject('grab-op-begin', (_d, win) => {
            this._lastGrab = win ? {win, rect: win.get_frame_rect(), at: GLib.get_monotonic_time()} : null;
        }, this);
        // Keep the mountain in the gap between the clock group and the icons.
        this._boxes = [panel._centerBox, panel._rightBox];
        for (const b of this._boxes)
            b.connectObject('notify::allocation', () => this._placeMountain(), this);
        this._fit();
    }

    // A press on empty bar space. If GNOME didn't start dragging a maximized
    // window from there (it does so just before we hear about the press),
    // it's a click: open the panel. If it did, wait: a "drag" that ends
    // without the window moving was a click too.
    _onBarPress() {
        if (Main.modalCount > 0)
            return;
        // The panel grows out of where the bar was pressed.
        // When a maximized window can be dragged from here, GNOME has already
        // started that drag and the gesture's coordinates are reset to 0, so
        // fall back to where the pointer actually is.
        const gx = this._panel._clickGesture.get_coords_abs()?.x ?? 0;
        const x = gx > 0 ? gx : global.get_pointer()[0];
        const [px] = this.get_transformed_position();
        this._anchor.translation_x = Math.round(x - px - 20);
        const g = this._lastGrab;
        const dragging = g && GLib.get_monotonic_time() - g.at < 100 * 1000;
        if (!dragging) {
            this.emit('activate');
            return;
        }
        const {win, rect: before} = g;
        if (this._grabEndId)
            global.display.disconnect(this._grabEndId);
        this._grabEndId = global.display.connect('grab-op-end', (_d, w) => {
            global.display.disconnect(this._grabEndId);
            this._grabEndId = 0;
            const after = w?.get_frame_rect();
            const still = w === win && after && after.x === before.x && after.y === before.y &&
                after.width === before.width && after.height === before.height;
            if (still && GLib.get_monotonic_time() - g.at < 600 * 1000)
                this.emit('activate');
        });
    }

    _queueFit() {
        if (this._laterId)
            return;
        this._laterId = global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
            this._laterId = 0;
            this._fit();
            return GLib.SOURCE_REMOVE;
        });
    }

    _fit() {
        if (!this._panel)
            return;
        const b = this._panel.get_allocation_box();
        this.allocate(new Clutter.ActorBox({x1: 0, y1: 0, x2: b.get_width(), y2: b.get_height()}));
        this._placeMountain();
    }

    _placeMountain() {
        const p = this._panel;
        if (!p)
            return;
        const center = p._centerBox.get_allocation_box();
        const right = p._rightBox.get_allocation_box();
        // The right section starts where its first visible button does.
        const first = p._rightBox.get_children().find(c => c.visible && c.width > 0);
        const rightStart = first ? right.x1 + first.get_allocation_box().x1 : right.x1;
        const gapL = center.x2, gapR = rightStart;

        // The stage: free space between the workspace dots and the clock.
        const left = p._leftBox.get_allocation_box();
        const leftKids = p._leftBox.get_children().filter(c => c.visible && c.width > 0);
        const leftEnd = leftKids.length ? left.x1 + leftKids[leftKids.length - 1].get_allocation_box().x2 : left.x1;
        const firstCenter = p._centerBox.get_children().find(c => c.visible && c.width > 0);
        const centerStart = firstCenter ? center.x1 + firstCenter.get_allocation_box().x1 : center.x1;
        this.setStage(leftEnd + 10, centerStart - 10);

        // Where the bar's buttons are, so the scenery can keep clear of them.
        const ranges = [];
        for (const section of [p._leftBox, p._centerBox, p._rightBox]) {
            const sb = section.get_allocation_box();
            for (const c of section.get_children()) {
                if (!c.visible || c.width <= 0)
                    continue;
                const cb = c.get_allocation_box();
                ranges.push([Math.round(sb.x1 + cb.x1), Math.round(sb.x1 + cb.x2)]);
            }
        }
        this.setBusyRanges(ranges);
        this.setMountainX(gapR - gapL > 120 ? (gapL + gapR) / 2 : p.width * 0.75);
    }

    // The panel morphs out of, and hides, this actor.
    get pill() {
        return this._anchor;
    }

    get scene() {
        return this;
    }

    // React to the Claude Code status file. A working -> done change keeps
    // the robots happy for a moment as they come out.
    setStatus(state, prev) {
        this._status = state;
        if (prev === null)
            this.placeInstant(state === 'working' || state === 'waiting');
        if (state === 'done' && (prev === 'working' || prev === 'waiting')) {
            if (this._flashId)
                GLib.source_remove(this._flashId);
            this._flashId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DONE_FLASH_MS, () => {
                this._flashId = 0;
                this._render();
                return GLib.SOURCE_REMOVE;
            });
        }
        this._render();
    }

    /** The MediaWatcher, for the playback position used to sync lyrics. */
    setMedia(media) {
        this._media = media;
    }

    setTrack(track) {
        const prev = this._track;
        this._track = track;
        this.setMusic(!!track?.playing);
        const song = track ? `${track.busName}\n${track.title}\n${track.artist}` : null;
        if (song !== this._song) {
            this._song = song;
            this._lyrics = null;
            this._lyricIndex = 0;
            this._lyricHook = null;  // the old song's lyrics are gone
            if (this._retryId)
                GLib.source_remove(this._retryId);
            this._retryId = 0;
            this.setLyric(null);
            if (track?.title && this._isMusicApp(track))
                this._loadLyrics(track, song);
        }
        if (prev?.playing !== track?.playing)
            this._syncLyricTimer();
        this._showLyric();
        this._render();
    }

    // Lyrics are looked up only for music players, so the titles of videos
    // and browser tabs are never sent to the lyrics service.
    _isMusicApp(track) {
        return /^(spotify|rhythmbox|elisa|lollypop|amberol|strawberry|clementine|audacious|quodlibet|tauon|cmus|mpd|g4music|gapless|io\.bassi\.Amberol)/i
            .test(track.busName.replace(/^org\.mpris\.MediaPlayer2\./, ''));
    }

    async _loadLyrics(track, song, attempt = 1) {
        const result = await this._lyricsFetcher.get(track);
        if (song !== this._song)
            return; // the song changed meanwhile
        if (result === undefined && attempt < 3) {
            // The lookup failed (offline?): try again a little later.
            this._retryId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 20, () => {
                this._retryId = 0;
                if (song === this._song)
                    this._loadLyrics(track, song, attempt + 1);
                return GLib.SOURCE_REMOVE;
            });
            return;
        }
        this._lyrics = result?.lines?.length ? result.lines : null;
        this._syncLyricTimer();
        this._showLyric();
    }

    // Lyrics follow the player's position, extrapolated between reads and
    // re-read from the player every 2 s (and on every play/pause/seek). They
    // update in the scene's own frames (see _lyricHook), which also wake up
    // exactly when the next line starts. Nothing runs while paused.
    _syncLyricTimer() {
        this._lyricHook = this._lyrics && this._track?.playing && this._media
            ? () => this._lyricTick() : null;
        this._showLyric();
        this._wake();
    }

    _lyricTick() {
        const lines = this._lyrics;
        if (!lines || !this._media)
            return Infinity;
        const now = GLib.get_monotonic_time();
        if (!this._lastSync || now - this._lastSync > RESYNC_EVERY_MS * 1000) {
            this._lastSync = now;
            this._media.syncPosition();
        }
        this._showLyric();
        const i = this._lyricIndex ?? 0;
        const untilNext = i + 1 < lines.length
            ? lines[i + 1].time - this._media.getPosition() : Infinity;
        return Math.max(0.01, Math.min(LYRIC_TICK_MS / 1000, untilNext));
    }

    _stopLyrics() {
        this._lyricHook = null;
    }

    _showLyric() {
        const lines = this._lyrics;
        if (!lines || !this._track || !this._media) {
            this.setLyric(null);
            return;
        }
        const pos = this._media.getPosition();
        // The last line whose time has come.
        let i = this._lyricIndex ?? 0;
        if (i >= lines.length || lines[i].time > pos)
            i = 0;
        while (i + 1 < lines.length && lines[i + 1].time <= pos)
            i++;
        this._lyricIndex = i;
        if (pos < lines[0].time) {
            this.setLyric('♪', 0);
            return;
        }
        const start = lines[i].time;
        const end = i + 1 < lines.length ? lines[i + 1].time : start + 4;
        // Sung over most of the gap to the next line, like karaoke.
        const span = Math.max(0.5, (end - start) * 0.9);
        this.setLyric(lines[i].text, (pos - start) / span);
    }

    _desiredMode() {
        if (this._status === 'working' || this._status === 'waiting')
            return this._status;
        if (this._flashId)
            return 'done';
        if (this._track?.playing)
            return 'singing';
        return 'idle';
    }

    _render() {
        this.setMode(this._desiredMode());
    }

    // The mountain rises out of the ground when the extension starts.
    playEntrance() {
        const m = this.mountain;
        m.set_pivot_point(0.5, 1);
        m.scale_y = 0.2;
        m.ease({
            scale_y: 1,
            duration: 400,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
    }
});
