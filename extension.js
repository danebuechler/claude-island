// SPDX-License-Identifier: GPL-3.0-or-later
// Claude Island: the top bar becomes a little world for Claude Code, with a
// Claude panel, music, and a mailman who delivers your notifications.

import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {ClaudeIsland} from './island.js';
import {setWinter} from './banner.js';
import {StatusWatcher} from './status.js';
import {IslandPanel} from './panel.js';
import {ClaudeRunner} from './ask.js';
import {ApprovalBroker} from './approvals.js';
import {MediaWatcher} from './media.js';
import {MailWatcher} from './mail.js';
import {MailboxCard} from './mailbox.js';
import {Shelf, DropZone} from './shelf.js';
import {ClipboardHistory} from './clipboard.js';

export default class ClaudeIslandExtension extends Extension {
    enable() {
        this._island = new ClaudeIsland();
        // The whole top bar becomes the meadow, behind all of its buttons.
        this._island.attach(Main.panel);
        this._island.playEntrance();

        this._status = new StatusWatcher((state, prev) => this._island.setStatus(state, prev));

        this._settings = this.getSettings();
        // The holiday look (snow, lights, Santa hats): on until turned off.
        const holiday = () => {
            const on = this._settings.get_boolean('holiday');
            setWinter(on);
            this._island.setHoliday(on);
        };
        holiday();
        this._settings.connectObject('changed::holiday', holiday, this);
        // Claude's permission requests (from any session) wait here for the dropdown.
        this._approvals = new ApprovalBroker();
        this._runner = new ClaudeRunner(GLib.build_filenamev([this.path, 'permission-hook.sh']), this._approvals);
        this._media = new MediaWatcher(track => {
            this._island.setTrack(track);
            this._panel?.setTrack(track);
        });
        this._island.setTrack(this._media.track);
        // Held files, and the drop zone that appears while you drag files.
        this._shelf = new Shelf(this._settings, () => this._panel?.refreshShelf());
        // The last 5 copies, until restart.
        this._clips = new ClipboardHistory(this._settings, () => this._panel?.refreshClips());
        this._panel = new IslandPanel(this._island, this._settings, this._runner, this._media,
            this._approvals, this._shelf, this._clips);
        this._dropZone = new DropZone(GLib.build_filenamev([this.path, 'drop-helper.js']), (paths, target) => {
            this._shelf.add(paths);
            if (target === 'ask') {
                this._mailbox?.close();
                this._panel.attach(paths);
                this._panel.openToAsk();
            }
        });
        this._panel.setTrack(this._media.track);
        this._island.connect('activate', () => this._panel.toggle());

        // Mail: unread notifications fill the mailbox, new ones bring the mailman.
        this._mail = new MailWatcher({
            onChange: unread => {
                this._island.setMailCount(unread.length);
                this._mailbox?.refresh();
            },
            onMail: () => this._island.sendMailman(),
        });
        this._island.setMail(this._mail);
        this._island.setMailCount(this._mail.unread.length);
        this._mailbox = new MailboxCard(this._island, this._mail);
        this._island.connect('mailbox', () => {
            this._panel.close();
            this._mailbox.toggle();
        });
    }

    disable() {
        this._mailbox?.destroy();
        this._mailbox = null;
        this._mail?.destroy();
        this._mail = null;
        this._dropZone?.destroy();
        this._dropZone = null;
        this._panel?.destroy();
        this._panel = null;
        this._shelf?.destroy();
        this._shelf = null;
        this._clips?.destroy();
        this._clips = null;
        this._runner?.destroy();
        this._runner = null;
        this._approvals?.destroy();
        this._approvals = null;
        this._media?.destroy();
        this._media = null;
        this._settings?.disconnectObject(this);
        this._settings = null;
        this._status?.destroy();
        this._status = null;
        this._island?.destroy();
        this._island = null;
    }
}
