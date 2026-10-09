// SPDX-License-Identifier: GPL-3.0-or-later
// Claude plan usage (current 5-hour session and the weekly limit).
//
// The approach is adapted from Claudeland by FabioSM46
// (https://github.com/FabioSM46/claudeland, services/claude-usage-client.js
// and services/claude-credentials.js): read the OAuth access token Claude
// Code keeps in ~/.claude/.credentials.json (re-read on every request, so a
// token the CLI rotated is picked up) and GET the usage endpoint with the
// oauth beta header. The token is sent only to api.anthropic.com and is
// never logged or stored. Token renewal is left to Claude Code itself.
//
//   Copyright (c) 2026 FabioSM46
//   Permission is hereby granted, free of charge, to any person obtaining a
//   copy of this software and associated documentation files (the
//   "Software"), to deal in the Software without restriction, including
//   without limitation the rights to use, copy, modify, merge, publish,
//   distribute, sublicense, and/or sell copies of the Software, and to permit
//   persons to whom the Software is furnished to do so, subject to the
//   following conditions: The above copyright notice and this permission
//   notice shall be included in all copies or substantial portions of the
//   Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup';

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const OAUTH_BETA = 'oauth-2025-04-20';
const CREDENTIALS = GLib.build_filenamev([GLib.get_home_dir(), '.claude', '.credentials.json']);
// Last good numbers, so the chips show right away (e.g. after login) even
// when the endpoint is rate-limited. Holds percentages and reset times only.
const CACHE = GLib.build_filenamev([GLib.get_user_cache_dir(), 'claude-island', 'usage.json']);
const CACHE_MAX_AGE_MS = 6 * 3600 * 1000;

function readLimit(entry) {
    const pct = entry?.utilization;
    if (typeof pct !== 'number' || !Number.isFinite(pct))
        return null;
    return {
        percent: Math.max(0, Math.min(100, Math.round(pct))),
        resetsAt: typeof entry.resets_at === 'string' ? Date.parse(entry.resets_at) : NaN,
    };
}

export class UsageWatcher {
    /** @param {(usage: {session, week}|null) => void} onChange */
    constructor(onChange) {
        this._onChange = onChange;
        this._session = new Soup.Session({timeout: 20});
        this._cancellable = new Gio.Cancellable();
        this._fetchedAt = 0;
        this._notBefore = 0;   // back-off after HTTP 429
        this._busy = false;
        this.usage = null;
        this._loadCache();
    }

    _loadCache() {
        try {
            const [, bytes] = GLib.file_get_contents(CACHE);
            const c = JSON.parse(new TextDecoder().decode(bytes));
            if (Date.now() - c.fetchedAt < CACHE_MAX_AGE_MS) {
                this.usage = {session: c.session ?? null, week: c.week ?? null};
                this._fetchedAt = c.fetchedAt;
            }
        } catch (e) {
            // no cache yet
        }
    }

    _saveCache() {
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(CACHE), 0o700);
            GLib.file_set_contents(CACHE, JSON.stringify({fetchedAt: this._fetchedAt, ...this.usage}));
        } catch (e) {
            // cache is only a convenience
        }
    }

    /** Fetch again unless the last answer is younger than maxAgeS. */
    refresh(maxAgeS = 60) {
        const now = Date.now();
        if (this._busy || now < this._notBefore || now - this._fetchedAt < maxAgeS * 1000)
            return;
        this._fetch().catch(e => {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.debug(`Claude Island: usage unavailable (${e.message})`);
        }).finally(() => {
            this._busy = false;
        });
    }

    async _fetch() {
        this._busy = true;
        const file = Gio.File.new_for_path(CREDENTIALS);
        const [bytes] = await new Promise((resolve, reject) => {
            file.load_contents_async(this._cancellable, (f, res) => {
                try {
                    const [, contents] = f.load_contents_finish(res);
                    resolve([contents]);
                } catch (e) {
                    reject(e);
                }
            });
        });
        const token = JSON.parse(new TextDecoder().decode(bytes))?.claudeAiOauth?.accessToken;
        if (typeof token !== 'string' || !token)
            throw new Error('no Claude Code sign-in found');

        const msg = Soup.Message.new('GET', USAGE_URL);
        msg.request_headers.append('Authorization', `Bearer ${token}`);
        msg.request_headers.append('anthropic-beta', OAUTH_BETA);
        const body = await new Promise((resolve, reject) => {
            this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, this._cancellable, (s, res) => {
                try {
                    resolve(s.send_and_read_finish(res));
                } catch (e) {
                    reject(e);
                }
            });
        });
        if (msg.status_code === 429) {
            const retry = parseInt(msg.response_headers.get_one('retry-after') ?? '', 10);
            this._notBefore = Date.now() + 1000 * (Number.isFinite(retry) && retry > 0 ? retry : 300);
        }
        if (msg.status_code !== 200)
            throw new Error(`HTTP ${msg.status_code}`); // keep showing the last good values

        const data = JSON.parse(new TextDecoder().decode(body.get_data()));
        const usage = {session: readLimit(data.five_hour), week: readLimit(data.seven_day)};
        this._fetchedAt = Date.now();
        this.usage = usage;
        this._saveCache();
        this._onChange?.(usage);
    }

    destroy() {
        this._cancellable.cancel();
        this._session.abort();
        this._onChange = null;
    }
}

/** "2h 10m", "3d 4h", "12m" until the given time. */
export function formatResetIn(resetsAt) {
    if (!Number.isFinite(resetsAt))
        return '';
    const mins = Math.max(0, Math.ceil((resetsAt - Date.now()) / 60000));
    const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
    if (d > 0)
        return `${d}d ${h}h`;
    if (h > 0)
        return `${h}h ${m}m`;
    return `${m}m`;
}
