// SPDX-License-Identifier: GPL-3.0-or-later
// The Claude Island robot: an orange (or lavender) rounded-square face with
// two dot eyes and two small arms, drawn with Cairo so it stays crisp at any
// scale. Used by the top bar scene and the panel banner.
//
// Modes: idle, working (bobs), waiting (amber glow), done (happy eyes),
// singing (sways, sings, music notes). The mailman wears a cap and a mail
// bag and holds a letter.

import Cairo from 'cairo';

const BODY = [0.851, 0.467, 0.341];   // Claude orange, #D97757
const EYE = [0.11, 0.11, 0.12];
const GLOW_WORKING = [1.0, 0.64, 0.45];
const GLOW_WAITING = [0.96, 0.71, 0.27];
const CAP = [0.13, 0.20, 0.40];
const CAP_BADGE = [0.92, 0.80, 0.40];
const BAG = [0.52, 0.34, 0.19];
const BAG_DARK = [0.40, 0.25, 0.13];
const ENVELOPE_LINE = [0.55, 0.60, 0.70];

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

const HAT_RED = [0.83, 0.16, 0.18];
const HAT_SHADE = [0.62, 0.09, 0.12];
const FUR = [0.97, 0.97, 0.95];

// A Santa hat on the top of the head: red cap flopping to the right, white
// fur band and pom-pom. Kept inside the 26-unit box (sprites clip at 0).
function santaHat(cr) {
    cr.save();
    // The cap.
    cr.setSourceRGB(...HAT_RED);
    cr.moveTo(6.0, 6.0);
    cr.curveTo(6.6, 2.2, 10.5, 0.6, 14.6, 0.9);
    cr.curveTo(18.2, 1.1, 20.6, 1.9, 21.6, 3.6);
    cr.curveTo(20.0, 3.2, 18.6, 3.6, 18.9, 6.0);
    cr.closePath();
    cr.fill();
    // A little shading along the fold.
    cr.setSourceRGB(...HAT_SHADE);
    cr.moveTo(15.0, 1.4);
    cr.curveTo(18.0, 1.6, 20.2, 2.4, 21.2, 3.5);
    cr.curveTo(19.6, 3.0, 18.0, 3.2, 17.6, 4.6);
    cr.curveTo(17.0, 3.0, 16.2, 2.0, 15.0, 1.4);
    cr.fill();
    // Fur band and pom-pom.
    cr.setSourceRGB(...FUR);
    roundedRect(cr, 4.9, 4.8, 16.2, 2.9, 1.4);
    cr.fill();
    cr.arc(22.2, 4.2, 1.7, 0, 2 * Math.PI);
    cr.fill();
    cr.restore();
}

export {BODY as ROBOT_ORANGE};

/**
 * Paint the robot into a 26x26 unit box at the current origin.
 * @param {object} st
 * @param {number} st.t - seconds, drives every animation
 * @param {string} st.mode - idle | working | waiting | done | singing
 * @param {number} [st.eyeOpen] - 1 open .. 0 closed (blink)
 * @param {number} [st.wave] - wave progress 0..1, or -1
 * @param {number} [st.look] - eye shift in units (+ right, - left)
 * @param {?number} [st.armSwing] - running arm swing angle, or null
 * @param {boolean} [st.glow] - draw the working/waiting glow
 * @param {number[]} [st.body] - body colour (defaults to Claude orange)
 * @param {boolean} [st.sing] - sing along (notes and mouth) whatever the mode
 * @param {boolean} [st.mailman] - postal cap and mail bag
 * @param {boolean} [st.letter] - a letter in the right hand
 * @param {boolean} [st.santa] - a Santa hat
 */
export function paintRobot(cr, {t, mode, eyeOpen = 1, wave = -1, look = 0, armSwing = null, glow = true,
    body = BODY, sing = false, mailman = false, letter = false, santa = false}) {
    const busy = mode === 'working' || mode === 'waiting';
    const singing = mode === 'singing';
    const voice = singing || sing; // notes and an open mouth
    const bob = busy ? Math.sin(t * 2 * Math.PI / 1.3) * 1.6 : 0;

    // Soft glow behind the robot while working or waiting.
    if (busy && glow) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI / 1.6);
        const [r, g, b] = mode === 'waiting' ? GLOW_WAITING : GLOW_WORKING;
        const grad = new Cairo.RadialGradient(13, 13 + bob, 2, 13, 13 + bob, 13);
        grad.addColorStopRGBA(0, r, g, b, 0.30 + 0.25 * pulse);
        grad.addColorStopRGBA(1, r, g, b, 0);
        cr.setSource(grad);
        cr.paint();
    }

    // Music notes float up beside a singing robot.
    if (voice) {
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
    cr.setSourceRGB(...body);
    let leftDy = 0, rightDy = 0, rightAngle = 0;
    if (busy) {
        const wiggle = Math.sin(t * 2 * Math.PI / 0.65) * 0.8;
        leftDy = -wiggle;
        rightDy = wiggle;
    } else if (singing) {
        rightAngle = -0.5 - 0.25 * Math.sin(t * 2 * Math.PI / 0.9);
    }
    if (wave >= 0) {
        // Raise the right arm, wave it three times, lower it.
        const p = wave;
        const lift = p < 0.2 ? smooth(p / 0.2) : p > 0.8 ? smooth((1 - p) / 0.2) : 1;
        rightAngle = lift * (-2.75 + 0.42 * Math.sin(p * 2 * Math.PI * 3));
    }
    let leftAngle = 0;
    if (armSwing !== null) {
        // Running: arms swing in opposite directions.
        leftAngle = armSwing;
        rightAngle = -armSwing;
    }
    arm(cr, 3.8, 13.6, leftAngle, leftDy);
    arm(cr, 22.2, 13.6, rightAngle, rightDy);
    cr.fill();
    if (letter) {
        // A white envelope at the tip of the right arm.
        cr.save();
        cr.translate(22.2, 13.6 + rightDy);
        cr.rotate(rightAngle);
        cr.translate(0, 4.4);
        cr.rotate(-rightAngle);
        cr.setSourceRGB(1, 1, 1);
        cr.rectangle(-2.2, -1.6, 5.4, 3.8);
        cr.fill();
        cr.setSourceRGB(...ENVELOPE_LINE);
        cr.setLineWidth(0.5);
        cr.moveTo(-2.2, -1.6);
        cr.lineTo(0.5, 0.6);
        cr.lineTo(3.2, -1.6);
        cr.stroke();
        cr.restore();
    }

    // Face.
    cr.setSourceRGB(...body);
    roundedRect(cr, 5.5, 5, 15, 15, 4.2);
    cr.fill();

    // Mail bag at his hip, with its flap.
    if (mailman) {
        cr.setSourceRGB(...BAG);
        roundedRect(cr, 2.4, 15.4, 6.6, 5.4, 1.2);
        cr.fill();
        cr.setSourceRGB(...BAG_DARK);
        cr.rectangle(2.4, 15.4, 6.6, 1.7);
        cr.fill();
    }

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
        const ry = 1.7 * Math.max(0.12, eyeOpen);
        for (const x of [10, 16]) {
            cr.save();
            cr.translate(x + look, 12);
            cr.scale(1, ry / 1.7);
            cr.arc(0, 0, 1.7, 0, 2 * Math.PI);
            cr.restore();
            cr.fill();
        }
    }

    // Postal cap: crown over the top of the head, brim to the front, badge.
    if (mailman) {
        const front = look >= 0 ? 1 : -1;
        cr.setSourceRGB(...CAP);
        roundedRect(cr, 5.1, 2.6, 15.8, 4.6, 1.8);
        cr.fill();
        cr.rectangle(front > 0 ? 14 : 3.2, 6.2, 8.8, 1.5);
        cr.fill();
        cr.setSourceRGB(...CAP_BADGE);
        cr.rectangle(12 + front * 1.6, 3.6, 2, 1.8);
        cr.fill();
        cr.setSourceRGB(...EYE);
    }

    if (santa)
        santaHat(cr);

    // Singing mouth: an "o" that opens and closes with the beat.
    if (voice) {
        const open = 0.25 + 0.75 * Math.abs(Math.sin(t * 2 * Math.PI / 0.45 + 0.8 * Math.sin(t * 1.3)));
        cr.save();
        cr.translate(13, 16.3);
        cr.scale(1.5, 0.35 + 1.25 * open);
        cr.arc(0, 0, 1, 0, 2 * Math.PI);
        cr.restore();
        cr.fill();
    }

}
