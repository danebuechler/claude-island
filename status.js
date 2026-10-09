// SPDX-License-Identifier: GPL-3.0-or-later
// Watches ~/.cache/claude-status, which the Claude Code hooks write
// (idle | working | done | waiting), and reports changes.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const STATES = new Set(['idle', 'working', 'done', 'waiting']);
const DEBOUNCE_MS = 40;

export class StatusWatcher {
    constructor(callback, path = GLib.build_filenamev([GLib.get_user_cache_dir(), 'claude-status'])) {
        this._callback = callback;
        this._file = Gio.File.new_for_path(path);
        this._cancellable = new Gio.Cancellable();
        this._state = null;
        this._timeoutId = 0;

        // Monitoring the file (not the directory) still catches the atomic
        // rename the hook script does, and creation of a missing file.
        this._monitor = this._file.monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
        this._monitor.connect('changed', () => this._queueRead());
        this._read();
    }

    get state() {
        return this._state ?? 'idle';
    }

    _queueRead() {
        if (this._timeoutId)
            return;
        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DEBOUNCE_MS, () => {
            this._timeoutId = 0;
            this._read();
            return GLib.SOURCE_REMOVE;
        });
    }

    _read() {
        this._file.load_contents_async(this._cancellable, (file, res) => {
            if (!this._callback)
                return;
            let state = 'idle';
            try {
                const [, bytes] = file.load_contents_finish(res);
                const text = new TextDecoder().decode(bytes).trim().toLowerCase();
                if (STATES.has(text))
                    state = text;
            } catch (e) {
                if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;
                // Missing or unreadable file: treat as idle.
            }
            if (state !== this._state) {
                const prev = this._state;
                this._state = state;
                this._callback(state, prev);
            }
        });
    }

    destroy() {
        this._cancellable.cancel();
        if (this._timeoutId) {
            GLib.source_remove(this._timeoutId);
            this._timeoutId = 0;
        }
        this._monitor?.cancel();
        this._monitor = null;
        this._callback = null;
    }
}
