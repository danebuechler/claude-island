// SPDX-License-Identifier: GPL-3.0-or-later
// The Claude Island robot: an orange rounded-square face with two dot eyes and
// two small arms, drawn with Cairo so it stays crisp at any scale.
//
// Modes: idle (blinks, waves now and then), working (bobs, glows), waiting
// (amber glow), done (happy eyes), singing (sways, sings, music notes).

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import Cairo from 'cairo';

const BODY = [0.851, 0.467, 0.341];   // Claude orange, #D97757
const EYE = [0.11, 0.11, 0.12];
const GLOW_WORKING = [1.0, 0.64, 0.45];
const GLOW_WAITING = [0.96, 0.71, 0.27];

const ANIMATED = new Set(['working', 'waiting', 'singing']);

function roundedRect(cr, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    cr.newSubPath();
    cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
    cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    cr.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI);
    cr.closePath();
}

// An arm hanging from its shoulder at (px, py), rotated by `angle`
// (0 = straight down, negative = raised outward on the right side).
function arm(cr, px, py, angle, dy = 0) {
    cr.save();
    cr.translate(px, py + dy);
    cr.rotate(angle);
    roundedRect(cr, -1.6, -0.4, 3.2, 4.6, 1.5);
    cr.restore();
}

// A single eighth note with its head at (x, y).
function note(cr, x, y, alpha) {
    cr.setSourceRGBA(1, 1, 1, alpha);
    cr.save();
    cr.translate(x, y);
    cr.rotate(-0.35);
    cr.scale(1.15, 0.85);
    cr.arc(0, 0, 1, 0, 2 * Math.PI);
    cr.restore();
    cr.fill();
    cr.setLineWidth(0.55);
    cr.moveTo(x + 0.95, y);
    cr.lineTo(x + 0.95, y - 3.4);
    cr.lineTo(x + 2.2, y - 2.4);
    cr.stroke();
}

const smooth = x => x * x * (3 - 2 * x);

export const ClaudeRobot = GObject.registerClass(
class ClaudeRobot extends St.DrawingArea {
    _init(size = 26) {
        super._init({
            style_class: 'claude-island-robot',
            width: size,
            height: size,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._mode = 'idle';
        this._eyeOpen = 1;      // 1 open .. 0 closed
        this._wave = -1;        // wave progress 0..1, or -1 when not waving
        this._startTime = GLib.get_monotonic_time();
        this._blinkId = 0;
        this._waveId = 0;

        this._timeline = new Clutter.Timeline({
            actor: this,
            duration: 1000,
            repeat_count: -1,
        });
        this._timeline.connect('new-frame', () => this.queue_repaint());

        this.connect('repaint', () => this._draw());
        this.connect('destroy', () => this._onDestroy());

        this._scheduleBlink();
        this._scheduleWave();
    }

    get mode() {
        return this._mode;
    }

    setMode(mode) {
        if (mode === this._mode)
            return;
        this._mode = mode;

        if (ANIMATED.has(mode))
            this._timeline.start();
        else
            this._timeline.stop();

        this._scheduleBlink();
        this._scheduleWave();
        this.queue_repaint();
    }

    // Play one wave now (also used for testing).
    wave() {
        this._waveTimeline?.stop();
        const tl = new Clutter.Timeline({actor: this, duration: 1400});
        tl.connect('new-frame', () => {
            this._wave = tl.get_progress();
            this.queue_repaint();
        });
        tl.connect('stopped', () => {
            if (this._destroyed)
                return;
            this._wave = -1;
            this.queue_repaint();
            this._scheduleWave();
        });
        this._waveTimeline = tl;
        tl.start();
    }

    _scheduleWave() {
        if (this._waveId)
            GLib.source_remove(this._waveId);
        this._waveId = 0;
        if (this._mode !== 'idle')
            return;
        const delay = 9000 + Math.floor(Math.random() * 7000);
        this._waveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._waveId = 0;
            this.wave();
            return GLib.SOURCE_REMOVE;
        });
    }

    _scheduleBlink() {
        if (this._blinkId)
            GLib.source_remove(this._blinkId);
        // Busy robots blink more often; idle ones blink lazily.
        const base = this._mode === 'working' ? 2200 : 4500;
        const delay = base + Math.floor(Math.random() * 1800);
        this._blinkId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this._blinkId = 0;
            this._blink();
            return GLib.SOURCE_REMOVE;
        });
    }

    _blink() {
        // Close and reopen over ~160ms, driven by a short timeline.
        const tl = new Clutter.Timeline({actor: this, duration: 160});
        tl.connect('new-frame', () => {
            const p = tl.get_progress();
            this._eyeOpen = Math.abs(1 - 2 * p);
            this.queue_repaint();
        });
        tl.connect('completed', () => {
            this._eyeOpen = 1;
            this.queue_repaint();
            this._scheduleBlink();
        });
        tl.start();
        this._blinkTimeline = tl;
    }

    _draw() {
        const cr = this.get_context();
        const [w, h] = this.get_surface_size();
        const t = (GLib.get_monotonic_time() - this._startTime) / 1e6;
        const mode = this._mode;
        const busy = mode === 'working' || mode === 'waiting';
        const singing = mode === 'singing';

        // Everything below is in a 26-unit design grid scaled to the actor.
        const s = Math.min(w, h) / 26;
        cr.save();
        cr.translate((w - 26 * s) / 2, (h - 26 * s) / 2);
        cr.scale(s, s);

        const bob = busy ? Math.sin(t * 2 * Math.PI / 1.3) * 1.6 : 0;

        // Soft glow behind the robot while working or waiting.
        if (busy) {
            const pulse = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI / 1.6);
            const [r, g, b] = mode === 'waiting' ? GLOW_WAITING : GLOW_WORKING;
            const grad = new Cairo.RadialGradient(13, 13 + bob, 2, 13, 13 + bob, 13);
            grad.addColorStopRGBA(0, r, g, b, 0.30 + 0.25 * pulse);
            grad.addColorStopRGBA(1, r, g, b, 0);
            cr.setSource(grad);
            cr.paint();
        }

        // Music notes float up beside a singing robot.
        if (singing) {
            for (const offset of [0, 1.1]) {
                const q = ((t + offset) % 2.2) / 2.2;
                note(cr, 21.4 + q * 2 + Math.sin(q * 7) * 0.5, 11 - q * 6,
                    0.9 * Math.sin(q * Math.PI));
            }
        }

        cr.translate(0, bob);
        if (singing) {
            // Sway to the beat, pivoting at the feet.
            cr.translate(13, 21);
            cr.rotate(0.11 * Math.sin(t * 2 * Math.PI / 0.9));
            cr.translate(-13, -21);
        }

        // Arms.
        cr.setSourceRGB(...BODY);
        let leftDy = 0, rightDy = 0, rightAngle = 0;
        if (busy) {
            const wiggle = Math.sin(t * 2 * Math.PI / 0.65) * 0.8;
            leftDy = -wiggle;
            rightDy = wiggle;
        } else if (singing) {
            rightAngle = -0.5 - 0.25 * Math.sin(t * 2 * Math.PI / 0.9);
        }
        if (this._wave >= 0) {
            // Raise the right arm, wave it three times, lower it.
            const p = this._wave;
            const lift = p < 0.2 ? smooth(p / 0.2) : p > 0.8 ? smooth((1 - p) / 0.2) : 1;
            rightAngle = lift * (-2.75 + 0.42 * Math.sin(p * 2 * Math.PI * 3));
        }
        arm(cr, 3.8, 13.6, 0, leftDy);
        arm(cr, 22.2, 13.6, rightAngle, rightDy);
        cr.fill();

        // Face.
        roundedRect(cr, 5.5, 5, 15, 15, 4.2);
        cr.fill();

        // Eyes: happy arcs when done or singing, otherwise blinking dots.
        cr.setSourceRGB(...EYE);
        if (mode === 'done' || singing) {
            cr.setLineWidth(1.5);
            cr.setLineCap(Cairo.LineCap.ROUND);
            for (const x of [10, 16]) {
                cr.moveTo(x - 1.6, 12.6);
                cr.lineTo(x, 11);
                cr.lineTo(x + 1.6, 12.6);
            }
            cr.stroke();
        } else {
            const ry = 1.7 * Math.max(0.12, this._eyeOpen);
            for (const x of [10, 16]) {
                cr.save();
                cr.translate(x, 12);
                cr.scale(1, ry / 1.7);
                cr.arc(0, 0, 1.7, 0, 2 * Math.PI);
                cr.restore();
                cr.fill();
            }
        }

        // Singing mouth: an "o" that opens and closes with the beat.
        if (singing) {
            const open = 0.25 + 0.75 * Math.abs(Math.sin(t * 2 * Math.PI / 0.45 + 0.8 * Math.sin(t * 1.3)));
            cr.save();
            cr.translate(13, 16.3);
            cr.scale(1.5, 0.35 + 1.25 * open);
            cr.arc(0, 0, 1, 0, 2 * Math.PI);
            cr.restore();
            cr.fill();
        }

        cr.restore();
        cr.$dispose();
    }

    _onDestroy() {
        this._destroyed = true;
        for (const id of ['_blinkId', '_waveId']) {
            if (this[id])
                GLib.source_remove(this[id]);
            this[id] = 0;
        }
        this._timeline?.stop();
        this._timeline = null;
        this._blinkTimeline?.stop();
        this._blinkTimeline = null;
        this._waveTimeline?.stop();
        this._waveTimeline = null;
    }
});
