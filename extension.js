// SPDX-License-Identifier: GPL-3.0-or-later
// Claude Island: a pop-down top bar pill for Claude Code.

import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {ClaudeIsland} from './island.js';
import {StatusWatcher} from './status.js';
import {IslandPanel} from './panel.js';
import {ClaudeRunner} from './ask.js';
import {MediaWatcher} from './media.js';

export default class ClaudeIslandExtension extends Extension {
    enable() {
        this._island = new ClaudeIsland();
        // First slot of the center box: just left of the clock. Dynamic Music
        // Pill keeps itself at the end of that box, so the two never compete.
        Main.panel.addToStatusArea(this.uuid, this._island, 0, 'center');
        this._island.playEntrance();

        this._status = new StatusWatcher((state, prev) => this._island.setStatus(state, prev));

        this._settings = this.getSettings();
        this._runner = new ClaudeRunner(GLib.build_filenamev([this.path, 'permission-hook.sh']));
        this._media = new MediaWatcher(track => {
            this._island.setTrack(track);
            this._panel?.setTrack(track);
        });
        this._panel = new IslandPanel(this._island, this._settings, this._runner, this._media);
        this._panel.setTrack(this._media.track);
        this._island.connect('activate', () => this._panel.toggle());
    }

    disable() {
        this._panel?.destroy();
        this._panel = null;
        this._runner?.destroy();
        this._runner = null;
        this._media?.destroy();
        this._media = null;
        this._settings = null;
        this._status?.destroy();
        this._status = null;
        this._island?.destroy();
        this._island = null;
    }
}
