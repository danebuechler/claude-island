// SPDX-License-Identifier: GPL-3.0-or-later
// Pixel-art pieces for the Claude panel, in the same style as the top bar
// meadow: a banner (night sky, distant hills, grass and both robots) that
// heads the card, and a strip of grass that edges its bottom.
//
// The banner animates only while the panel is open and something is going
// on: a wave when it opens, typing while Claude thinks. Otherwise it is a
// still picture and costs nothing.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import Cairo from 'cairo';

import {paintRobot, ROBOT_ORANGE} from './robot.js';

const LAVENDER = [0.71, 0.58, 0.90];
const GRASS = [[0.24, 0.48, 0.25], [0.31, 0.60, 0.29], [0.40, 0.72, 0.35]];
const GROUND = [0.18, 0.37, 0.20];
const PETALS = [[0.95, 0.55, 0.69], [0.96, 0.84, 0.28], [0.95, 0.95, 0.95], [0.71, 0.61, 0.95]];
const CELL = 2;
const RADIUS = 10;   // matches the card's corner radius (minus its border)

function hash(i, salt = 0) {
    const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
}

function rect(cr, x, y, w, h, [r, g, b], a = 1) {
    cr.setSourceRGBA(r, g, b, a);
    cr.rectangle(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    cr.fill();
}

// Clip to a rectangle with rounded top (or bottom) corners.
function roundedClip(cr, w, h, top) {
    const r = RADIUS;
    cr.newSubPath();
    if (top) {
        cr.arc(r, r, r, Math.PI, 1.5 * Math.PI);
        cr.arc(w - r, r, r, 1.5 * Math.PI, 2 * Math.PI);
        cr.lineTo(w, h);
        cr.lineTo(0, h);
    } else {
        cr.moveTo(0, 0);
        cr.lineTo(w, 0);
        cr.arc(w - r, h - r, r, 0, Math.PI / 2);
        cr.arc(r, h - r, r, Math.PI / 2, Math.PI);
    }
    cr.closePath();
    cr.clip();
}

function paintGrass(cr, w, groundY, h, salt, flowers = true) {
    rect(cr, 0, groundY, w, h - groundY, GROUND);
    rect(cr, 0, groundY, w, 1, [0.25, 0.48, 0.25]);
    for (let c = 0; c * CELL < w; c++) {
        const cells = 1 + Math.floor(hash(c, 12 + salt) * 2.5);
        const color = GRASS[Math.floor(hash(c, 13 + salt) * GRASS.length)];
        for (let k = 0; k < cells; k++)
            rect(cr, c * CELL, groundY - (k + 1) * CELL, CELL, CELL, color);
    }
    for (let i = 0; flowers && i < Math.floor(w / 46); i++) {
        const x = Math.round((14 + hash(i, 20 + salt) * (w - 28)) / CELL) * CELL;
        const col = PETALS[Math.floor(hash(i, 21 + salt) * PETALS.length)];
        const top = groundY - 6;
        rect(cr, x, top + 2, CELL, 4, GRASS[0]);
        rect(cr, x - CELL, top - 2, CELL * 3, CELL, col);
        rect(cr, x, top - 4, CELL, CELL * 3, col);
        rect(cr, x, top - 2, CELL, CELL, [0.96, 0.84, 0.28]);
    }
}

export const MeadowBanner = GObject.registerClass(
class MeadowBanner extends St.Widget {
    _init(height = 58) {
        super._init({
            style_class: 'claude-island-banner',
            layout_manager: new Clutter.BinLayout(),
            x_expand: true,
            height,
        });
        this._mode = 'idle';
        this._waveFrom = -1;
        this._timerId = 0;
        this._start = GLib.get_monotonic_time();
        this._t = 0;

        this._art = new St.DrawingArea({x_expand: true, y_expand: true});
        this._art.connect('repaint', () => this._paint());
        this.add_child(this._art);

        // Title and chips sit on top of the picture (see panel.js).
        this.row = new St.BoxLayout({
            style_class: 'claude-island-banner-row',
            x_expand: true,
            y_expand: true,
            y_align: Clutter.ActorAlign.START,
        });
        this.add_child(this.row);

        this.connect('notify::mapped', () => this._sync());
        this.connect('destroy', () => this._stop());
    }

    /** idle | working | waiting | done */
    setMode(mode) {
        if (mode === this._mode)
            return;
        this._mode = mode;
        this._sync();
        this._art.queue_repaint();
    }

    /** The orange robot waves hello (when the panel opens). */
    wave() {
        this._waveFrom = this._now();
        this._sync();
    }

    _now() {
        return (GLib.get_monotonic_time() - this._start) / 1e6;
    }

    get _animating() {
        const waving = this._waveFrom >= 0 && this._now() - this._waveFrom < 1.4;
        return waving || this._mode === 'working';
    }

    _sync() {
        const run = this.mapped && this._animating && St.Settings.get().enable_animations;
        if (run && !this._timerId) {
            this._timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 80, () => {
                this._art.queue_repaint();
                if (!this._animating) {
                    this._timerId = 0;
                    this._waveFrom = -1;
                    this._art.queue_repaint();
                    return GLib.SOURCE_REMOVE;
                }
                return GLib.SOURCE_CONTINUE;
            });
        } else if (!run) {
            this._stop();
        }
    }

    _stop() {
        if (this._timerId)
            GLib.source_remove(this._timerId);
        this._timerId = 0;
    }

    _paint() {
        const cr = this._art.get_context();
        const [w, h] = this._art.get_surface_size();
        const t = this._t = this._now();
        cr.setAntialias(Cairo.Antialias.NONE);
        roundedClip(cr, w, h, true);

        // Night sky in a few pixel bands, stars and a crescent moon.
        const bands = [[0.07, 0.08, 0.13], [0.08, 0.09, 0.15], [0.09, 0.11, 0.18], [0.11, 0.13, 0.21]];
        bands.forEach((c, i) => rect(cr, 0, i * (h / 4), w, h / 4 + 1, c));
        for (let i = 0; i < Math.floor(w / 26); i++)
            rect(cr, Math.round(hash(i, 1) * w), Math.round(3 + hash(i, 2) * (h - 26)), 1, 1, [1, 1, 1], 0.35 + 0.4 * hash(i, 3));
        // Pixel crescent moon in the corner.
        const disk = (x0, y0, col) => [3, 5, 7, 7, 7, 5, 3].forEach((wd, i) =>
            rect(cr, x0 + (7 - wd) / 2, y0 + i, wd, 1, col));
        disk(10, 5, [0.96, 0.93, 0.80]);
        disk(13, 4, bands[0]);

        // Distant hills, then the grass the robots stand on.
        const groundY = h - 10;
        for (let x = 0; x < w; x += CELL) {
            const hy = groundY - 6 - Math.round((Math.sin(x / 37) + Math.sin(x / 13 + 1)) * 2.2);
            rect(cr, x, hy, CELL, groundY - hy, [0.10, 0.20, 0.14]);
        }
        paintGrass(cr, w, groundY, h, 0);

        // The two robots, standing in the grass.
        const size = 34;
        const s = size / 26;
        const top = groundY - 20 * s;
        const working = this._mode === 'working';
        const happy = this._mode === 'done';
        const wave = this._waveFrom >= 0 ? Math.min(1, (t - this._waveFrom) / 1.4) : -1;
        const draw = (x, body, opts) => {
            cr.save();
            cr.setAntialias(Cairo.Antialias.DEFAULT);
            cr.translate(x - size / 2, top);
            cr.scale(s, s);
            paintRobot(cr, {t, glow: false, body, santa: true, ...opts});
            cr.restore();
        };
        draw(25, LAVENDER, {mode: happy ? 'done' : 'idle', look: 1.2});
        draw(61, ROBOT_ORANGE, {
            mode: this._mode === 'waiting' ? 'waiting' : happy ? 'done' : working ? 'working' : 'idle',
            look: working ? 1.2 : -1.2,
            wave: working ? -1 : wave,
            t: working || wave >= 0 ? t : 0,
        });
        cr.$dispose();
    }
});

// A strip of grass and flowers along the card's bottom edge.
export const GrassStrip = GObject.registerClass(
class GrassStrip extends St.DrawingArea {
    _init() {
        super._init({style_class: 'claude-island-grass-strip', x_expand: true, height: 12});
        this.connect('repaint', () => {
            const cr = this.get_context();
            const [w, h] = this.get_surface_size();
            cr.setAntialias(Cairo.Antialias.NONE);
            roundedClip(cr, w, h, false);
            paintGrass(cr, w, 6, h, 7, false);
            cr.$dispose();
        });
    }
});
