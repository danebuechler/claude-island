// SPDX-License-Identifier: GPL-3.0-or-later
// The mail: GNOME's own notifications, as listed in the message tray.
//
// Every notification still in GNOME's list (not yet opened or dismissed) is
// "unread mail" in the mailbox. When GNOME would pop up a banner for one, the
// mailman delivers it too, so Do Not Disturb and per-app "banners off"
// settings are respected. Instagram messages from Emma jump the queue.
//
// Nothing here leaves the computer: notification text is only shown in the
// top bar and the mailbox card, never stored or sent anywhere.

import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

const MAX_PENDING = 6;      // deliveries waiting for the mailman
const MAX_LETTER = 180;     // characters the mailman reads out

// Instagram arrives from the Chrome web app, the Waydroid (Android) app or a
// browser tab; any of these mentions Instagram somewhere.
const INSTAGRAM = /instagram|akpamiohjfcnimfljfndmaldlcfphjmp/i;
const EMMA = /\bemma\b|\bemma[._\d]/i;

// Music players announce every song; that isn't mail.
const MUSIC_APPS = /^(spotify|rhythmbox|elisa|lollypop|amberol|strawberry|clementine|audacious|quod ?libet|tauon)/i;

function sourceTitle(n) {
    return n.source?.title ?? '';
}

// A line that is just a web address, like the "www.instagram.com" browsers
// put above the message. (Not usernames such as "emma.rose".)
const SITE_LINE = /^(https?:\/\/)?(www\.)?[\w-]+(\.[\w-]+)*\.(com|org|net|io|app|me|co|dev|tv|gg|uk|de|fr|ca|au)\/?$/i;

// Plain text, one line: notification bodies may carry markup, and browsers
// add the site's address on a line of its own.
function plain(text, markup, dropSites = false) {
    let s = String(text ?? '');
    if (markup) {
        s = s.replace(/<[^>]*>/g, '')
            .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
            .replace(/&amp;/g, '&');
    }
    return s.split('\n')
        .map(l => l.trim())
        .filter(l => l && !(dropSites && SITE_LINE.test(l)))
        .join('  ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function isInstagram(n) {
    const appId = n.source?.app?.get_id?.() ?? n.source?._appId ?? '';
    return [sourceTitle(n), appId, n.title, n.body].some(s => INSTAGRAM.test(s ?? ''));
}

export function isFromEmma(n) {
    return isInstagram(n) && (EMMA.test(n.title ?? '') || EMMA.test(plain(n.body, n.useBodyMarkup, true)));
}

/** What the mailman reads and the mailbox lists, as plain text. */
export function describe(n) {
    const app = sourceTitle(n);
    const title = plain(n.title, false);
    let text = plain(n.body, n.useBodyMarkup, true);
    if (text.length > MAX_LETTER)
        text = `${text.slice(0, MAX_LETTER - 1).trimEnd()}…`;
    return {
        sender: title || app || 'Mail',
        text,
        app,
        emma: isFromEmma(n),
        time: n.datetime?.to_unix?.() ?? Math.floor(Date.now() / 1000),
        gicon: n.gicon ?? n.source?.icon ?? null,
    };
}

/** "now", "5m", "2h", "3d" */
export function age(unixSeconds) {
    const s = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
    if (s < 60)
        return 'now';
    if (s < 3600)
        return `${Math.floor(s / 60)}m`;
    if (s < 86400)
        return `${Math.floor(s / 3600)}h`;
    return `${Math.floor(s / 86400)}d`;
}

export class MailWatcher {
    /**
     * @param {object} cb
     * @param {Function} cb.onChange - the unread list changed
     * @param {Function} cb.onMail - something new is waiting for the mailman
     */
    constructor({onChange, onMail}) {
        this._onChange = onChange;
        this._onMail = onMail;
        this._sources = new Set();
        this._pending = [];
        this._changeId = 0;
        const tray = Main.messageTray;
        tray.connectObject(
            'source-added', (_t, source) => this._addSource(source),
            'source-removed', (_t, source) => this._removeSource(source), this);
        for (const source of tray.getSources())
            this._addSource(source);
    }

    _addSource(source) {
        if (this._sources.has(source))
            return;
        this._sources.add(source);
        source.connectObject(
            'notification-added', () => this._changed(),
            'notification-removed', (_s, n) => {
                this._pending = this._pending.filter(p => p !== n);
                this._changed();
            },
            'notification-request-banner', (_s, n) => this._onBanner(n),
            this);
        this._changed();
    }

    _removeSource(source) {
        if (!this._sources.delete(source))
            return;
        source.disconnectObject(this);
        this._pending = this._pending.filter(n => n.source !== source);
        this._changed();
    }

    _isMail(n) {
        return !n.isTransient && !n.resident && !MUSIC_APPS.test(sourceTitle(n)) &&
            n.source?.policy?.enable !== false;
    }

    // GNOME wants to show a banner: a new notification, or an updated one
    // (a chat app replacing its last message). Same rules as GNOME's banners.
    _onBanner(n) {
        if (!this._isMail(n) || n.urgency === MessageTray.Urgency.LOW)
            return;
        if (!n.source?.policy?.showBanners && n.urgency !== MessageTray.Urgency.CRITICAL)
            return;
        if (!this._pending.includes(n)) {
            this._pending.push(n);
            // Too much at once: the oldest ordinary mail waits in the mailbox.
            while (this._pending.length > MAX_PENDING) {
                const i = this._pending.findIndex(p => !isFromEmma(p));
                this._pending.splice(i < 0 ? 0 : i, 1);
            }
        }
        this._onMail?.();
    }

    /** The next letter for the mailman (Emma first), or null. */
    takeNext() {
        if (!this._pending.length)
            return null;
        const i = Math.max(0, this._pending.findIndex(n => isFromEmma(n)));
        const [n] = this._pending.splice(i, 1);
        return describe(n);
    }

    /** Every unread notification: Emma's first, then newest first. */
    get unread() {
        const all = [];
        for (const source of this._sources) {
            for (const n of source.notifications ?? []) {
                if (this._isMail(n))
                    all.push(n);
            }
        }
        const time = n => n.datetime?.to_unix?.() ?? 0;
        return all.sort((a, b) => (isFromEmma(b) - isFromEmma(a)) || (time(b) - time(a)));
    }

    /** Open a notification as GNOME would (it then leaves the list). */
    open(n) {
        if (this.unread.includes(n))
            n.activate();
    }

    /** Throw away all unread mail, like GNOME's own "Clear". */
    clearAll() {
        for (const n of this.unread) {
            if (!n.resident)
                n.destroy(MessageTray.NotificationDestroyedReason.DISMISSED);
        }
    }

    // Batch changes: clearing many notifications fires many signals.
    _changed() {
        if (this._changeId)
            return;
        this._changeId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._changeId = 0;
            this._onChange?.(this.unread);
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        if (this._changeId)
            GLib.source_remove(this._changeId);
        this._changeId = 0;
        Main.messageTray.disconnectObject(this);
        for (const source of this._sources)
            source.disconnectObject(this);
        this._sources.clear();
        this._pending = [];
        this._onChange = this._onMail = null;
    }
}
