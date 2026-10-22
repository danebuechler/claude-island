// SPDX-License-Identifier: GPL-3.0-or-later
// The Phone tab: pairs the Claude Island Android app with this computer.
//
// The phone talks to bridge/bridge.py, a user service
// (claude-island-bridge.service) that keeps running while the screen is
// locked and opens a Cloudflare quick tunnel only while a phone is paired
// or a pairing code is showing. The bridge and this tab talk through files
// in $XDG_RUNTIME_DIR/claude-island/bridge: status.json and pair.png from
// the bridge, commands dropped into cmd/.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

const SERVICE = 'claude-island-bridge.service';
const STATE_DIR = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'claude-island', 'bridge']);
const STATUS = GLib.build_filenamev([STATE_DIR, 'status.json']);
const CMD_DIR = GLib.build_filenamev([STATE_DIR, 'cmd']);

function ago(unixS) {
    const s = Math.max(0, Math.floor(Date.now() / 1000) - unixS);
    if (s < 90)
        return 'just now';
    if (s < 3600)
        return `${Math.floor(s / 60)} min ago`;
    if (s < 86400)
        return `${Math.floor(s / 3600)} h ago`;
    return `${Math.floor(s / 86400)} d ago`;
}

function systemctl(...args) {
    return new Promise(resolve => {
        try {
            const p = Gio.Subprocess.new(['systemctl', '--user', ...args],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            p.communicate_utf8_async(null, null, (proc, res) => {
                try {
                    const [, out] = proc.communicate_utf8_finish(res);
                    resolve({ok: proc.get_successful(), out: (out ?? '').trim()});
                } catch (e) {
                    resolve({ok: false, out: ''});
                }
            });
        } catch (e) {
            resolve({ok: false, out: ''});
        }
    });
}

export const PhoneView = GObject.registerClass({
    Signals: {'resized': {}},
}, class PhoneView extends St.BoxLayout {
    _init() {
        super._init({
            style_class: 'claude-island-phone',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
        });
        this._status = null;
        this._active = false;
        this._enabled = false;

        // On/off.
        const top = new St.BoxLayout({style_class: 'claude-island-phone-top'});
        const words = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        words.add_child(new St.Label({text: 'Phone access', style_class: 'claude-island-phone-title'}));
        this._state = new St.Label({style_class: 'claude-island-phone-sub'});
        this._state.clutter_text.line_wrap = true;
        words.add_child(this._state);
        top.add_child(words);
        this._toggle = new St.Button({
            style_class: 'claude-island-tray-button',
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._toggle.connect('clicked', () => this._setEnabled(!this._enabled));
        top.add_child(this._toggle);
        this.add_child(top);

        // Pairing code.
        this._pairBox = new St.BoxLayout({
            style_class: 'claude-island-phone-pair',
            orientation: Clutter.Orientation.VERTICAL,
            visible: false,
        });
        this._qr = new St.Icon({icon_size: 200, style_class: 'claude-island-phone-qr', x_align: Clutter.ActorAlign.CENTER});
        this._pairBox.add_child(this._qr);
        this._pairHint = new St.Label({
            text: 'Scan with your phone\'s camera. The code works once, for 10 minutes.',
            style_class: 'claude-island-phone-sub',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._pairHint.clutter_text.line_wrap = true;
        this._pairBox.add_child(this._pairHint);
        const pairButtons = new St.BoxLayout({style_class: 'claude-island-tray-foot', x_align: Clutter.ActorAlign.CENTER});
        this._copyLink = new St.Button({label: 'Copy link', style_class: 'claude-island-tray-button', can_focus: true});
        this._copyLink.connect('clicked', () => {
            const link = this._status?.pairing?.link;
            if (link) {
                St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, link);
                this._copyLink.label = 'Copied';
            }
        });
        const cancel = new St.Button({label: 'Cancel', style_class: 'claude-island-tray-button', can_focus: true});
        cancel.connect('clicked', () => this._command('cancel-pair'));
        pairButtons.add_child(this._copyLink);
        pairButtons.add_child(cancel);
        this._pairBox.add_child(pairButtons);
        this.add_child(this._pairBox);

        // Paired phones.
        this._list = new St.BoxLayout({style_class: 'claude-island-phone-list', orientation: Clutter.Orientation.VERTICAL});
        this.add_child(this._list);

        const foot = new St.BoxLayout({style_class: 'claude-island-tray-foot', x_align: Clutter.ActorAlign.END});
        this._pairButton = new St.Button({label: 'Pair a phone', style_class: 'claude-island-tray-button primary', can_focus: true});
        this._pairButton.connect('clicked', () => {
            this._copyLink.label = 'Copy link';
            this._command('pair');
        });
        foot.add_child(this._pairButton);
        this.add_child(foot);

        GLib.mkdir_with_parents(STATE_DIR, 0o700);
        this._monitor = Gio.File.new_for_path(STATE_DIR).monitor_directory(Gio.FileMonitorFlags.NONE, null);
        this._monitor.connect('changed', (_m, file) => {
            const name = file.get_basename();
            if (name === 'status.json' || name === 'pair.png')
                this._read();
        });
        this.connect('destroy', () => {
            this._monitor?.cancel();
            this._monitor = null;
        });
        this._read();
        this._checkService();
    }

    /** Number of paired phones, for the tab. */
    get count() {
        return this._status?.devices?.length ?? 0;
    }

    refresh() {
        this._read();
        this._checkService();
    }

    async _checkService() {
        const {out} = await systemctl('is-active', SERVICE);
        this._enabled = out === 'active' || out === 'activating';
        this._sync();
    }

    async _setEnabled(on) {
        this._toggle.reactive = false;
        await systemctl(on ? 'enable' : 'disable', '--now', SERVICE);
        this._toggle.reactive = true;
        await this._checkService();
        if (!on) {
            this._status = null;
            this._sync();
        }
    }

    _command(name) {
        try {
            GLib.mkdir_with_parents(CMD_DIR, 0o700);
            GLib.file_set_contents(GLib.build_filenamev([CMD_DIR, `${name}-${Date.now()}`]), '');
        } catch (e) {
            logError(e, 'Claude Island: could not reach the phone bridge');
        }
    }

    _read() {
        try {
            const [, bytes] = GLib.file_get_contents(STATUS);
            this._status = JSON.parse(new TextDecoder().decode(bytes));
        } catch (e) {
            this._status = null;
        }
        this._sync();
    }

    _sync() {
        const s = this._status;
        const running = this._enabled && s;
        this._toggle.label = this._enabled ? 'Turn off' : 'Turn on';
        if (!this._enabled)
            this._state.text = 'Off. The phone app can\'t reach this computer.';
        else if (!s)
            this._state.text = 'Starting…';
        else if (s.error)
            this._state.text = s.error;
        else if (s.url)
            this._state.text = 'On, through a private Cloudflare tunnel.';
        else
            this._state.text = s.devices?.length ? 'Connecting the tunnel…' : 'On. Pair a phone to open the tunnel.';

        const pairing = running && s.pairing;
        this._pairBox.visible = !!pairing;
        if (pairing) {
            if (GLib.file_test(pairing.png, GLib.FileTest.EXISTS)) {
                // A fresh icon each time: the file name stays the same.
                this._qr.gicon = new Gio.BytesIcon({bytes: new GLib.Bytes(GLib.file_get_contents(pairing.png)[1])});
                this._pairHint.text = 'Scan with your phone\'s camera. The code works once, for 10 minutes.';
            } else {
                this._qr.gicon = null;
                this._qr.icon_name = 'content-loading-symbolic';
                this._pairHint.text = 'Opening the tunnel… (a few seconds)';
            }
        }
        this._pairButton.visible = !!running && !pairing;

        this._list.destroy_all_children();
        for (const d of running ? s.devices ?? [] : []) {
            const row = new St.BoxLayout({style_class: 'claude-island-phone-row'});
            row.add_child(new St.Icon({icon_name: 'phone-symbolic', icon_size: 16, style_class: 'claude-island-phone-icon'}));
            const w = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
            const name = new St.Label({text: d.name, style_class: 'claude-island-shelf-name'});
            name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            w.add_child(name);
            w.add_child(new St.Label({text: `Last seen ${ago(d.lastSeen)}`, style_class: 'claude-island-shelf-dir'}));
            row.add_child(w);
            const unpair = new St.Button({label: 'Unpair', style_class: 'claude-island-tray-button', can_focus: true,
                y_align: Clutter.ActorAlign.CENTER});
            unpair.connect('clicked', () => this._command(`unpair-${d.id}`));
            row.add_child(unpair);
            this._list.add_child(row);
        }
        this._list.visible = this._list.get_n_children() > 0;
        this.emit('resized');
    }
});
