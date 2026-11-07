// SPDX-License-Identifier: GPL-3.0-or-later
// The top bar scene: a pixel-art meadow spanning the whole top bar, behind
// all of its buttons, where the orange robot and its lavender girlfriend
// frolic, and a mountain in the free space right of the clock with their
// home carved into it: a room with his desk and her kitchen, always visible.
//
// When Claude Code starts working they jump, dive into the ground where
// they stand, tunnel off (a little mound races along the ground) and pop up
// out of the floor inside the mountain, leaving tiny footprints that fade.
// He sits at the desk and types; she cooks and brings him food and water.
// An amber "!" appears when Claude needs approval. When the work is done
// they dive into the floor, tunnel back and pop out in the meadow.
//
// Mail: a mailbox stands in the free space right of the workspace dots. Its
// little blue flag pops up (with a soft glow) while there is unread mail.
// When a notification comes in, a mailman drives over from the left in his
// mail truck, hops out, walks over and posts it in the mailbox, and drives
// off again.
//
// Built for low CPU use: static scenery is drawn once per change into its
// own layers, characters and effects are small sprites moved by actor
// translation (effects are shown and hidden with opacity, which never
// relayouts the top bar), and one timer runs only while something moves
// (~30 fps when travelling, ~6 fps for in-place animation, otherwise it
// sleeps until the next blink). It stays still when GNOME's animations are
// turned off.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import Cairo from 'cairo';

import {paintRobot, ROBOT_ORANGE} from './robot.js';

const TICK_MOVE = 1 / 30;
const TICK_ANIM = 1 / 6;
const TICK_SING = 1 / 8;     // singing mouths and notes
const TICK_SNOW = 1 / 3;     // falling snow (pixel flakes move 1-3 px a step)
const TWINKLE_EVERY = 0.6;   // s between the Christmas lights' changes
const TRAIN_LAP = 14;        // s for the toy train to go once round the tree
const SWAY_EVERY = 6;
const CELL = 2;
const ROBOT = 22;
const RUN_SPEED = 55;
const WALK_SPEED = 38;
const MOLE_SPEED = 300;     // the mound racing along the ground
const MATE_FOLLOW_S = 0.9;  // she follows him this long after
const PRINT_FADE = 3;       // s for footprints to fade
const MOUNTAIN_W = 214;
const ROOM_X = 32;          // the room's left edge inside the mountain
const ROOM_W = 150;
const ROOM_TOP = 8;
const TRUCK_W = 44;
const TRUCK_H = 22;
const DRIVE_SPEED = 170;    // the mail truck
const DOOR = 30;            // the truck's door, from its back end
const MAILBOX_W = 16;
const FLAG = 18;            // the flag's sprite, with room for its glow

const LAVENDER = [0.71, 0.58, 0.90];
const GRASS = [[0.24, 0.48, 0.25], [0.31, 0.60, 0.29], [0.40, 0.72, 0.35]];
const GROUND = [0.18, 0.37, 0.20];
const GROUND_TOP = [0.25, 0.48, 0.25];
const DIRT = [0.29, 0.20, 0.13];
const DIRT_DARK = [0.22, 0.15, 0.10];
const DIRT_LIGHT = [0.38, 0.27, 0.18];
const HEART = [0.96, 0.45, 0.55];
const POSTAL_BLUE = [0.47, 0.60, 0.82];
const USPS_BLUE = [0.20, 0.34, 0.66];
const USPS_RED = [0.82, 0.20, 0.22];
const TRUCK_WHITE = [0.94, 0.95, 0.96];
const TRUCK_SHADE = [0.76, 0.78, 0.82];
const GLASS = [0.17, 0.24, 0.34];
const TIRE = [0.10, 0.10, 0.12];
const FLAG_BLUE = [0.30, 0.60, 1.0];
// Winter (the holiday look): snow, pine trees, Christmas lights.
const SNOW = [0.86, 0.90, 0.96];
const SNOW_TOP = [0.97, 0.98, 1.0];
const SNOW_SHADE = [0.72, 0.78, 0.88];
const PINE = [0.12, 0.36, 0.22];
const PINE_LIGHT = [0.18, 0.46, 0.28];
const TRUNK = [0.36, 0.24, 0.15];
const BULBS = [[0.95, 0.25, 0.25], [0.30, 0.85, 0.40], [1.0, 0.82, 0.25], [0.35, 0.60, 1.0], [1.0, 0.55, 0.20]];
const PETALS = [
    [0.95, 0.55, 0.69], [0.96, 0.84, 0.28], [0.95, 0.95, 0.95],
    [0.71, 0.61, 0.95], [0.91, 0.51, 0.42],
];

function hash(i, salt = 0) {
    const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
    return x - Math.floor(x);
}

function rect(cr, x, y, w, h, [r, g, b], a = 1) {
    cr.setSourceRGBA(r, g, b, a);
    cr.rectangle(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    cr.fill();
}

function layer(painter, params = {}) {
    const area = new St.DrawingArea(params);
    area.connect('repaint', () => {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        cr.setAntialias(Cairo.Antialias.NONE);
        painter(cr, w, h);
        cr.$dispose();
    });
    return area;
}

function paintHeart(cr) {
    for (const [x, y, w] of [[1, 0, 1], [3, 0, 1], [0, 1, 5], [1, 2, 3], [2, 3, 1]])
        rect(cr, x, y, w, 1, HEART);
}

// The mail truck, facing right: a white boxy van with the blue and red
// stripe and an envelope on its side. Wheels touch the bottom of the sprite.
function paintTruck(cr) {
    rect(cr, 1, 1, 28, 15, TRUCK_WHITE);             // cargo box
    rect(cr, 29, 5, 10, 11, TRUCK_WHITE);            // cab
    rect(cr, 39, 10, 4, 6, TRUCK_WHITE);             // hood
    rect(cr, 1, 1, 28, 1, [1, 1, 1]);
    rect(cr, 29, 6, 1, 9, TRUCK_SHADE);              // door seam
    rect(cr, 31, 6, 2, 4, GLASS);                    // side window
    rect(cr, 34, 6, 5, 4, GLASS);                    // windshield
    rect(cr, 35, 7, 1, 1, [0.55, 0.68, 0.82]);
    rect(cr, 40, 7, 1, 2, [0.25, 0.25, 0.28]);       // mirror
    rect(cr, 1, 11, 42, 2, USPS_BLUE);
    rect(cr, 1, 13, 42, 1, USPS_RED);
    rect(cr, 1, 14, 42, 2, TRUCK_SHADE);
    // Envelope on the side.
    rect(cr, 9, 3, 11, 7, USPS_BLUE);
    rect(cr, 10, 4, 9, 5, TRUCK_WHITE);
    for (let i = 0; i < 5; i++) {
        rect(cr, 10 + i, 4 + i * 0.8, 1, 1, USPS_BLUE);
        rect(cr, 18 - i, 4 + i * 0.8, 1, 1, USPS_BLUE);
    }
    rect(cr, 42, 11, 1, 1, [1, 0.92, 0.55]);         // headlight
    rect(cr, 0, 3, 1, 3, [0.90, 0.25, 0.20]);        // tail light
    rect(cr, 0, 16, 44, 1, [0.25, 0.25, 0.28]);      // bumper line
    for (const x of [5, 32]) {
        rect(cr, x, 15, 7, 7, TIRE);
        rect(cr, x + 1, 14, 5, 1, TIRE);
        rect(cr, x + 3, 17, 2, 2, [0.62, 0.62, 0.65]);
    }
}

// A rural mailbox on a wooden post. Origin: 8 px left of its center, 20 px
// above the ground.
function paintMailbox(cr) {
    const wood = [0.47, 0.32, 0.19], woodDark = [0.36, 0.24, 0.14];
    rect(cr, 7, 10, 2, 12, wood);
    rect(cr, 8, 10, 1, 12, woodDark);
    rect(cr, 5, 10, 6, 1, woodDark);
    const body = [0.74, 0.76, 0.80];
    rect(cr, 3, 2, 10, 1, body);
    rect(cr, 2, 3, 12, 7, body);
    rect(cr, 3, 3, 9, 1, [0.90, 0.92, 0.95]);       // shine on the rounded top
    rect(cr, 2, 9, 12, 1, [0.55, 0.57, 0.62]);
    rect(cr, 13, 3, 1, 6, [0.58, 0.60, 0.65]);       // door
    rect(cr, 14, 5, 1, 2, [0.45, 0.46, 0.50]);       // handle
}

// The flag: a little pole with a blue flag and a soft blue glow. The pole
// pivots at (9, 13); it is drawn standing up and rotated down when folded.
function paintFlag(cr) {
    cr.setAntialias(Cairo.Antialias.DEFAULT);
    const [r, g, b] = FLAG_BLUE;
    const glow = new Cairo.RadialGradient(11.5, 3.5, 1, 11.5, 3.5, 7.5);
    glow.addColorStopRGBA(0, r, g, b, 0.55);
    glow.addColorStopRGBA(1, r, g, b, 0);
    cr.setSource(glow);
    cr.paint();
    cr.setAntialias(Cairo.Antialias.NONE);
    rect(cr, 8, 1, 1, 13, [0.30, 0.30, 0.34]);
    rect(cr, 9, 1, 5, 4, FLAG_BLUE);
    rect(cr, 9, 1, 5, 1, [0.62, 0.82, 1.0]);
}

const box = (x, y, w, h) => new Clutter.ActorBox({x1: x, y1: y, x2: x + w, y2: y + h});

// Setting an actor property, even to its current value, makes GNOME redraw;
// only touch what actually changed so idle wake-ups cost no frame.
function setIf(actor, prop, value) {
    if (actor[prop] !== value)
        actor[prop] = value;
}

// Effects are shown with opacity rather than visibility: hiding or showing
// an actor would relayout the whole top bar.
function show(actor, on) {
    setIf(actor, 'opacity', on ? 255 : 0);
}

function blankPose() {
    return {hop: 0, sitY: 0, look: 0, wave: -1, happy: false, armSwing: null,
        still: false, typing: false, sink: 0, hidden: false};
}

// One robot: its sprite, position and what it is doing.
class Character {
    constructor(scene, name, body) {
        this.name = name;
        this.body = body;
        this.sprite = new St.DrawingArea({opacity: 0});
        this.sprite.connect('repaint', () => scene._paintChar(this));
        this.heart = layer(paintHeart, {opacity: 0});
        this.mound = layer(cr => scene._paintMound(cr), {opacity: 0});
        this.spray = layer(cr => scene._paintSpray(cr, this), {opacity: 0});
        this.x = -1;
        this.dir = 1;
        this.pose = blankPose();
        // meadow | waitToGo | dive | mole | popUp | room | ...
        this.phase = 'meadow';
        this.act = null;
        this.queue = [];
        this.nextBlink = 2 + Math.random() * 3;
        this.eyesShut = false;
    }

    get free() {
        return !this.act && !this.queue.length;
    }

    clearActs() {
        this.act = null;
        this.queue = [];
    }
}

export const TopBarScene = GObject.registerClass(
class TopBarScene extends St.Widget {
    _init() {
        super._init({
            style_class: 'claude-island-scene',
            clip_to_allocation: true,
            reactive: false,
        });
        this._mode = 'idle';
        this._paused = false;
        this._start = GLib.get_monotonic_time();
        this._last = this._start;
        this._t = 0;
        this._wakeId = 0;
        this._L = null;
        this._w = 0;
        this._h = 0;
        this._mountainX = -1;
        this._sway = 0;
        this._nextSway = SWAY_EVERY;
        this._leanFlower = null;
        this._soloUntil = 0;
        this._socialNext = true;
        this._prints = [];
        this._screenTick = 0;
        this._desk = {food: false, water: false, foodAt: 0, waterAt: 0};
        this._carry = null;
        this._thanksUntil = 0;
        this._music = false;       // something is playing: they sing along
        this._stage = null;        // {x0, x1}: free space left of the clock
        this._mailX = null;        // the mailbox's center, or null: no room for it
        this._mailCount = 0;
        this._flagUp = false;
        this._courier = null;      // the mailman's current delivery

        this._hero = new Character(this, 'hero', ROBOT_ORANGE);
        this._mate = new Character(this, 'mate', LAVENDER);
        this._chars = [this._hero, this._mate];

        this._bg = layer((cr, w, h) => this._paintBackground(cr, w, h));
        this._mountain = layer((cr, w, h) => this._paintMountain(cr, w, h));
        this._marks = layer((cr, w, h) => this._paintMarks(cr, w, h));
        this._furniture = layer(cr => this._paintFurniture(cr, true));
        this._front = layer((cr, w, h) => this._paintFront(cr, w, h));
        this._screen = layer(cr => this._paintScreen(cr));
        this._kitchenFx = layer(cr => this._paintKitchenFx(cr));
        this._items = layer(cr => this._paintDeskItems(cr));
        this._carrySprite = layer(cr => this._paintCarry(cr), {opacity: 0});
        this._bang = layer(cr => this._paintBang(cr), {opacity: 0});
        // Winter: Christmas lights on the house, and snow falling in front.
        this._holiday = true;
        this._lights = layer((cr, w, h) => this._paintLights(cr, w, h));
        this._train = layer(cr => this._paintTrain(cr));
        // Each flake is its own tiny actor, moved by translation: only the
        // pixels it touches are redrawn (a full-width snow layer repainted
        // every frame cost about 5% CPU).
        this._snow = new St.Widget({layout_manager: new Clutter.FixedLayout()});
        this._flakes = [];
        this._twinkle = 0;
        this._nextTwinkle = 0;

        // Mail: the mailman (a robot in postal blue), his truck, the mailbox
        // and its flag.
        this._postman = new Character(this, 'postman', POSTAL_BLUE);
        this._truck = layer(paintTruck, {opacity: 0});
        this._truck.set_pivot_point(0.5, 0.5);
        this._mailbox = layer(paintMailbox, {opacity: 0});
        this._flag = layer(paintFlag, {opacity: 0});
        this._flag.set_pivot_point(9 / FLAG, 13 / FLAG);
        this._flag.rotation_angle_z = 90;

        const order = [this._bg, this._mountain, this._lights, this._train, this._marks, this._mate.sprite, this._hero.sprite,
            this._furniture, this._front, this._screen, this._kitchenFx, this._items,
            this._carrySprite, this._bang];
        for (const c of this._chars)
            order.push(c.mound, c.spray, c.heart);
        order.push(this._postman.sprite, this._truck, this._mailbox, this._flag, this._snow);
        for (const a of order)
            this.add_child(a);

        this._anim = St.Settings.get();
        this._anim.connectObject('notify::enable-animations', () => this._wake(), this);
        this.connect('notify::mapped', () => this._wake());
        this.connect('destroy', () => this._onDestroy());
    }

    // The island positions this actor itself (see island.js), so it never
    // asks the top bar for space.
    vfunc_get_preferred_width(_forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(_forWidth) {
        return [0, 0];
    }

    vfunc_allocate(alloc) {
        this.set_allocation(alloc);
        const w = Math.round(alloc.get_width());
        const h = Math.round(alloc.get_height());
        this._groundY = h - 5;
        this._robotTop = this._groundY - 17;
        for (const a of [this._bg, this._front])
            a.allocate(box(0, 0, w, h));
        this._snow.allocate(box(0, 0, w, h));
        for (const a of [this._mountain, this._lights, this._marks, this._furniture])
            a.allocate(box(0, 0, MOUNTAIN_W, h));
        for (const c of this._chars) {
            c.sprite.allocate(box(0, this._robotTop, ROBOT, ROBOT));
            c.heart.allocate(box(0, 0, 7, 6));
            c.mound.allocate(box(0, 0, 12, 6));
            c.spray.allocate(box(0, 0, 26, 16));
        }
        // Room-relative effect layers: monitor, kitchen, desk items.
        const dy = this._groundY - 21;   // furniture is laid out for a floor at y = 21
        this._screen.allocate(box(ROOM_X + 32 + 22, 5 + dy, 36, 10));
        this._kitchenFx.allocate(box(ROOM_X + 96, 2 + dy, 36, 14));
        this._items.allocate(box(ROOM_X + 32 + 28, 9 + dy, 12, 7));
        this._train.allocate(box(ROOM_X - 2, 8 + dy, 24, 16));
        this._carrySprite.allocate(box(0, 0, 8, 6));
        if (this._anchor)
            this._anchor.allocate(box(0, 0, 40, h));
        this._bang.allocate(box(0, 0, 5, 9));
        this._postman.sprite.allocate(box(0, this._robotTop, ROBOT, ROBOT));
        this._truck.allocate(box(0, this._groundY - TRUCK_H + 2, TRUCK_W, TRUCK_H));
        this._mailbox.allocate(box(0, this._groundY - 20, MAILBOX_W, 22));
        this._flag.allocate(box(0, this._groundY - 25, FLAG, FLAG));

        if (w !== this._w || h !== this._h) {
            this._w = w;
            this._h = h;
            this._relayoutScene();
        }
    }

    /** The holiday look on or off: snow, falling snow, pine trees, Christmas lights. */
    setHoliday(on) {
        if (on === this._holiday)
            return;
        this._holiday = on;
        this._clearFlakes();
        for (const c of this._chars)
            c.sprite.queue_repaint();   // Santa hats on or off
        for (const a of [this._bg, this._front, this._mountain, this._lights, this._train])
            a.queue_repaint();
        this._wake();
    }

    _clearFlakes() {
        this._snow.destroy_all_children();
        this._flakes = [];
    }

    /** Where the mountain goes (its center x); set by the island. */
    setMountainX(x) {
        x = Math.round(x);
        if (x === this._mountainX)
            return;
        this._mountainX = x;
        if (this._w)
            this._relayoutScene();
    }

    get mountain() {
        return this._mountain;
    }

    /** Free space left of the clock, where they sing when music plays. */
    setStage(x0, x1) {
        x0 = Math.round(x0);
        x1 = Math.round(x1);
        if (this._stage?.x0 === x0 && this._stage?.x1 === x1)
            return;
        this._stage = x1 - x0 > 60 ? {x0, x1} : null;
        for (const c of this._chars) {
            if (c.act?.kind === 'stage')
                c.act = null; // walk to the new spot
        }
        this._wake();
    }

    /** Music playing or not: they sing along (and keep singing at work). */
    setMusic(playing) {
        if (playing === this._music)
            return;
        this._music = playing;
        this._wake();
    }

    // ---- mail -----------------------------------------------------------------

    /** Where the mailbox stands (its center x), or null to put it away. */
    setMailbox(x) {
        x = x === null ? null : Math.round(x);
        if (x === this._mailX)
            return;
        this._mailX = x;
        this._flowerList = null;
        this._bg.queue_repaint();
        show(this._mailbox, x !== null);
        if (x !== null) {
            setIf(this._mailbox, 'translation_x', x - MAILBOX_W / 2);
            setIf(this._flag, 'translation_x', x - 4 - 9);
        }
        this._updateFlag();
        if (x === null && this._courier)
            this._endDelivery();
    }

    /** How much unread mail there is: the flag is up while there is any. */
    setMailCount(n) {
        this._mailCount = n;
        this._updateFlag();
    }

    _updateFlag() {
        // While the mailman is on his way, the flag goes up when he posts
        // the letter, not before.
        const up = this._mailX !== null && this._mailCount > 0 && !this._courier?.holdFlag;
        if (up === this._flagUp)
            return;
        this._flagUp = up;
        this._flag.remove_all_transitions();
        this._flag.ease({
            opacity: up ? 255 : 0,
            rotation_angle_z: up ? 0 : 90,
            duration: up ? 450 : 250,
            mode: up ? Clutter.AnimationMode.EASE_OUT_BACK : Clutter.AnimationMode.EASE_IN_QUAD,
        });
    }

    /** The mailbox's center x in the scene, or null. */
    get mailboxX() {
        return this._mailX;
    }

    get delivering() {
        return !!this._courier;
    }

    /**
     * Send the mailman with a letter ({sender, text, emma}). Returns false if
     * he can't go now (already out, no mailbox, or animations are off).
     */
    deliver(letter) {
        if (this._courier || this._mailX === null || !this._anim.enable_animations || !this._L)
            return false;
        this._courier = {
            letter,
            phase: 'arrive',
            from: this._t,
            truckX: -TRUCK_W - 6,
            truckDir: 1,
            holdFlag: !this._flagUp,
        };
        const pm = this._postman;
        pm.pose = {...blankPose(), hidden: true};
        pm.letter = true;
        this._truck.scale_x = 1;
        this._wake();
        return true;
    }

    /** Called when a delivery is over (for the next letter). */
    _onDeliveryDone() {
    }

    /** Is scene x on the mailbox? */
    mailHit(x) {
        return this._mailX !== null && Math.abs(x - this._mailX) <= 11;
    }

    /** x ranges covered by the bar's buttons; no flowers grow behind them. */
    setBusyRanges(ranges) {
        const key = JSON.stringify(ranges);
        if (key === this._busyKey)
            return;
        this._busyKey = key;
        this._busy = ranges;
        this._flowerList = null;
        this._bg.queue_repaint();
    }

    _relayoutScene() {
        const w = this._w;
        const center = this._mountainX > 0 ? this._mountainX : Math.round(w * 0.72);
        const mx = Math.round(Math.max(0, Math.min(w - MOUNTAIN_W, center - MOUNTAIN_W / 2)));
        const cx = mx + ROOM_X;          // room's left edge, in scene coordinates
        const deskX = cx + 32;
        const old = this._L;
        this._L = {
            min: 14,
            max: Math.max(40, mx - 14),  // they play left of the mountain
            mx, cx, deskX,
            roomMin: cx + 8,
            roomMax: cx + ROOM_W - 8,
            desk: cx + 44,
            serve: deskX + 38,
            stove: cx + 93,
            sink: cx + 109,
            lean: cx + 126,
            popHero: cx + 22,
            popMate: cx + 118,
        };
        // Keep anyone inside the mountain in the same spot of the room.
        if (old) {
            for (const c of this._chars) {
                if (this._inRoom(c))
                    c.x += this._L.cx - old.cx;
            }
            this._prints.forEach(p => (p.x += this._L.cx - old.cx));
        }
        this._flowerList = null;
        if (this._hero.x < 0)
            this._hero.x = Math.round(this._L.max * 0.4);
        if (this._mate.x < 0) {
            this._mate.x = this._hero.x + 24;
            this._mate.dir = -1;
        }
        for (const a of [this._mountain, this._lights, this._marks, this._furniture])
            setIf(a, 'translation_x', mx);
        for (const a of [this._screen, this._kitchenFx, this._items, this._train])
            setIf(a, 'translation_x', mx);
        for (const a of [this._bg, this._front, this._mountain, this._lights, this._furniture, this._marks])
            a.queue_repaint();
        this._clearFlakes();  // re-seeded for the new width
        this._placeAll();
        if (!this._idleId) {
            this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._idleId = 0;
                this._wake();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    get _atWork() {
        return this._mode === 'working' || this._mode === 'waiting';
    }

    get _lit() {
        return this._atWork && this._inRoom(this._hero);
    }

    _inRoom(c) {
        return ['popUp', 'toDesk', 'desk', 'toStation', 'kitchen', 'roomDive'].includes(c.phase);
    }

    _repaintRoom() {
        for (const a of [this._mountain, this._furniture, this._front, this._screen, this._items, this._kitchenFx, this._lights, this._train])
            a.queue_repaint();
    }

    setMode(mode) {
        if (mode === this._mode)
            return;
        const wasLit = this._lit;
        this._mode = mode;
        if (this._atWork && this._hero.phase === 'leaveDesk')
            this._hero.phase = 'toDesk';
        if (this._lit !== wasLit)
            this._repaintRoom();
        this._wake();
    }

    setPaused(paused) {
        if (paused === this._paused)
            return;
        this._paused = paused;
        this._wake();
    }

    /** Called once with the first known status: place without animating. */
    placeInstant(atWork) {
        const L = this._L;
        for (const c of this._chars)
            c.clearActs();
        if (atWork) {
            this._hero.phase = 'desk';
            this._mate.phase = 'kitchen';
            if (L) {
                this._hero.x = L.desk;
                this._mate.x = L.lean;
            }
        } else {
            this._hero.phase = this._mate.phase = 'meadow';
        }
        this._repaintRoom();
        this._wake();
    }

    // ---- driver -------------------------------------------------------------

    _running() {
        return this.mapped && !this._paused && this._anim.enable_animations && this._L;
    }

    _wake() {
        if (this._wakeId)
            GLib.source_remove(this._wakeId);
        this._wakeId = 0;
        if (!this._L)
            return;
        if (this._running()) {
            this._last = GLib.get_monotonic_time();
            this._update();
        } else if (!this._anim.enable_animations) {
            this._placeStatic();
        }
    }

    _update() {
        this._wakeId = 0;
        const now = GLib.get_monotonic_time();
        const dt = Math.min(0.25, (now - this._last) / 1e6);
        this._last = now;
        const t = this._t = (now - this._start) / 1e6;
        const wasLit = this._lit;

        let next = this._step(this._L, t, dt);

        for (const c of this._chars) {
            if (c.pose.hidden)
                continue;
            if (t >= c.nextBlink + 0.14)
                c.nextBlink = t + 2.5 + Math.random() * 3.5;
            c.eyesShut = t >= c.nextBlink;
            next = Math.min(next, (c.eyesShut ? c.nextBlink + 0.14 : c.nextBlink) - t);
        }
        if (this._holiday) {
            this._stepSnow(t, dt);
            next = Math.min(next, TICK_SNOW);
            this._train.queue_repaint();   // the toy train moves on the snow frames
            // The lights change on a snow frame, so they cost no frames of their own.
            if (t >= this._nextTwinkle) {
                this._twinkle++;
                this._nextTwinkle = t + TWINKLE_EVERY;
                this._lights.queue_repaint();
            }
        }
        if (t >= this._nextSway) {
            this._sway++;
            this._nextSway = t + SWAY_EVERY;
            this._bg.queue_repaint();
        }
        next = Math.min(next, this._nextSway - t);
        if (this._lit !== wasLit)
            this._repaintRoom();

        this._placeAll();
        for (const c of this._chars) {
            if (c.pose.hidden)
                continue;
            const p = c.pose, mode = this._charMode(c);
            const animating = this._music || p.typing || p.wave >= 0 || p.armSwing !== null ||
                (!p.still && ['singing', 'working', 'waiting'].includes(mode));
            const key = `${mode}|${c.eyesShut}|${p.look}|${p.happy}|${p.still}`;
            if (animating || key !== c.drawnKey) {
                c.drawnKey = key;
                c.sprite.queue_repaint();
            }
        }
        next = Math.min(next, this._drawPostman(t));

        if (!Number.isFinite(next))
            return;
        const ms = Math.max(15, Math.round(next * 1000));
        this._wakeId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._wakeId = 0;
            if (this._running())
                this._update();
            return GLib.SOURCE_REMOVE;
        });
    }

    _placeStatic() {
        const L = this._L;
        const h = this._hero, m = this._mate;
        if (this._atWork) {
            h.phase = 'desk';
            m.phase = 'kitchen';
            h.x = L.desk;
            m.x = L.lean;
            h.pose = {...blankPose(), sitY: -1, look: 1.2, still: true};
            m.pose = {...blankPose(), look: -1.2, still: true};
        } else {
            for (const c of this._chars) {
                c.phase = 'meadow';
                c.x = Math.max(L.min, Math.min(c.x, L.max));
                c.pose = blankPose();
            }
        }
        this._prints = [];
        for (const c of this._chars) {
            c.drawnKey = null;
            c.sprite.queue_repaint();
        }
        if (this._courier)
            this._endDelivery();
        this._marks.queue_repaint();
        this._repaintRoom();
        this._placeAll();
    }

    // ---- characters ---------------------------------------------------------

    _walk(c, to, speed, dt) {
        const d = to - c.x;
        if (Math.abs(d) < 1) {
            c.x = to;
            return true;
        }
        c.dir = Math.sign(d);
        c.x += c.dir * Math.min(Math.abs(d), speed * dt);
        return false;
    }

    _gait(c, p, t, amp) {
        p.hop = -Math.abs(Math.sin(t * Math.PI / 0.32)) * amp;
        p.look = 1.2 * c.dir;
        p.armSwing = 0.55 * Math.sin(t * Math.PI / 0.32);
    }

    _face(c, other) {
        c.dir = Math.sign(other.x - c.x) || c.dir;
    }

    _clampX(x) {
        return Math.max(this._L.min, Math.min(x, this._L.max));
    }

    _charMode(c) {
        if (c === this._hero && c.phase === 'desk' && this._atWork)
            return this._thanksUntil > this._t ? 'done' : this._mode;
        if (this._music && c.phase === 'meadow')
            return 'singing';
        return c.pose.happy ? 'done' : 'idle';
    }

    _paintChar(c) {
        const cr = c.sprite.get_context();
        const p = c.pose;
        cr.scale(ROBOT / 26, ROBOT / 26);
        if (c === this._postman) {
            paintRobot(cr, {
                t: this._t,
                mode: p.happy ? 'done' : 'idle',
                eyeOpen: c.eyesShut ? 0 : 1,
                look: p.look,
                armSwing: p.armSwing,
                glow: false,
                body: c.body,
                mailman: true,
                letter: !!c.letter,
            });
            cr.$dispose();
            return;
        }
        const sing = this._music;   // keep singing along, even at work
        paintRobot(cr, {
            t: p.still && !sing ? 0 : this._t,
            mode: this._charMode(c),
            eyeOpen: c.eyesShut ? 0 : 1,
            wave: p.wave,
            look: p.look,
            armSwing: p.armSwing,
            glow: false,
            body: c.body,
            sing,
            santa: this._holiday,
        });
        cr.$dispose();
    }

    _placeAll() {
        if (!this._L)
            return;
        const h = this._hero, m = this._mate;
        for (const c of this._chars) {
            const p = c.pose;
            setIf(c.sprite, 'opacity', p.hidden ? 0 : 255);
            setIf(c.sprite, 'translation_x', Math.round(c.x - ROBOT / 2));
            const ty = Math.round(p.hop + p.sitY + p.sink);
            setIf(c.sprite, 'translation_y', ty);
            // Sinking into (or rising out of) the ground: hide what's below it.
            const visibleH = this._groundY - this._robotTop - ty;
            if (p.sink > 0 && visibleH < ROBOT) {
                const clipH = Math.max(0, visibleH);
                if (c.clipH !== clipH) {
                    c.clipH = clipH;
                    c.sprite.set_clip(0, 0, ROBOT, clipH);
                }
            } else if (c.sprite.has_clip) {
                c.clipH = undefined;
                c.sprite.remove_clip();
            }

            // Mound racing along the ground, and the dirt spray.
            show(c.mound, !!c.moundOn);
            if (c.moundOn) {
                setIf(c.mound, 'translation_x', Math.round(c.moundX - 6));
                setIf(c.mound, 'translation_y', this._groundY - 4);
            }
            show(c.spray, !!c.sprayOn);
            if (c.sprayOn) {
                setIf(c.spray, 'translation_x', Math.round(c.sprayX - 13));
                setIf(c.spray, 'translation_y', this._groundY - 15);
            }

            // Hearts: smelling a flower, a hug, or thanks for dinner.
            const smell = c.act?.kind === 'smell' && c.phase === 'meadow';
            const love = c === h && h.act?.kind === 'love' && m.act?.kind === 'love';
            const thanks = c === h && this._thanksUntil > this._t && h.phase === 'desk' && m.phase === 'kitchen';
            show(c.heart, smell || love || thanks);
            if (love || thanks) {
                setIf(c.heart, 'translation_x', Math.round((h.x + m.x) / 2 - 3));
                setIf(c.heart, 'translation_y', Math.max(0, this._robotTop - 6));
            } else if (smell) {
                setIf(c.heart, 'translation_x', Math.round(c.x + (c.dir > 0 ? 4 : -10)));
                setIf(c.heart, 'translation_y', Math.max(0, this._robotTop - 5));
            }
        }
        const bang = this._mode === 'waiting' && h.phase === 'desk' &&
            this._thanksUntil <= this._t && Math.floor(this._t * 2) % 3 !== 2;
        show(this._bang, bang);
        setIf(this._bang, 'translation_x', Math.round(h.x + 9));
        setIf(this._bang, 'translation_y', Math.max(0, this._robotTop - 7));
        const carrying = !!this._carry && m.phase === 'kitchen';
        show(this._carrySprite, carrying);
        if (carrying) {
            setIf(this._carrySprite, 'translation_x', Math.round(m.x + m.dir * 6 - 4));
            setIf(this._carrySprite, 'translation_y', this._groundY - 10);
        }

        // The mail truck (bumping along while it drives) and the mailman.
        const k = this._courier;
        show(this._truck, !!k);
        if (k) {
            setIf(this._truck, 'translation_x', Math.round(k.truckX));
            const driving = k.phase === 'arrive' || (k.phase === 'leave' && k.truckDir < 0);
            setIf(this._truck, 'translation_y', driving && Math.floor(this._t * 9) % 2 ? -1 : 0);
        }
        const pm = this._postman;
        const hidden = !k || pm.pose.hidden;
        setIf(pm.sprite, 'opacity', hidden ? 0 : 255);
        if (!hidden) {
            setIf(pm.sprite, 'translation_x', Math.round(pm.x - ROBOT / 2));
            setIf(pm.sprite, 'translation_y', Math.round(pm.pose.hop));
        }
    }

    // ---- behaviour ----------------------------------------------------------

    _step(L, t, dt) {
        let next = Infinity;
        if (this._atWork)
            this._goToWork(t);
        else
            this._goHome(t);

        const stage = this._music && !this._atWork && this._stage;
        if (stage) {
            // Music on: both head to the stage left of the clock and sing.
            this._endFlower();
            // (right end of the stage: the mailbox is at its left end)
            const spots = {hero: this._stage.x1 - 46, mate: this._stage.x1 - 22};
            for (const c of this._chars) {
                if (c.phase === 'meadow' && c.act?.kind !== 'stage') {
                    c.clearActs();
                    c.act = {kind: 'stage', to: spots[c.name], start: t};
                }
            }
        } else {
            for (const c of this._chars) {
                if (c.act?.kind === 'stage')
                    c.clearActs();
            }
            if (!this._atWork && this._chars.every(c => c.phase === 'meadow'))
                this._direct(t);
        }

        for (const c of this._chars) {
            const p = blankPose();
            next = Math.min(next, this._stepChar(c, L, t, dt, p));
            c.pose = p;
            c.sprayOn = c.sprayFrom !== undefined && t - c.sprayFrom < 0.6;
            if (c.sprayOn) {
                c.spray.queue_repaint();
                next = Math.min(next, TICK_MOVE);
            }
        }

        if (this._hero.pose.typing && ++this._screenTick % 2 === 0)
            this._screen.queue_repaint();

        // He finishes what she brought after a while.
        const d = this._desk;
        if (d.food && t - d.foodAt > 40) {
            d.food = false;
            this._items.queue_repaint();
        }
        if (d.water && t - d.waterAt > 50) {
            d.water = false;
            this._items.queue_repaint();
        }

        // Footprints fade away; keep redrawing them until they're gone.
        const before = this._prints.length;
        this._prints = this._prints.filter(f => t - f.born < PRINT_FADE);
        if (this._prints.length || before || this._marksDirty) {
            this._marksDirty = false;
            this._marks.queue_repaint();
            if (this._prints.length)
                next = Math.min(next, TICK_ANIM);
        }
        if (this._thanksUntil > t)
            next = Math.min(next, this._thanksUntil - t);
        // Singing (notes and mouths) needs a few frames a second.
        if (this._music && this._chars.some(c => !c.pose.hidden))
            next = Math.min(next, TICK_SING);
        next = Math.min(next, this._stepCourier(t, dt));
        return Math.max(0.015, next);
    }

    // ---- the mailman --------------------------------------------------------

    // Where the truck parks (its back end).
    _parkX() {
        return this._mailX + 22;
    }

    // Drive in, park, hop out, post the letter in the mailbox, get back in
    // and drive off.
    _stepCourier(t, dt) {
        const k = this._courier;
        if (!k)
            return Infinity;
        const pm = this._postman;
        const p = blankPose();
        const park = this._parkX();
        let next = TICK_MOVE;
        switch (k.phase) {
        case 'arrive': {
            // Slow down smoothly as the truck reaches its spot.
            const d = park - k.truckX;
            const v = Math.max(26, Math.min(DRIVE_SPEED, d * 2.6));
            k.truckX += Math.min(d, v * dt);
            p.hidden = true;
            if (park - k.truckX < 0.5) {
                k.truckX = park;
                k.phase = 'park';
                k.from = t;
            }
            break;
        }
        case 'park':
            p.hidden = true;
            if (t - k.from < 0.35) {
                next = 0.35 - (t - k.from);
            } else {
                k.phase = 'toBox';
                pm.x = park + DOOR;   // behind the truck, at its door
                pm.dir = 1;
            }
            break;
        case 'toBox':
            this._gait(pm, p, t, 1.5);
            if (this._walk(pm, this._mailX + 13, WALK_SPEED, dt)) {
                k.phase = 'post';
                k.from = t;
            }
            break;
        case 'post': {
            // Reach out to the mailbox, pop the letter in: up goes the flag.
            const q = (t - k.from) / 0.9;
            pm.dir = -1;
            p.look = -1.2;
            p.armSwing = 1.1 * Math.sin(Math.min(1, q) * Math.PI);
            if (q >= 0.45 && pm.letter) {
                pm.letter = false;
                k.holdFlag = false;
                this._updateFlag();
            }
            p.happy = q >= 0.45;
            if (q >= 1)
                k.phase = 'back';
            break;
        }
        case 'back':
            this._gait(pm, p, t, 1.5);
            p.happy = true;
            if (this._walk(pm, park + DOOR, WALK_SPEED, dt)) {
                k.phase = 'leave';
                k.from = t;
            }
            break;
        case 'leave': {
            p.hidden = true;
            const el = t - k.from;
            if (el < 0.4) {
                next = 0.4 - el;
                break;
            }
            if (k.truckDir > 0) {
                k.truckDir = -1;
                this._truck.scale_x = -1;   // turn around
            }
            k.truckX -= Math.min(DRIVE_SPEED * 1.2, 30 + (el - 0.4) * 220) * dt;
            if (k.truckX < -TRUCK_W - 8) {
                pm.pose = p;
                this._endDelivery();
                return Infinity;
            }
            break;
        }
        }
        pm.pose = p;
        return next;
    }

    _endDelivery() {
        this._courier = null;
        this._truck.opacity = 0;
        this._truck.scale_x = 1;
        this._postman.letter = false;
        this._postman.pose = {...blankPose(), hidden: true};
        this._postman.sprite.opacity = 0;
        this._updateFlag();
        this._onDeliveryDone();
    }

    // Blink, and redraw the mailman only when he looks different.
    _drawPostman(t) {
        const pm = this._postman, p = pm.pose;
        if (!this._courier || p.hidden)
            return Infinity;
        if (t >= pm.nextBlink + 0.14)
            pm.nextBlink = t + 2.5 + Math.random() * 3.5;
        pm.eyesShut = t >= pm.nextBlink;
        const key = `${pm.eyesShut}|${p.look}|${p.happy}|${pm.letter}`;
        if (p.armSwing !== null || key !== pm.drawnKey) {
            pm.drawnKey = key;
            pm.sprite.queue_repaint();
        }
        return (pm.eyesShut ? pm.nextBlink + 0.14 : pm.nextBlink) - t;
    }

    // Work started: whoever is in the meadow jumps and digs in (she a moment
    // after him).
    _goToWork(t) {
        this._endFlower();
        for (const c of this._chars) {
            if (c.phase === 'meadow') {
                c.clearActs();
                c.phase = c === this._hero ? 'dive' : 'waitToGo';
                c.phaseFrom = t;
                c.leaveAt = t + MATE_FOLLOW_S;
            }
        }
    }

    // Work is over: whoever is in the room dives into the floor.
    _goHome(t) {
        const h = this._hero, m = this._mate;
        if (['desk', 'toDesk'].includes(h.phase)) {
            h.phase = 'roomDive';
            h.phaseFrom = t;
            this._deskAct = null;
            m.leaveAt = t + MATE_FOLLOW_S;
        }
        if (['kitchen', 'toStation'].includes(m.phase) && h.phase !== 'desk' && t >= (m.leaveAt ?? 0)) {
            m.phase = 'roomDive';
            m.phaseFrom = t;
            m.clearActs();
            this._carry = null;
        }
    }

    _stepChar(c, L, t, dt, p) {
        switch (c.phase) {
        case 'waitToGo':
            this._face(c, this._hero);
            p.look = 1.2 * c.dir;
            if (t >= c.leaveAt) {
                c.phase = 'dive';
                c.phaseFrom = t;
            }
            return Math.max(0.015, Math.min(0.25, c.leaveAt - t));
        case 'dive':
        case 'roomDive':
            return this._diveStep(c, L, t, p);
        case 'mole':
            p.hidden = true;
            if (this._walkMound(c, c.moundTo, dt)) {
                c.moundOn = false;
                c.phase = 'popUp';
                c.phaseFrom = t;
                c.x = c.moundTo;
                c.sprayFrom = t;
                c.sprayX = c.x;
            }
            return TICK_MOVE;
        case 'popUp': {
            // Rise out of the ground, with a little hop at the top.
            const q = (t - c.phaseFrom) / 0.7;
            p.happy = true;
            p.sink = Math.max(0, 22 * (1 - q * 2));
            if (q > 0.5)
                p.hop = -Math.sin((q - 0.5) / 0.5 * Math.PI) * 5;
            if (q >= 1) {
                c.clearActs();
                if (c.inMeadowNext) {
                    c.phase = 'meadow';
                    c.inMeadowNext = false;
                    if (this._mode === 'done')
                        c.queue = [{kind: 'jump', dur: 1.3}];
                } else {
                    c.phase = c === this._hero ? 'toDesk' : 'toStation';
                }
            }
            return TICK_MOVE;
        }
        case 'toDesk':
            if (this._walk(c, L.desk, WALK_SPEED, dt))
                c.phase = 'desk';
            this._gait(c, p, t, 1.5);
            this._footprint(c, t);
            return TICK_MOVE;
        case 'desk':
            return this._deskStep(c, L, t, p);
        case 'toStation':
            if (this._walk(c, L.lean, WALK_SPEED, dt)) {
                c.phase = 'kitchen';
                c.clearActs();
            }
            this._gait(c, p, t, 1.5);
            this._footprint(c, t);
            return TICK_MOVE;
        case 'kitchen':
            return this._kitchenStep(c, L, t, dt, p);
        case 'meadow':
            c.x = this._clampX(c.x);
            return this._doActivity(c, t, dt, p);
        }
        p.hidden = true;
        return Infinity;
    }

    // Jump up, then dive head first into the ground (meadow or room floor),
    // and set off underground.
    _diveStep(c, L, t, p) {
        const q = (t - c.phaseFrom) / 0.8;
        p.happy = true;
        p.look = 1.2 * c.dir;
        if (q < 0.45) {
            p.hop = -Math.sin(q / 0.45 * Math.PI / 2) * (c.phase === 'roomDive' ? 5 : 9);
        } else {
            p.sink = -9 + (q - 0.45) / 0.55 * 31;
            p.armSwing = 2.6;
            if (c.sprayFrom === undefined || c.sprayFrom < c.phaseFrom) {
                c.sprayFrom = t;
                c.sprayX = c.x;
            }
        }
        if (q >= 1) {
            const toRoom = c.phase === 'dive';
            c.phase = 'mole';
            c.moundX = c.x;
            c.moundOn = true;
            if (toRoom) {
                c.moundTo = c === this._hero ? L.popHero : L.popMate;
            } else {
                // Back out to the meadow, a little way left of the mountain.
                c.moundTo = this._clampX(L.max - 30 - (c === this._mate ? 26 : 0) - Math.random() * 40);
                c.inMeadowNext = true;
            }
        }
        return TICK_MOVE;
    }

    _walkMound(c, to, dt) {
        const d = to - c.moundX;
        if (Math.abs(d) < 2) {
            c.moundX = to;
            return true;
        }
        c.moundX += Math.sign(d) * Math.min(Math.abs(d), MOLE_SPEED * dt);
        return false;
    }

    _deskStep(c, L, t, p) {
        c.x = L.desk;
        c.dir = 1;
        p.sitY = -1;
        if (this._thanksUntil > t) {
            p.look = 1.2;
            p.still = true;
            return this._thanksUntil - t;
        }
        p.look = this._mode === 'waiting' ? 0 : 1.2;
        if (this._mode === 'waiting') {
            p.still = true;
            return 0.5 - (t % 0.5);
        }
        let d = this._deskAct ??= {kind: 'type', until: t + 3 + Math.random() * 3};
        if (t >= d.until) {
            d = this._deskAct = d.kind === 'type'
                ? {kind: 'read', until: t + 1.5 + Math.random() * 2.5}
                : {kind: 'type', until: t + 3 + Math.random() * 3};
        }
        if (d.kind === 'type') {
            p.typing = true;
            return TICK_ANIM;
        }
        p.still = true;
        return d.until - t;
    }

    // Her kitchen routine: cook, bring food, pour, bring water, lean on the
    // counter; start again once he has finished.
    _planKitchen() {
        const L = this._L, d = this._desk;
        const q = [];
        if (!d.food) {
            q.push({kind: 'walk', to: L.stove});
            q.push({kind: 'cook', dur: 3.5 + Math.random() * 1.5});
            q.push({kind: 'walk', to: L.serve, carry: 'food'});
            q.push({kind: 'serve', item: 'food', dur: 0.9});
        }
        if (!d.water) {
            q.push({kind: 'walk', to: L.sink});
            q.push({kind: 'pour', dur: 2});
            q.push({kind: 'walk', to: L.serve, carry: 'water'});
            q.push({kind: 'serve', item: 'water', dur: 0.9});
        }
        q.push({kind: 'walk', to: L.lean});
        q.push({kind: 'lean', dur: 12 + Math.random() * 8});
        return q;
    }

    _kitchenStep(c, L, t, dt, p) {
        if (!this._lit) {
            // Lights are off until he's at his desk: wait by the fridge.
            c.dir = -1;
            p.look = -1.2;
            p.still = true;
            return 0.5;
        }
        if (!c.act) {
            if (!c.queue.length)
                c.queue = this._planKitchen();
            c.act = c.queue.shift();
            c.act.start = t;
            c.act.until = c.act.dur ? t + c.act.dur : undefined;
            if (c.act.kind === 'walk' && this._carry !== (c.act.carry ?? null)) {
                this._carry = c.act.carry ?? null;
                this._carrySprite.queue_repaint();
            }
        }
        const a = c.act;
        let next = Infinity, done = false;
        switch (a.kind) {
        case 'walk':
            done = this._walk(c, a.to, WALK_SPEED, dt);
            this._gait(c, p, t, 1.5);
            if (this._carry)
                p.armSwing = -0.9;
            this._footprint(c, t);
            next = TICK_MOVE;
            break;
        case 'cook':
            c.dir = 1;
            p.look = 1.2;
            p.armSwing = 0.5 * Math.sin(t * Math.PI / 0.5);
            this._kitchenFx.queue_repaint();
            next = TICK_ANIM;
            break;
        case 'pour':
            c.dir = 1;
            p.look = 1.2;
            p.armSwing = -0.9;
            this._kitchenFx.queue_repaint();
            next = TICK_ANIM;
            break;
        case 'serve':
            c.dir = -1;
            p.look = -1.2;
            p.armSwing = -0.9;
            p.happy = true;
            if (t >= a.until) {
                const d = this._desk;
                d[a.item] = true;
                d[`${a.item}At`] = t;
                this._carry = null;
                this._carrySprite.queue_repaint();
                this._items.queue_repaint();
                this._thanksUntil = t + 1.8;
            }
            break;
        case 'lean':
            c.dir = -1;
            p.look = -1.2;
            p.still = true;
            break;
        }
        if (a.until !== undefined) {
            if (t >= a.until)
                done = true;
            else
                next = Math.min(next, a.until - t);
        }
        if (done) {
            c.act = null;
            if (a.kind === 'cook' || a.kind === 'pour')
                this._kitchenFx.queue_repaint();
            next = TICK_MOVE;
        }
        return next;
    }

    // Tiny footprints on the room's floor; they fade in a few seconds.
    _footprint(c, t) {
        const last = c.lastPrint;
        if (!last || Math.abs(last.x - c.x) >= 4) {
            c.lastPrint = {x: Math.round(c.x), born: t, left: !(last?.left)};
            this._prints.push(c.lastPrint);
            this._marksDirty = true;
        }
    }

    _flowers() {
        if (!this._flowerList) {
            const L = this._L;
            const n = Math.max(3, Math.floor((L.max - L.min) / 40));
            const span = (L.max - L.min) / n;
            this._flowerList = [];
            for (let i = 0; i < n; i++) {
                const x = Math.round((L.min + span * (i + 0.2 + 0.6 * hash(i, 3))) / CELL) * CELL;
                if ((this._busy ?? []).some(([a, z]) => x > a - 6 && x < z + 6))
                    continue; // nothing grows right behind the bar's text and icons
                if (this._mailX !== null && Math.abs(x - this._mailX) < 14)
                    continue; // or under the mailbox
                this._flowerList.push({
                    x,
                    stem: 2 + Math.floor(hash(i, 5) * 3),
                    color: PETALS[Math.floor(hash(i, 7) * PETALS.length)],
                    center: hash(i, 9) > 0.5 ? [0.96, 0.84, 0.28] : [0.55, 0.33, 0.18],
                });
            }
        }
        return this._flowerList;
    }

    _endFlower() {
        if (this._leanFlower) {
            this._leanFlower = null;
            this._bg.queue_repaint();
        }
    }

    _soloActivity(c) {
        const other = c === this._hero ? this._mate : this._hero;
        const otherMoving = ['run', 'flower', 'follow', 'approach'].includes(other.act?.kind);
        const r = otherMoving ? 0.3 + Math.random() * 0.7 : Math.random();
        if (r < 0.2) {
            const span = 60 + Math.random() * 140;
            return {kind: 'run', to: this._clampX(c.x + (Math.random() < 0.5 ? -span : span))};
        }
        if (r < 0.4)
            return {kind: 'pause', dur: 2 + Math.random() * 2};
        if (r < 0.82)
            return {kind: 'rest', dur: 6 + Math.random() * 7};
        if (r < 0.88)
            return {kind: 'jump', dur: 1.3};
        if (r < 0.93)
            return {kind: 'wave', dur: 1.4};
        const flowers = this._flowers();
        if (!flowers.length)
            return {kind: 'pause', dur: 2};
        const near = flowers.filter(f => Math.abs(f.x - c.x) < 200);
        const pool = near.length ? near : flowers;
        const f = pool[Math.floor(Math.random() * pool.length)];
        return {kind: 'flower', to: this._clampX(f.x - 9 * (f.x > c.x ? 1 : -1)), flower: f};
    }

    _planTogether() {
        const h = this._hero, m = this._mate, L = this._L;
        const r = Math.random();
        if (r < 0.28) {
            h.queue = [{kind: 'await', for: 'love'}, {kind: 'love', dur: 2.4}];
            m.queue = [{kind: 'approach', gap: 15}, {kind: 'love', dur: 2.4}];
        } else if (r < 0.5) {
            const to = this._clampX(h.x + (Math.random() - 0.5) * 300);
            const rest = 6 + Math.random() * 5;
            h.queue = [{kind: 'run', to}, {kind: 'rest', dur: rest, faceOther: true}];
            m.queue = [{kind: 'run', to: this._clampX(to + 21)}, {kind: 'rest', dur: rest, faceOther: true}];
        } else if (r < 0.72) {
            const dir = h.x < (L.min + L.max) / 2 ? 1 : -1;
            const to = this._clampX(h.x + dir * (120 + Math.random() * 120));
            h.queue = [{kind: 'run', to, speed: 72}, {kind: 'jump', dur: 1.3}];
            m.queue = [{kind: 'follow', speed: 78, gap: 20}, {kind: 'jump', dur: 1.3}];
        } else if (r < 0.86) {
            h.queue = [{kind: 'wave', dur: 1.4, faceOther: true}];
            m.queue = [{kind: 'pause', dur: 0.6, faceOther: true}, {kind: 'wave', dur: 1.4, faceOther: true}];
        } else {
            const rest = 7 + Math.random() * 5;
            h.queue = [{kind: 'rest', dur: rest, faceOther: true}];
            m.queue = [{kind: 'approach', gap: 21}, {kind: 'rest', dur: rest - 1, faceOther: true}];
        }
    }

    _direct(t) {
        const h = this._hero, m = this._mate;
        if (t < this._soloUntil) {
            for (const c of this._chars) {
                if (c.free)
                    c.queue.push(this._soloActivity(c));
            }
            return;
        }
        if (!h.free || !m.free)
            return;
        if (this._socialNext) {
            this._planTogether();
            this._socialNext = false;
        } else {
            this._soloUntil = t + 18 + Math.random() * 14;
            this._socialNext = true;
        }
    }

    _doActivity(c, t, dt, p) {
        if (!c.act) {
            c.act = c.queue.shift() ?? null;
            if (!c.act)
                return 0.25;
            c.act.start = t;
            c.act.until = c.act.dur ? t + c.act.dur : undefined;
        }
        const a = c.act;
        const other = c === this._hero ? this._mate : this._hero;
        let next = Infinity;
        let done = false;
        if (a.faceOther)
            this._face(c, other);

        switch (a.kind) {
        case 'stage':
            // Walk to the spot, then stand facing the audience and sing.
            if (!this._walk(c, a.to, RUN_SPEED, dt)) {
                this._gait(c, p, t, 3);
                next = TICK_MOVE;
            } else {
                p.look = c === this._hero ? 0.6 : -0.6;
                next = TICK_ANIM;
            }
            break;
        case 'run':
        case 'flower':
            done = this._walk(c, a.to, a.speed ?? RUN_SPEED, dt);
            this._gait(c, p, t, 3);
            next = TICK_MOVE;
            if (done && a.kind === 'flower') {
                c.act = {kind: 'smell', start: t, until: t + 1.8, flower: a.flower};
                this._leanFlower = a.flower;
                this._bg.queue_repaint();
                return TICK_MOVE;
            }
            break;
        case 'approach': {
            const side = c.x < other.x ? -1 : 1;
            done = this._walk(c, this._clampX(other.x + side * a.gap), RUN_SPEED, dt);
            this._gait(c, p, t, 3);
            next = TICK_MOVE;
            break;
        }
        case 'follow': {
            const target = this._clampX(other.x - other.dir * a.gap);
            const arrived = this._walk(c, target, a.speed ?? RUN_SPEED, dt);
            done = arrived && other.act?.kind !== 'run';
            if (!arrived)
                this._gait(c, p, t, 3);
            next = TICK_MOVE;
            break;
        }
        case 'await':
            this._face(c, other);
            p.look = 1.2 * c.dir;
            done = other.act?.kind === a.for || other.free;
            next = TICK_MOVE;
            break;
        case 'love':
            this._face(c, other);
            p.look = 1.2 * c.dir;
            p.happy = true;
            break;
        case 'pause':
            if (!a.faceOther) {
                const slot = Math.floor((a.until - t) / 0.7) % 3;
                p.look = [0, 1.2, -1.2][slot];
                next = ((a.until - t) % 0.7) + 0.01;
            } else {
                p.look = 1.2 * c.dir;
            }
            break;
        case 'rest':
            p.sitY = 2;
            if (a.faceOther)
                p.look = 1.2 * c.dir;
            break;
        case 'jump': {
            const q = (t - a.start) / a.dur;
            p.hop = -Math.abs(Math.sin(q * Math.PI * 2)) * 6;
            p.happy = true;
            next = TICK_MOVE;
            break;
        }
        case 'wave':
            p.wave = Math.min(1, (t - a.start) / a.dur);
            p.look = a.faceOther ? 1.2 * c.dir : 0;
            next = TICK_ANIM;
            break;
        case 'smell':
            c.dir = Math.sign(a.flower.x - c.x) || 1;
            p.happy = true;
            break;
        }

        if (a.until !== undefined) {
            if (t >= a.until)
                done = true;
            else
                next = Math.min(next, a.until - t);
        }
        if (done) {
            if (a.kind === 'smell')
                this._endFlower();
            c.act = null;
            next = TICK_MOVE;
        }
        return next;
    }

    // ---- painting -----------------------------------------------------------

    _paintBackground(cr, w, h) {
        if (!this._L)
            return;
        const gy = this._groundY;
        const n = Math.floor(w / 70);
        for (let i = 0; i < n; i++) {
            const x = 10 + hash(i, 1) * (w - 20);
            rect(cr, Math.round(x / CELL) * CELL, Math.round(2 + hash(i, 6) * 5), 1, 1, [1, 1, 1], 0.35);
        }
        const winter = this._holiday;
        rect(cr, 0, gy, w, h - gy, winter ? SNOW : GROUND);
        rect(cr, 0, gy, w, 1, winter ? SNOW_TOP : GROUND_TOP);
        for (let c = 0; c * CELL < w; c += 7) {
            if (hash(c, 8) > 0.6)
                rect(cr, c * CELL, gy + 3, CELL, 1, winter ? SNOW_SHADE : [0.14, 0.28, 0.16]);
        }
        if (winter) {
            // Soft drifts along the ground.
            for (let c = 0; c * CELL < w; c += 3) {
                if (hash(c, 31) > 0.55)
                    rect(cr, c * CELL, gy - CELL, CELL * (2 + Math.floor(hash(c, 32) * 4)), CELL, SNOW_TOP);
            }
        }
        this._paintGrass(cr, w, false);
        if (winter) {
            for (const [i, f] of this._flowers().entries())
                this._paintPine(cr, f, i);
            return;
        }
        for (const [i, f] of this._flowers().entries()) {
            const lean = f === this._leanFlower ? 2 : hash(i + this._sway, 15) > 0.7 ? 1 : 0;
            const stemTop = gy - f.stem * CELL;
            rect(cr, f.x, stemTop, CELL, f.stem * CELL, GRASS[0]);
            rect(cr, f.x + CELL, stemTop + CELL, CELL, CELL, GRASS[1]);
            const hx = f.x + lean, hy = stemTop - CELL * 2;
            rect(cr, hx - CELL, hy + CELL, CELL * 3, CELL, f.color);
            rect(cr, hx, hy, CELL, CELL * 3, f.color);
            rect(cr, hx, hy + CELL, CELL, CELL, f.center);
        }
    }

    // A little snowy pine where a flower would grow (the robots still visit it).
    _paintPine(cr, f, i) {
        const gy = this._groundY;
        const x = f.x;
        const h = 2 + f.stem;               // 4..6 tiers of 1 cell
        rect(cr, x, gy - CELL, CELL, CELL, TRUNK);
        for (let k = 0; k < h; k++) {
            const half = Math.max(0, Math.floor((h - k) / 2));  // wider at the bottom
            const y = gy - CELL * (k + 2);
            rect(cr, x - half * CELL, y, (half * 2 + 1) * CELL, CELL, k % 2 ? PINE_LIGHT : PINE);
            // Snow on the tips of each tier.
            if (half > 0 && k % 2 === 0) {
                rect(cr, x - half * CELL, y, CELL, 1, SNOW_TOP);
                rect(cr, x + half * CELL, y, CELL, 1, SNOW_TOP);
            }
        }
        rect(cr, x, gy - CELL * (h + 2), CELL, CELL, SNOW_TOP);           // snowy top
        if (hash(i, 34) > 0.5)                                            // an ornament or two
            rect(cr, x - CELL, gy - CELL * 3, 1, 1, BULBS[Math.floor(hash(i, 35) * BULBS.length)]);
        if (hash(i, 36) > 0.5)
            rect(cr, x + CELL, gy - CELL * 4, 1, 1, BULBS[Math.floor(hash(i, 37) * BULBS.length)]);
    }

    // Christmas lights strung along the top of the room's rock frame, sagging
    // a little between pegs. Layer origin is the mountain's left edge.
    _paintLights(cr, W, h) {
        if (!this._holiday || !this._L)
            return;
        const y0 = ROOM_TOP - 2;
        const x0 = ROOM_X - 2, x1 = ROOM_X + ROOM_W + 2;
        const span = 18;
        for (let x = x0; x <= x1; x++) {
            const k = ((x - x0) % span) / span;
            const sag = Math.round(Math.sin(k * Math.PI) * 2);
            rect(cr, x, y0 + sag, 1, 1, [0.12, 0.14, 0.12]);
        }
        let n = 0;
        for (let x = x0 + 3; x < x1 - 1; x += 6, n++) {
            const k = ((x - x0) % span) / span;
            const sag = Math.round(Math.sin(k * Math.PI) * 2);
            const color = BULBS[n % BULBS.length];
            // Twinkle: each bulb dims now and then, out of step with its neighbours.
            const on = hash(n, this._twinkle % 97) > 0.25;
            if (on) {
                cr.setSourceRGBA(...color, 0.30);
                cr.rectangle(x - 1, y0 + sag, 4, 4);
                cr.fill();
            }
            rect(cr, x, y0 + sag + 1, 2, 2, color, on ? 1 : 0.4);
        }
        this._paintTree(cr);
    }

    // A Christmas tree in the room's left corner, below the picture, with
    // bulbs that twinkle like the string on the rock frame. Drawn for a floor
    // at y = 21 like the furniture; behind the robots, who walk past it.
    _paintTree(cr) {
        const dim = this._lit ? 1 : 0.6;
        const shade = c => c.map(v => v * dim);
        cr.save();
        cr.translate(ROOM_X, this._groundY - 21);
        const x = 5;                                          // the trunk's column
        rect(cr, x - 1, 19, 3, 2, shade([0.62, 0.20, 0.17])); // pot
        rect(cr, x, 18, 1, 1, shade(TRUNK));
        // Three tiers, each wider than the one above.
        for (let tier = 0; tier < 3; tier++) {
            for (let row = 0; row < 3; row++) {
                const half = tier + row;
                const y = 9 + tier * 3 + row;
                rect(cr, x - half, y, half * 2 + 1, 1, shade(row % 2 ? PINE_LIGHT : PINE));
            }
        }
        rect(cr, x, 8, 1, 1, [1.0, 0.85, 0.30]);              // star
        // Bulbs: [x offset, y], each dimming now and then, out of step.
        const spots = [[-1, 11], [1, 12], [-2, 14], [2, 13], [0, 15], [-3, 17], [1, 17], [3, 16], [-1, 18]];
        for (const [n, [dx, y]] of spots.entries()) {
            const color = BULBS[(n + 2) % BULBS.length];
            const on = hash(n + 40, this._twinkle % 97) > 0.25;
            if (on) {
                cr.setSourceRGBA(...color, 0.30);
                cr.rectangle(x + dx - 1, y - 1, 3, 3);
                cr.fill();
            }
            rect(cr, x + dx, y, 1, 1, color, on ? 1 : 0.4);
        }
        cr.restore();
    }

    // Is (x, y) behind the tree (furniture coordinates)? For the train's far side.
    _treeCovers(x, y) {
        if (y >= 9 && y <= 17) {
            const tier = Math.floor((y - 9) / 3);
            return Math.abs(x - 5) <= tier + (y - 9) % 3;
        }
        return (y === 18 && x === 5) || ((y === 19 || y === 20) && x >= 4 && x <= 6);
    }

    // A toy train going round the tree on an oval track, with a little steam
    // trail from its chimney; on the far side it passes behind the tree.
    // Repainted on the snow frames (3 a second), a pixel a step.
    _paintTrain(cr) {
        if (!this._holiday || !this._L)
            return;
        const dim = this._lit ? 1 : 0.75;
        cr.translate(2, -8);                   // to furniture coordinates (floor at y = 21)
        // The loop swings out to the right of the tree (the wall is on its left).
        const cx = 9, cy = 18.5, rx = 8, ry = 2;
        const at = a => [Math.round(cx + rx * Math.cos(a)), Math.round(cy + ry * Math.sin(a))];
        const dot = (x, y, c, back, a = 1) => {
            if (!(back && this._treeCovers(x, y)))
                rect(cr, x, y, 1, 1, c.map(v => v * dim), a);
        };
        // The track.
        for (let k = 0; k < 48; k++) {
            const a = k / 48 * 2 * Math.PI;
            const [x, y] = at(a);
            dot(x, y + 1, [0.32, 0.28, 0.25], Math.sin(a) < 0);
        }
        const speed = 2 * Math.PI / TRAIN_LAP;
        const now = this._t * speed;
        // Engine first, then two cars behind it along the track.
        const cars = [[0.16, 0.16, 0.19], [0.85, 0.20, 0.17], [0.22, 0.62, 0.33]];  // engine, red car, green car
        for (const [i, color] of cars.entries()) {
            const a = now - i * 0.55;
            const [x, y] = at(a);
            const back = Math.sin(a) < 0;
            const dir = back ? 1 : -1;         // the far side runs right, the near side left
            for (let dx = -1; dx <= 1; dx++) {
                if (i > 0 && dx === -dir)
                    continue;                  // cars are two pixels long, the engine three
                dot(x + dx, y - 1, color, back);
                dot(x + dx, y, color, back);
            }
            dot(x - dir, y + 1, [0.10, 0.10, 0.12], back);  // wheels
            dot(x + (i > 0 ? 0 : dir), y + 1, [0.10, 0.10, 0.12], back);
            if (i === 0) {
                dot(x - dir, y - 1, [0.85, 0.20, 0.17], back);      // red cab
                dot(x - dir, y - 2, [0.85, 0.20, 0.17], back);
                dot(x + dir, y - 2, color, back);                    // chimney
                dot(x + dir, y, [1.0, 0.85, 0.30], back);           // brass front
            }
        }
        // Steam: puffs left where the chimney was a moment ago, rising and fading.
        for (let k = 1; k <= 4; k++) {
            const a = now - k * 0.25;
            const [x, y] = at(a);
            const back = Math.sin(a) < 0;
            const dir = back ? 1 : -1;
            dot(x + dir, y - 2 - k, [1, 1, 1], back, 0.9 - k * 0.18);
        }
    }

    _stepSnow(t, dt) {
        const w = this._w ?? 0, gy = this._groundY;
        if (!w || !gy)
            return;
        if (!this._flakes.length) {
            const n = Math.round(w / 34);
            for (let i = 0; i < n; i++) {
                const f = this._newFlake(Math.random() * w, Math.random() * gy);
                f.actor = new St.Widget({
                    width: f.size, height: f.size,
                    style: `background-color: rgba(255, 255, 255, ${f.a});`,
                });
                this._snow.add_child(f.actor);
                this._flakes.push(f);
            }
        }
        for (const f of this._flakes) {
            f.y += f.v * dt;
            f.x += (Math.sin(t * f.sway + f.phase) * 4 - 2) * dt;
            if (f.y > gy - 1 || f.x < -2) {
                const n = this._newFlake(Math.random() * (w + 20), -2);
                f.x = n.x;
                f.y = n.y;
            }
            // Whole pixels only: no redraw unless a flake really moved.
            setIf(f.actor, 'translation_x', Math.round(f.x));
            setIf(f.actor, 'translation_y', Math.round(f.y));
        }
    }

    _newFlake(x, y) {
        const big = Math.random() > 0.75;
        return {x, y, v: big ? 7 + Math.random() * 3 : 4 + Math.random() * 3, sway: 0.6 + Math.random(),
            phase: Math.random() * 6.3, size: big ? 2 : 1, a: big ? 0.95 : 0.7};
    }

    _paintGrass(cr, w, front) {
        const gy = this._groundY;
        const L = this._L;
        for (let c = 0; c * CELL < w; c++) {
            const x = c * CELL;
            if (x >= L.mx + 4 && x < L.mx + MOUNTAIN_W - 4)
                continue; // no grass inside the mountain
            if ((hash(c, 11) < 0.35) !== front)
                continue;
            const cells = front ? 1 : 1 + Math.floor(hash(c, 12) * 2.5);
            const color = GRASS[Math.floor(hash(c, 13) * GRASS.length)];
            if (this._holiday) {
                // Mostly under snow: a few frosted blades poke out.
                if (front || hash(c, 33) > 0.35)
                    continue;
                rect(cr, x, gy - cells * CELL, CELL, cells * CELL, color);
                rect(cr, x, gy - cells * CELL, CELL, 1, SNOW_TOP);
                continue;
            }
            for (let k = 0; k < cells; k++) {
                const sway = !front && k === cells - 1 && hash(c + this._sway, 14) > 0.8 ? 1 : 0;
                rect(cr, x + sway, gy - (k + 1) * CELL, CELL, CELL, color);
            }
        }
    }

    _paintFront(cr, w) {
        if (!this._L)
            return;
        this._paintGrass(cr, w, true);
    }

    // The mountain: pixel rock with snowy peaks, and a room carved into it.
    // Layer origin is the mountain's left edge.
    _paintMountain(cr, W, h) {
        const gy = this._groundY;
        const lit = this._lit;
        const rock = [0.36, 0.34, 0.38], rockDark = [0.27, 0.25, 0.29], rockLight = [0.46, 0.44, 0.48];
        const snow = [0.92, 0.94, 0.98];
        const slope = 34;
        for (let x = 0; x < W; x += CELL) {
            let top;
            if (x < slope)
                top = gy - (gy - 3) * (x / slope);
            else if (x > W - slope)
                top = gy - (gy - 3) * ((W - x) / slope);
            else
                top = 2 + 2 * Math.sin(x / 9) + 1.5 * Math.sin(x / 4.3 + 1);
            top = Math.max(0, Math.round(top / CELL) * CELL);
            rect(cr, x, top, CELL, h - top, rock);
            if (hash(x, 71) > 0.7)
                rect(cr, x, top + 4 + Math.floor(hash(x, 72) * 12), CELL, CELL, rockDark);
            if (hash(x, 73) > 0.8)
                rect(cr, x, top + 2 + Math.floor(hash(x, 74) * 10), CELL, 1, rockLight);
            if (top <= 3)
                rect(cr, x, top, CELL, CELL, snow);          // snowy peaks
            if (this._holiday) {
                // Winter: snow all along the rock's edge, deeper on top.
                rect(cr, x, top, CELL, CELL * (top <= 4 ? 2 : 1) + (hash(x, 75) > 0.6 ? 1 : 0), snow);
            }
            if (x > W - slope)
                rect(cr, x, top, CELL, h - top, rockDark, 0.35); // shaded side
        }
        // Grass (or snow) at the mountain's feet.
        for (let x = 0; x < W; x += CELL) {
            if (x < 10 || x > W - 10)
                rect(cr, x, gy - CELL, CELL, CELL, this._holiday ? SNOW_TOP : GRASS[1]);
        }

        // The room: a cutaway into the rock, with a rough rock frame.
        const rx = ROOM_X, rw = ROOM_W, ry = ROOM_TOP;
        const wall = lit ? [0.45, 0.32, 0.22] : [0.25, 0.19, 0.15];
        const wallDark = lit ? [0.38, 0.27, 0.18] : [0.20, 0.15, 0.12];
        const floor = lit ? [0.52, 0.36, 0.22] : [0.30, 0.22, 0.16];
        rect(cr, rx - 2, ry - 2, rw + 4, gy - ry + 2, rockDark);
        rect(cr, rx, ry, rw, gy - ry, wall);
        for (let x = rx + 8; x < rx + rw; x += 11)
            rect(cr, x, ry + 2 + (x % 3), 1, 1, wallDark);
        rect(cr, rx - 2, gy, rw + 4, h - gy, floor);
        for (let x = rx; x < rx + rw; x += 7)
            rect(cr, x, gy + 2, 2, 1, wallDark);
        if (lit) {
            cr.setSourceRGBA(1, 0.85, 0.55, 0.10);
            cr.rectangle(rx, ry, rw, gy - ry);
            cr.fill();
        }
        this._paintFurniture(cr, false);
    }

    // The furniture in the room, drawn for a floor at y = 21 and shifted down
    // to the real floor. Layer origin is the mountain's left edge.
    _paintFurniture(cr, front) {
        const lit = this._lit;
        cr.save();
        cr.translate(ROOM_X, this._groundY - 21);
        if (front)
            this._paintFurnitureFront(cr, lit);
        else
            this._paintFurnitureBack(cr, lit);
        cr.restore();
    }

    // Behind the robots: picture, lamp, chair, monitor, shelf, pot, tap, fridge.
    _paintFurnitureBack(cr, lit) {
        const cx = 0;
        const deskX = 32;
        // Picture and lamp.
        rect(cr, cx + 8, 4, 9, 7, [0.55, 0.38, 0.22]);
        rect(cr, cx + 9, 5, 7, 5, [0.20, 0.32, 0.45]);
        rect(cr, cx + 12, 7, 1, 3, GRASS[1]);
        rect(cr, cx + 11, 6, 3, 1, PETALS[0]);
        rect(cr, cx + 12, 5, 1, 3, PETALS[0]);
        rect(cr, cx + 25, 1, 1, 2, [0.42, 0.30, 0.20]);
        rect(cr, cx + 23, 3, 5, 2, lit ? [1, 0.86, 0.55] : [0.35, 0.33, 0.29]);
        // Chair and monitor.
        const chair = lit ? [0.60, 0.40, 0.25] : [0.38, 0.27, 0.19];
        rect(cr, 44 - 13, 9, 2, 12, chair);
        rect(cr, 44 - 13, 17, 14, 2, chair);
        rect(cr, 44 - 2, 19, 2, 2, chair);
        const mx = deskX + 40;
        rect(cr, mx, 6, 16, 9, [0.12, 0.12, 0.14]);
        rect(cr, mx + 1, 7, 14, 7, lit ? [0.10, 0.22, 0.26] : [0.06, 0.07, 0.08]);
        rect(cr, mx + 7, 15, 2, 1, [0.12, 0.12, 0.14]);
        // Kitchen: shelf with jars, pot, tap, fridge.
        const kx = cx + 96;
        const metal = lit ? [0.62, 0.64, 0.66] : [0.40, 0.41, 0.42];
        const white = lit ? [0.90, 0.90, 0.87] : [0.55, 0.55, 0.53];
        rect(cr, kx + 2, 6, 26, 1, [0.50, 0.35, 0.22]);
        rect(cr, kx + 5, 3, 3, 3, [0.85, 0.55, 0.30]);
        rect(cr, kx + 11, 4, 3, 2, [0.55, 0.75, 0.45]);
        rect(cr, kx + 18, 3, 3, 3, [0.80, 0.80, 0.55]);
        rect(cr, kx + 4, 11, 9, 4, metal);
        rect(cr, kx + 3, 11, 11, 1, [0.45, 0.47, 0.49]);
        rect(cr, kx + 22, 9, 1, 3, metal);
        rect(cr, kx + 22, 9, 4, 1, metal);
        rect(cr, kx + 37, 4, 9, 17, white);
        rect(cr, kx + 37, 11, 9, 1, [0.6, 0.6, 0.58]);
        rect(cr, kx + 44, 6, 1, 3, [0.5, 0.5, 0.5]);
        rect(cr, kx + 44, 13, 1, 4, [0.5, 0.5, 0.5]);
    }

    // In front of the robots: the desk and counter, so he sits behind his
    // desk and she stands behind the counter.
    _paintFurnitureFront(cr, lit) {
        const deskX = 32;
        const kx = 96;
        const wood = lit ? [0.62, 0.42, 0.26] : [0.42, 0.30, 0.20];
        const woodDark = lit ? [0.47, 0.31, 0.19] : [0.32, 0.23, 0.15];
        rect(cr, deskX, 15, 60, 2, wood);
        rect(cr, deskX + 1, 17, 58, 4, woodDark);
        rect(cr, deskX + 3, 18, 20, 1, wood);
        rect(cr, deskX + 12, 19, 2, 1, [0.8, 0.7, 0.4]);
        rect(cr, deskX + 24, 12, 3, 3, [0.92, 0.92, 0.9]);
        rect(cr, deskX + 27, 13, 1, 1, [0.92, 0.92, 0.9]);
        const counter = lit ? [0.78, 0.74, 0.68] : [0.50, 0.48, 0.44];
        const cupboard = lit ? [0.55, 0.42, 0.55] : [0.36, 0.29, 0.36];
        rect(cr, kx, 15, 36, 2, counter);
        rect(cr, kx + 1, 17, 34, 4, cupboard);
        rect(cr, kx + 2, 15, 13, 1, [0.20, 0.20, 0.22]);
        rect(cr, kx + 19, 15, 10, 1, [0.35, 0.45, 0.55]);
        for (const x of [kx + 9, kx + 26])
            rect(cr, x, 18, 1, 2, [0.85, 0.75, 0.45]);
    }

    _paintMarks(cr) {
        const t = this._t;
        const mx = this._L?.mx ?? 0;
        for (const f of this._prints) {
            const a = 1 - (t - f.born) / PRINT_FADE;
            if (a <= 0)
                continue;
            rect(cr, f.x - mx - 1, this._groundY + (f.left ? 1 : 2), 2, 1, [0.18, 0.12, 0.07], 0.9 * a);
        }
    }

    // Monitor code and mug steam.
    _paintScreen(cr) {
        if (!this._lit)
            return;
        const k0 = Math.floor(this._t * 4);
        for (let row = 0; row < 3; row++) {
            const k = k0 + row;
            const len = 3 + Math.floor(hash(k, 31) * 9);
            const ind = Math.floor(hash(k, 32) * 3) * 2;
            const col = [[0.85, 0.47, 0.34], [0.55, 0.85, 0.65], [0.7, 0.8, 1.0]][k % 3];
            rect(cr, 20 + ind, 3 + row * 2, Math.min(len, 12 - ind), 1, col);
        }
        const s = Math.floor(this._t * 3) % 3;
        rect(cr, 3 + (s === 1 ? 1 : 0), 5 - s, 1, 1, [1, 1, 1], 0.5);
    }

    _paintKitchenFx(cr) {
        const a = this._mate.act;
        if (this._mate.phase !== 'kitchen' || !a)
            return;
        const k = Math.floor(this._t * 6);
        if (a.kind === 'cook') {
            for (let i = 0; i < 3; i++) {
                const y = 7 - ((k + i * 2) % 6);
                rect(cr, 6 + i * 2 + ((k + i) % 2), y, 1, 1, [1, 1, 1], 0.55);
            }
            rect(cr, 5 + (k % 2), 13, 1, 1, [1, 0.55, 0.2]);
            rect(cr, 9 - (k % 2), 13, 1, 1, [1, 0.75, 0.3]);
        } else if (a.kind === 'pour') {
            rect(cr, 25, 9 + (k % 3), 1, 1, [0.55, 0.75, 1.0]);
        }
    }

    _paintDeskItems(cr) {
        if (!this._lit)
            return;
        if (this._desk.water) {
            rect(cr, 1, 2, 3, 4, [0.70, 0.85, 1.0], 0.85);
            rect(cr, 1, 4, 3, 2, [0.40, 0.65, 0.95]);
        }
        if (this._desk.food) {
            rect(cr, 5, 5, 7, 1, [0.95, 0.95, 0.93]);
            rect(cr, 6, 4, 2, 1, [0.90, 0.45, 0.30]);
            rect(cr, 8, 3, 2, 2, [0.95, 0.80, 0.35]);
            rect(cr, 10, 4, 1, 1, [0.45, 0.75, 0.35]);
        }
    }

    _paintCarry(cr) {
        if (this._carry === 'food') {
            rect(cr, 0, 4, 7, 1, [0.95, 0.95, 0.93]);
            rect(cr, 1, 3, 2, 1, [0.90, 0.45, 0.30]);
            rect(cr, 3, 2, 2, 2, [0.95, 0.80, 0.35]);
            rect(cr, 5, 3, 1, 1, [0.45, 0.75, 0.35]);
        } else if (this._carry === 'water') {
            rect(cr, 2, 1, 3, 4, [0.70, 0.85, 1.0], 0.85);
            rect(cr, 2, 3, 3, 2, [0.40, 0.65, 0.95]);
        }
    }

    _paintMound(cr) {
        rect(cr, 2, 2, 8, 2, DIRT_LIGHT);
        rect(cr, 0, 4, 12, 2, DIRT);
        rect(cr, 4, 0, 4, 2, DIRT_LIGHT);
        rect(cr, 3, 1, 1, 1, GRASS[2]);
        rect(cr, 8, 1, 1, 1, GRASS[1]);
        rect(cr, 5, 3, 1, 1, DIRT_DARK);
    }

    _paintSpray(cr, c) {
        const q = Math.min(1, (this._t - c.sprayFrom) / 0.6);
        for (let i = 0; i < 9; i++) {
            const vx = (hash(i, 41) - 0.5) * 26;
            const vy = 10 + hash(i, 42) * 12;
            const x = 13 + vx * q;
            const y = 15 - vy * q + 22 * q * q;
            const col = i % 3 === 0 ? GRASS[1] : i % 3 === 1 ? DIRT_LIGHT : DIRT;
            rect(cr, x, y, i % 2 ? 2 : 1, i % 2 ? 2 : 1, col, 1 - q * 0.6);
        }
    }

    _paintBang(cr) {
        rect(cr, 0, 0, 5, 9, [0.96, 0.71, 0.27]);
        rect(cr, 2, 1, 1, 4, [0.15, 0.1, 0.05]);
        rect(cr, 2, 6, 1, 1, [0.15, 0.1, 0.05]);
    }

    _onDestroy() {
        if (this._wakeId)
            GLib.source_remove(this._wakeId);
        this._wakeId = 0;
        if (this._idleId)
            GLib.source_remove(this._idleId);
        this._idleId = 0;
        this._anim.disconnectObject(this);
    }
});
