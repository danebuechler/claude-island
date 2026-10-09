// SPDX-License-Identifier: GPL-3.0-or-later
// The top bar pill. Resting look follows Dynamic Music Pill's panel pill
// (28px tall, fully rounded, translucent rgb(40,40,40), faint 1px border,
// soft shadow) so the two sit together in the top bar.

import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {ClaudeRobot} from './robot.js';

const MORPH_MS = 300;
const DONE_FLASH_MS = 2600;

const STATUS_TEXT = {
    working: 'Working',
    waiting: 'Needs you',
    done: 'Done',
};

// A bin that may be squeezed below its text width (it clips instead).
const ClipBin = GObject.registerClass(
class ClipBin extends St.Bin {
    vfunc_get_preferred_width(forHeight) {
        const [, nat] = super.vfunc_get_preferred_width(forHeight);
        return [0, nat];
    }
});

export const ClaudeIsland = GObject.registerClass({
    Signals: {'activate': {}},
}, class ClaudeIsland extends PanelMenu.Button {
    _init() {
        // No PopupMenu: the expanded panel is our own pop-down.
        super._init(0.5, 'Claude Island', true);
        this.style_class = 'claude-island-button';

        this._pill = new St.BoxLayout({
            style_class: 'claude-island-pill',
            y_align: Clutter.ActorAlign.CENTER,
            reactive: true,
            track_hover: true,
        });
        this._pill.translation_y = -1;
        this._pill.set_pivot_point(0.5, 0);
        this.add_child(this._pill);

        this._robot = new ClaudeRobot(26);
        this._pill.add_child(this._robot);

        this._label = new St.Label({
            style_class: 'claude-island-label',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        // Clip (rather than overflow) while the pill animates narrower.
        this._labelBin = new ClipBin({
            child: this._label,
            clip_to_allocation: true,
            x_align: Clutter.ActorAlign.START,
            visible: false,
        });
        this._pill.add_child(this._labelBin);

        // The whole top bar slot is clickable, not just the pill shape.
        const click = new Clutter.ClickGesture();
        click.connect('recognize', () => this.emit('activate'));
        this.add_action(click);

        this._status = 'idle';
        this._track = null;
        this._flashId = 0;
        this._fadeId = 0;
        this.connect('destroy', () => this._clearFlash());
        this._render();
    }

    get pill() {
        return this._pill;
    }

    get robot() {
        return this._robot;
    }

    // React to the Claude Code status file. A working -> done change plays a
    // short "done" flash before the pill settles.
    setStatus(state, prev) {
        this._status = state;
        if (state === 'done' && (prev === 'working' || prev === 'waiting')) {
            this._flashDone();
            return;
        }
        if (state === 'working' || state === 'waiting')
            this._clearFlash();
        this._render();
    }

    // Now-playing info from MediaWatcher (null when there is none).
    setTrack(track) {
        this._track = track;
        this._render();
    }

    // What the pill shows, by priority: done flash, Claude working/waiting,
    // a playing track, then the resting robot.
    _mode() {
        if (this._flashId)
            return 'done';
        if (this._status === 'working' || this._status === 'waiting')
            return this._status;
        if (this._track?.playing)
            return 'music';
        return 'idle';
    }

    _render() {
        const mode = this._mode();
        const music = mode === 'music';

        // While music plays the robot stays and sings along.
        this._robot.setMode(music ? 'singing' : mode);

        let text = STATUS_TEXT[mode] ?? '';
        if (music) {
            const {title, artist} = this._track;
            text = artist ? `${title} · ${artist}` : title;
        }
        this._label[music ? 'add_style_class_name' : 'remove_style_class_name']('track');
        // Without text the icon centers in the (min-width) resting pill.
        this._robot.x_expand = !text;
        this._robot.x_align = Clutter.ActorAlign.CENTER;
        this.setText(text);

        for (const s of ['working', 'waiting', 'done', 'music'])
            this._pill[mode === s ? 'add_style_class_name' : 'remove_style_class_name'](s);
    }

    _flashDone() {
        this._clearFlash();
        this._flashId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DONE_FLASH_MS, () => {
            this._flashId = 0;
            this._render();
            return GLib.SOURCE_REMOVE;
        });
        this._fadeId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 450, () => {
            this._fadeId = 0;
            this._pill.remove_style_class_name('flash');
            return GLib.SOURCE_REMOVE;
        });
        this._render();
        this._pill.add_style_class_name('flash');

        this._pill.set_pivot_point(0.5, 0.5);
        this._pill.ease({
            scale_x: 1.08,
            scale_y: 1.08,
            duration: 120,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => this._pill.ease({
                scale_x: 1,
                scale_y: 1,
                duration: MORPH_MS,
                mode: Clutter.AnimationMode.EASE_OUT_BACK,
            }),
        });
    }

    _clearFlash() {
        for (const id of ['_flashId', '_fadeId']) {
            if (this[id])
                GLib.source_remove(this[id]);
            this[id] = 0;
        }
        this._pill.remove_style_class_name('flash');
    }

    // Pop the pill down out of the top bar when it first appears.
    playEntrance() {
        this._pill.set_pivot_point(0.5, 0);
        this._pill.scale_y = 0.2;
        this._pill.opacity = 0;
        this._pill.ease({
            scale_y: 1,
            opacity: 255,
            duration: MORPH_MS,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
    }

    // Change the text, smoothly resizing the pill around it. Growing uses a
    // springy overshoot; shrinking eases without one so text never gets cut.
    setText(text) {
        text = text || '';
        if (text === (this._labelBin.visible ? this._label.text : ''))
            return;

        const from = this._pill.width;
        this._pill.remove_transition('width');
        this._label.remove_all_transitions();
        if (text) {
            this._label.text = text;
            this._label.opacity = 0;
            this._labelBin.show();
        } else {
            this._labelBin.hide();
        }

        this._pill.set_width(-1);
        const [, to] = this._pill.get_preferred_width(-1);
        if (from > 0 && Math.abs(to - from) >= 1) {
            this._pill.width = from;
            this._pill.ease({
                width: to,
                duration: MORPH_MS,
                mode: to > from
                    ? Clutter.AnimationMode.EASE_OUT_BACK
                    : Clutter.AnimationMode.EASE_OUT_QUAD,
                onStopped: () => this._pill.set_width(-1),
            });
        }
        if (text) {
            this._label.ease({
                opacity: 255,
                delay: 90,
                duration: 200,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
    }
});
