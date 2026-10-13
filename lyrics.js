// SPDX-License-Identifier: GPL-3.0-or-later
// Synced lyrics from LRCLIB (https://lrclib.net), a free and open lyrics
// database. Only the song's title, artist, album and length are sent, and
// results are cached in ~/.cache/claude-island/lyrics so each song is looked
// up once. The LRCLIB-first approach follows Dynamic Music Pill's
// LyricsClient (GPL-3.0); this is a small independent implementation.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup';

const API = 'https://lrclib.net/api';
const USER_AGENT = 'claude-island (GNOME Shell extension)';
const CACHE_DIR = GLib.build_filenamev([GLib.get_user_cache_dir(), 'claude-island', 'lyrics']);

/** Parse LRC text into [{time, text}] sorted by time (seconds). */
export function parseLrc(lrc) {
    const lines = [];
    for (const raw of lrc.split('\n')) {
        const tags = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
        if (!tags.length)
            continue;
        const text = raw.replace(/\[[^\]]*\]/g, '').trim();
        for (const m of tags)
            lines.push({time: Number(m[1]) * 60 + Number(m[2]), text});
    }
    return lines.sort((a, b) => a.time - b.time);
}

// "Never Recover (Lil Baby & Gunna, Drake)" -> "Never Recover", and drop
// "- Remastered 2011" style suffixes.
function cleanTitle(title) {
    return title.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, '').trim();
}

export class LyricsFetcher {
    constructor() {
        this._session = new Soup.Session({timeout: 15, user_agent: USER_AGENT});
        this._cancellable = new Gio.Cancellable();
        this._memory = new Map();
    }

    /**
     * Synced lyrics for a track: null when none exist, undefined when the
     * lookup failed (offline, service down) and is worth retrying later.
     * @returns {Promise<{lines: {time: number, text: string}[]}|null|undefined>}
     */
    async get({title, artist, album, length}) {
        if (!title)
            return null;
        const key = GLib.compute_checksum_for_string(GLib.ChecksumType.SHA1,
            `${title}\n${artist}\n${Math.round(length || 0)}`, -1);
        if (this._memory.has(key))
            return this._memory.get(key);

        let result = this._readCache(key);
        if (result === undefined) {
            result = await this._fetch(title, artist, album, length);
            if (result !== undefined)   // undefined: network trouble, try again later
                this._writeCache(key, result);
        }
        if (result !== undefined)
            this._memory.set(key, result);
        return result;
    }

    async _fetch(title, artist, album, length) {
        const firstArtist = (artist || '').split(/,|&| feat\.? /i)[0].trim();
        const duration = Math.round(length || 0);
        const titles = [...new Set([title, cleanTitle(title)])].filter(Boolean);
        try {
            for (const t of titles) {
                const q = `track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(firstArtist)}` +
                    (album ? `&album_name=${encodeURIComponent(album)}` : '') +
                    (duration ? `&duration=${duration}` : '');
                const hit = await this._json(`${API}/get?${q}`);
                if (hit?.syncedLyrics)
                    return {lines: parseLrc(hit.syncedLyrics)};
            }
            // Fall back to a search, picking the synced result closest in length.
            for (const t of titles) {
                const list = await this._json(`${API}/search?track_name=${encodeURIComponent(t)}&artist_name=${encodeURIComponent(firstArtist)}`);
                const best = (Array.isArray(list) ? list : [])
                    .filter(r => r.syncedLyrics)
                    .sort((a, b) => Math.abs((a.duration ?? 0) - duration) - Math.abs((b.duration ?? 0) - duration))[0];
                if (best && (!duration || Math.abs((best.duration ?? 0) - duration) < 8))
                    return {lines: parseLrc(best.syncedLyrics)};
            }
            return null; // no synced lyrics for this song
        } catch (e) {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.debug(`Claude Island: lyrics unavailable (${e.message})`);
            return undefined;
        }
    }

    _json(url) {
        const msg = Soup.Message.new('GET', url);
        return new Promise((resolve, reject) => {
            this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, this._cancellable, (s, res) => {
                try {
                    const bytes = s.send_and_read_finish(res);
                    if (msg.status_code === 404) {
                        resolve(null);
                        return;
                    }
                    if (msg.status_code !== 200)
                        throw new Error(`HTTP ${msg.status_code}`);
                    resolve(JSON.parse(new TextDecoder().decode(bytes.get_data())));
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    _readCache(key) {
        try {
            const [, bytes] = GLib.file_get_contents(GLib.build_filenamev([CACHE_DIR, `${key}.json`]));
            return JSON.parse(new TextDecoder().decode(bytes));
        } catch (e) {
            return undefined;
        }
    }

    _writeCache(key, result) {
        try {
            GLib.mkdir_with_parents(CACHE_DIR, 0o700);
            GLib.file_set_contents(GLib.build_filenamev([CACHE_DIR, `${key}.json`]), JSON.stringify(result));
        } catch (e) {
            // the cache is only a convenience
        }
    }

    destroy() {
        this._cancellable.cancel();
        this._session.abort();
    }
}
