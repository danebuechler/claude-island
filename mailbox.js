// SPDX-License-Identifier: GPL-3.0-or-later
// The mailbox: a card that drops down from the mailbox in the top bar and
// lists all unread mail (GNOME's notifications), Emma's Instagram messages
// first. Click a letter to open it in its app; × throws one away, "Clear
// all" throws away the lot (the same as GNOME's own Clear).

import GObject from 'gi://GObject';
import Clutter from 'gi://Clutter';
import Graphene from 'gi://Graphene';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {describe, age} from './mail.js';

const CARD_WIDTH = 360;
const MARGIN = 8;
const GAP_BELOW_BAR = 6;

export const MailboxCard = GObject.registerClass(
class MailboxCard extends St.Widget {
    _init(island, mail) {
        // Full-screen, invisible overlay: catches clicks outside the card.
        super._init({
            reactive: true,
            visible: false,
            layout_manager: new Clutter.FixedLayout(),
        });
        this.add_constraint(new Clutter.BindConstraint({
            source: global.stage,
            coordinate: Clutter.BindCoordinate.ALL,
        }));
        this._island = island;
        this._mail = mail;
        this._isOpen = false;
        this._grab = null;

        this._card = new St.BoxLayout({
            style_class: 'claude-island-mailbox',
            orientation: Clutter.Orientation.VERTICAL,
            width: CARD_WIDTH,
        });
        this.add_child(this._card);

        const header = new St.BoxLayout({style_class: 'claude-island-mail-header'});
        header.add_child(new St.Label({
            text: 'Mailbox',
            style_class: 'claude-island-title',
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        }));
        this._count = new St.Label({
            style_class: 'claude-island-mail-count',
            y_align: Clutter.ActorAlign.CENTER,
        });
        header.add_child(this._count);
        this._card.add_child(header);

        this._list = new St.BoxLayout({
            style_class: 'claude-island-mail-list',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._scroll = new St.ScrollView({
            style_class: 'claude-island-scroll claude-island-mail-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            child: this._list,
        });
        this._card.add_child(this._scroll);

        this._empty = new St.Label({
            text: 'No new mail. All caught up!',
            style_class: 'claude-island-mail-empty',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._card.add_child(this._empty);

        this._clear = new St.Button({
            label: 'Clear all',
            style_class: 'claude-island-mail-clear',
            can_focus: true,
            x_align: Clutter.ActorAlign.END,
        });
        this._clear.connect('clicked', () => {
            this._mail.clearAll();
            this.close();
        });
        this._card.add_child(this._clear);

        Main.layoutManager.uiGroup.add_child(this);
    }

    get isOpen() {
        return this._isOpen;
    }

    toggle() {
        if (this._isOpen)
            this.close();
        else
            this.open();
    }

    /** The unread list changed; redraw it if the card is showing. */
    refresh() {
        if (this._isOpen)
            this._fill();
    }

    _fill() {
        this._list.destroy_all_children();
        const unread = this._mail.unread;
        for (const n of unread)
            this._list.add_child(this._row(n));
        const any = unread.length > 0;
        this._count.text = any ? `${unread.length} unread` : '';
        this._count.visible = any;
        this._scroll.visible = any;
        this._clear.visible = any;
        this._empty.visible = !any;
        if (this._isOpen)
            this._place();
    }

    _row(n) {
        const d = describe(n);
        const row = new St.BoxLayout({style_class: `claude-island-mail-row${d.emma ? ' emma' : ''}`});

        const open = new St.Button({
            style_class: 'claude-island-mail-open',
            can_focus: true,
            x_expand: true,
            accessible_name: `${d.sender}: ${d.text}`,
        });
        const inner = new St.BoxLayout({x_expand: true});
        inner.add_child(new St.Icon({
            gicon: d.gicon,
            fallback_icon_name: 'mail-unread-symbolic',
            icon_size: 22,
            style_class: 'claude-island-mail-icon',
            y_align: Clutter.ActorAlign.START,
        }));
        const words = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        const top = new St.BoxLayout({style_class: 'claude-island-mail-top'});
        const sender = new St.Label({
            text: `${d.emma ? '♥ ' : ''}${d.sender}`,
            style_class: 'claude-island-mail-sender',
            x_expand: true,
        });
        sender.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        top.add_child(sender);
        const meta = [d.app !== d.sender ? d.app : '', age(d.time)].filter(Boolean).join(' · ');
        top.add_child(new St.Label({text: meta, style_class: 'claude-island-mail-meta'}));
        words.add_child(top);
        if (d.text) {
            const body = new St.Label({text: d.text, style_class: 'claude-island-mail-body'});
            body.clutter_text.line_wrap = true;
            body.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
            body.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            words.add_child(body);
        }
        inner.add_child(words);
        open.child = inner;
        open.connect('clicked', () => {
            this.close();
            this._mail.open(n);
        });
        row.add_child(open);

        const dismiss = new St.Button({
            style_class: 'claude-island-mail-dismiss',
            can_focus: true,
            accessible_name: 'Dismiss',
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
            y_align: Clutter.ActorAlign.START,
        });
        dismiss.connect('clicked', () => {
            if (this._mail.unread.includes(n))
                n.destroy();
        });
        row.add_child(dismiss);
        return row;
    }

    // Just below the top bar, lined up with the mailbox.
    _place() {
        const [ix] = this._island.get_transformed_position();
        const mailX = ix + (this._island.mailboxX ?? 0);
        const monitor = Main.layoutManager.primaryMonitor;
        const x = Math.max(monitor.x + MARGIN,
            Math.min(Math.round(mailX - 28), monitor.x + monitor.width - CARD_WIDTH - MARGIN));
        const {panelBox} = Main.layoutManager;
        this._card.set_position(x, Math.round(panelBox.y + panelBox.height + GAP_BELOW_BAR));
        this._card.set_pivot_point(Math.max(0, Math.min(1, (mailX - x) / CARD_WIDTH)), 0);
    }

    open() {
        if (this._isOpen)
            return;
        this._isOpen = true;
        this._fill();
        this._place();
        this.show();
        this._card.remove_all_transitions();
        this._card.opacity = 0;
        this._card.scale_x = this._card.scale_y = 0.85;
        this._card.ease({
            opacity: 255,
            scale_x: 1,
            scale_y: 1,
            duration: 200,
            mode: Clutter.AnimationMode.EASE_OUT_BACK,
        });
        this._grab = Main.pushModal(this, {actionMode: Shell.ActionMode.POPUP});
        this.grab_key_focus();
    }

    close() {
        if (!this._isOpen)
            return;
        this._isOpen = false;
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._card.remove_all_transitions();
        this._card.ease({
            opacity: 0,
            scale_x: 0.92,
            scale_y: 0.92,
            duration: 140,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onStopped: () => {
                if (this._isOpen)
                    return;
                this.hide();
                this._list.destroy_all_children();
            },
        });
    }

    vfunc_button_press_event(event) {
        this._closeIfOutside(event);
        return Clutter.EVENT_PROPAGATE;
    }

    vfunc_touch_event(event) {
        if (event.type() === Clutter.EventType.TOUCH_BEGIN)
            this._closeIfOutside(event);
        return Clutter.EVENT_PROPAGATE;
    }

    _closeIfOutside(event) {
        const [x, y] = event.get_coords();
        const box = this._card.get_transformed_extents();
        if (!box.contains_point(new Graphene.Point({x, y})))
            this.close();
    }

    vfunc_key_press_event(event) {
        if (event.get_key_symbol() === Clutter.KEY_Escape) {
            this.close();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    destroy() {
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        this._mail = null;
        super.destroy();
    }
});
