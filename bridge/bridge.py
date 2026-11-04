#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Claude Island bridge: lets the Claude Island phone app reach this computer.

Runs as a user service (claude-island-bridge.service), separate from GNOME
Shell, so it keeps working while the screen is locked. It serves a small
JSON API on 127.0.0.1 only, and starts a Cloudflare quick tunnel
(cloudflared) that makes that one port reachable over https from anywhere.

Security:
  * Every API call except pairing needs a device token. Tokens are 256-bit
    random values; only their SHA-256 is stored (~/.config/claude-island/
    bridge.json, 0600). Unpair a phone from the Claude Island dropdown.
  * Pairing needs a one-time 256-bit secret shown as a QR code in the
    dropdown; it expires after 10 minutes and works once.
  * Failed authentication is rate-limited; request bodies are capped.
  * The Claude sign-in token is used only to read plan usage from
    api.anthropic.com and is never sent to the phone.

The extension talks to the bridge through files in
$XDG_RUNTIME_DIR/claude-island/bridge/ (status.json, pair.png, cmd/).

Standard library only.
"""

import base64
import glob
import hashlib
import hmac
import http.server
import json
import os
import re
import secrets
import signal
import socket
import socketserver
import ssl
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import qr  # noqa: E402  (our own small QR encoder, next to this file)
import history  # noqa: E402  (past Claude Code chats, next to this file)

VERSION = 1
PORT = int(os.environ.get('CLAUDE_ISLAND_BRIDGE_PORT', '47823'))
HOME = os.path.expanduser('~')
RUNTIME = os.environ.get('XDG_RUNTIME_DIR') or f'/run/user/{os.getuid()}'
CACHE = os.environ.get('XDG_CACHE_HOME') or os.path.join(HOME, '.cache')
CONFIG = os.environ.get('XDG_CONFIG_HOME') or os.path.join(HOME, '.config')
DATA = os.environ.get('XDG_DATA_HOME') or os.path.join(HOME, '.local', 'share')

STATE_DIR = os.path.join(RUNTIME, 'claude-island', 'bridge')
CMD_DIR = os.path.join(STATE_DIR, 'cmd')
PERMISSION_DIR = os.path.join(RUNTIME, 'claude-island', 'permissions')
SESSIONS_DIR = os.path.join(CACHE, 'claude-island', 'sessions')
STATUS_FILE = os.path.join(CACHE, 'claude-status')
USAGE_CACHE = os.path.join(CACHE, 'claude-island', 'usage.json')
PROJECTS = os.path.join(HOME, '.claude', 'projects')
CREDENTIALS = os.path.join(HOME, '.claude', '.credentials.json')
WORK_DIR = os.path.join(DATA, 'claude-island', 'workdir')
CHAT_FILE = os.path.join(DATA, 'claude-island', 'phone-chat.json')
DEVICES_FILE = os.path.join(CONFIG, 'claude-island', 'bridge.json')
HOOK = os.path.join(DATA, 'gnome-shell', 'extensions', 'claude-island@danebuechler', 'permission-hook.sh')

PAIR_TTL = 600
MAX_BODY = 64 * 1024
LIVE_S = 30 * 60
TAIL_BYTES = 512 * 1024
MAX_STEPS = 8
SESSION_ID = re.compile(r'^[A-Za-z0-9_.-]+$')
REQUEST_ID = re.compile(r'^[ps]-[0-9]+-[0-9]+$')


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, file=sys.stderr, flush=True)


def private_dir(path):
    os.makedirs(path, mode=0o700, exist_ok=True)
    os.chmod(path, 0o700)


def write_private(path, data):
    if isinstance(data, str):
        data = data.encode()
    tmp = f'{path}.{os.getpid()}.tmp'
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(data)
    os.replace(tmp, path)


def read_json(path, default=None):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()


# ---------------------------------------------------------------------------
# Paired devices

class Devices:
    def __init__(self):
        self.lock = threading.RLock()  # re-entrant: save() runs under it
        data = read_json(DEVICES_FILE, {}) or {}
        self.devices = data.get('devices', [])
        self.pairing = None  # {'hash', 'expires'}
        self.saved_at = 0.0
        self.failures = {}   # address -> times of failed tries, for rate limiting

    def save(self):
        private_dir(os.path.dirname(DEVICES_FILE))
        write_private(DEVICES_FILE, json.dumps({'devices': self.devices}, indent=1))

    def new_pairing(self):
        secret = secrets.token_urlsafe(32)
        with self.lock:
            self.pairing = {'hash': sha(secret), 'expires': time.time() + PAIR_TTL}
        return secret

    # 20 failed tries a minute from one address, then that address waits.
    def blocked(self, addr):
        now = time.time()
        with self.lock:
            for a in list(self.failures):
                self.failures[a] = [t for t in self.failures[a] if now - t < 60]
                if not self.failures[a]:
                    del self.failures[a]
            return len(self.failures.get(addr, [])) >= 20

    def fail(self, addr):
        with self.lock:
            self.failures.setdefault(addr, []).append(time.time())

    def pair(self, secret, name):
        with self.lock:
            p = self.pairing
            if not p or time.time() > p['expires'] or not hmac.compare_digest(p['hash'], sha(secret)):
                return None
            self.pairing = None  # one use
            token = secrets.token_urlsafe(32)
            dev = {'id': secrets.token_hex(4), 'name': str(name)[:40] or 'Phone',
                   'hash': sha(token), 'created': int(time.time()), 'lastSeen': int(time.time()),
                   'relay': new_relay()}
            self.devices.append(dev)
            self.save()
            return dev, token

    def check(self, token):
        if not token:
            return None
        h = sha(token)
        with self.lock:
            for d in self.devices:
                if hmac.compare_digest(d['hash'], h):
                    d['lastSeen'] = int(time.time())
                    # Save at most twice a minute (a connected phone asks every few seconds).
                    due = time.time() - self.saved_at > 30
                    if due:
                        self.saved_at = time.time()
                        self.save()
                    found = d
                    break
            else:
                return None
        # Outside the lock: write_status() takes it again (it must not be held here).
        if due:
            write_status()
        return found

    def relay_for(self, dev_id):
        """This phone's address-update board (made for phones paired before it existed)."""
        with self.lock:
            for d in self.devices:
                if d['id'] == dev_id:
                    if not d.get('relay'):
                        d['relay'] = new_relay()
                        self.save()
                    return d['relay']
        return None

    def relays(self):
        with self.lock:
            return [d['relay'] for d in self.devices if d.get('relay')]

    def remove(self, dev_id):
        with self.lock:
            self.devices = [d for d in self.devices if d['id'] != dev_id]
            self.save()

    def public(self):
        with self.lock:
            return [{k: d[k] for k in ('id', 'name', 'created', 'lastSeen')} for d in self.devices]


# ---------------------------------------------------------------------------
# Claude Code sessions (same rules as the dropdown's session view)

def describe_step(name, inp):
    base = lambda p: os.path.basename(str(p or ''))  # noqa: E731
    one = lambda s, n=60: (re.sub(r'\s+', ' ', str(s or '')).strip()[:n])  # noqa: E731
    if name == 'Read':
        return f'Read {base(inp.get("file_path"))}'
    if name in ('Edit', 'MultiEdit'):
        return f'Edited {base(inp.get("file_path"))}'
    if name == 'Write':
        return f'Wrote {base(inp.get("file_path"))}'
    if name == 'Bash':
        return one(inp.get('description')) if inp.get('description') else f'Ran {one(inp.get("command"))}'
    if name == 'Grep':
        return f'Searched for “{one(inp.get("pattern"), 40)}”'
    if name == 'Glob':
        return f'Looked for {one(inp.get("pattern"), 40)}'
    if name == 'WebFetch':
        m = re.match(r'^https?://([^/?#]+)', str(inp.get('url') or ''))
        return f'Opened {m.group(1) if m else "a web page"}'
    if name == 'WebSearch':
        return f'Searched the web for “{one(inp.get("query"), 40)}”'
    if name in ('Task', 'Agent'):
        return f'Started a helper: {one(inp.get("description"), 50)}'
    if name == 'TodoWrite':
        return 'Updated its to-do list'
    if name == 'AskUserQuestion':
        return 'Asked you a question'
    if name.startswith('mcp__'):
        return 'Used ' + ' '.join(name.split('__')[1:])
    return f'Used {name}'


def prompt_text(msg):
    c = (msg or {}).get('content')
    if isinstance(c, str):
        return c
    if isinstance(c, list):
        if any(isinstance(x, dict) and x.get('type') == 'tool_result' for x in c):
            return None
        for x in c:
            if isinstance(x, dict) and x.get('type') == 'text':
                return x.get('text')
    return None


def patch_lines(r):
    lines = []
    sp = r.get('structuredPatch')
    if isinstance(sp, list) and sp:
        for h in sp:
            lines.append(f'@@ -{h.get("oldStart")},{h.get("oldLines")} +{h.get("newStart")},{h.get("newLines")} @@')
            lines.extend(h.get('lines') or [])
    elif r.get('type') == 'create' and isinstance(r.get('content'), str):
        lines = ['+' + l for l in r['content'].rstrip('\n').split('\n')]
    return lines


def parse_transcript(text):
    cwd = ''
    turn = {'prompt': '', 'steps': [], 'calls': set(), 'edits': {}}
    for line in text.split('\n'):
        if not line.startswith('{'):
            continue
        try:
            d = json.loads(line)
        except ValueError:
            continue
        cwd = d.get('cwd') or cwd
        if d.get('isSidechain'):
            continue
        if d.get('type') == 'user':
            p = prompt_text(d.get('message'))
            if p is not None and not d.get('isMeta') and not d.get('toolUseResult'):
                if not p.lstrip().startswith('<'):
                    turn = {'prompt': re.sub(r'\s+', ' ', p).strip()[:160], 'steps': [], 'calls': set(), 'edits': {}}
                continue
            r = d.get('toolUseResult')
            if isinstance(r, dict) and r.get('filePath'):
                lines = patch_lines(r)
                if not lines:
                    continue
                e = turn['edits'].setdefault(r['filePath'], {'file': r['filePath'], 'added': 0, 'removed': 0, 'lines': []})
                for l in lines:
                    if l.startswith('+'):
                        e['added'] += 1
                    elif l.startswith('-'):
                        e['removed'] += 1
                e['lines'].extend(lines)
        elif d.get('type') == 'assistant':
            for c in (d.get('message') or {}).get('content') or []:
                if isinstance(c, dict) and c.get('type') == 'tool_use' and c.get('id') not in turn['calls']:
                    turn['calls'].add(c.get('id'))
                    turn['steps'].append(describe_step(str(c.get('name') or 'a tool'), c.get('input') or {}))
    return {'cwd': cwd, 'prompt': turn['prompt'], 'steps': turn['steps'][-MAX_STEPS:],
            'stepCount': len(turn['steps']), 'edits': list(turn['edits'].values())}


def read_tail(path):
    size = os.path.getsize(path)
    with open(path, 'rb') as f:
        if size > TAIL_BYTES:
            f.seek(size - TAIL_BYTES)
        return f.read().decode('utf-8', 'replace')


def start_folder(path):
    try:
        with open(path, 'rb') as f:
            m = re.search(rb'"cwd":"((?:[^"\\]|\\.)*)"', f.read(16384))
            return json.loads(b'"' + m.group(1) + b'"') if m else ''
    except (OSError, ValueError):
        return ''


_transcripts = {}


def transcript_for(sid):
    p = _transcripts.get(sid)
    if p and os.path.exists(p):
        return p
    for p in glob.glob(os.path.join(PROJECTS, '*', f'{sid}.jsonl')):
        _transcripts[sid] = p
        return p
    return None


def live_sessions(limit=6):
    now = time.time()
    out = []
    try:
        names = os.listdir(SESSIONS_DIR)
    except OSError:
        return out
    for sid in names:
        if not SESSION_ID.match(sid) or sid.startswith('.'):
            continue
        path = os.path.join(SESSIONS_DIR, sid)
        try:
            mtime = os.path.getmtime(path)
            if now - mtime > LIVE_S:
                continue
            with open(path) as f:
                state = f.read().strip()
        except OSError:
            continue
        out.append({'sid': sid, 'state': state, 'time': int(mtime)})
    out.sort(key=lambda s: -s['time'])
    return out[:limit]


_parsed = {}  # path -> ((size, mtime), parse result, start folder)


def parsed(path):
    st = os.stat(path)
    key = (st.st_size, st.st_mtime_ns)
    hit = _parsed.get(path)
    if hit and hit[0] == key:
        return hit[1], hit[2]
    p = parse_transcript(read_tail(path))
    folder = (hit[2] if hit else None) or start_folder(path) or p['cwd']
    _parsed[path] = (key, p, folder)
    return p, folder


def sessions(with_lines=False):
    result = []
    for s in live_sessions():
        path = transcript_for(s['sid'])
        if not path:
            continue
        try:
            p, folder = parsed(path)
        except OSError:
            continue
        name = 'Quick ask' if folder == WORK_DIR else (os.path.basename(folder) or 'Claude Code')
        edits = [{'file': e['file'], 'added': e['added'], 'removed': e['removed'],
                  **({'lines': e['lines'][:600]} if with_lines else {})} for e in p['edits']]
        result.append({**s, 'name': name, 'folder': folder.replace(HOME, '~', 1),
                       'prompt': p['prompt'], 'steps': p['steps'], 'stepCount': p['stepCount'], 'edits': edits})
    return result


# ---------------------------------------------------------------------------
# Approvals and questions (the permission hook's files)

def approvals():
    out = []
    try:
        names = os.listdir(PERMISSION_DIR)
    except OSError:
        return out
    for name in names:
        if not name.endswith('.json'):
            continue
        rid = name[:-5]
        if not REQUEST_ID.match(rid) or os.path.exists(os.path.join(PERMISSION_DIR, rid + '.answer')):
            continue
        req = read_json(os.path.join(PERMISSION_DIR, name))
        if not isinstance(req, dict):
            continue
        out.append({'id': rid, 'origin': 'panel' if rid.startswith('p-') else 'session',
                    'tool': req.get('tool_name') or 'a tool', 'input': req.get('tool_input') or {},
                    'project': os.path.basename(req.get('cwd') or ''),
                    'suggestions': req.get('permission_suggestions') or []})
    out.sort(key=lambda r: int(r['id'].split('-')[1]))
    return out


def hook_reply(decision):
    return json.dumps({'hookSpecificOutput': {'hookEventName': 'PermissionRequest', 'decision': decision}})


def answer(rid, choice=None, answers=None):
    req = next((r for r in approvals() if r['id'] == rid), None)
    if not req:
        return False
    if answers is not None:
        if req['tool'] != 'AskUserQuestion' or not isinstance(answers, dict):
            return False
        text = hook_reply({'behavior': 'allow', 'updatedInput': {**req['input'],
                           'answers': {str(k)[:500]: str(v)[:2000] for k, v in answers.items()}}})
    elif choice == 'terminal':
        text = 'pass'
    elif choice in ('deny', 'skip'):
        msg = 'The user skipped these questions on their phone.' if choice == 'skip' else \
            'The user chose Deny on their phone (Claude Island).'
        text = hook_reply({'behavior': 'deny', 'message': msg})
    elif choice == 'always' and req['suggestions']:
        text = hook_reply({'behavior': 'allow', 'updatedPermissions': req['suggestions']})
    elif choice in ('allow', 'always'):
        text = hook_reply({'behavior': 'allow'})
    else:
        return False
    write_private(os.path.join(PERMISSION_DIR, rid + '.answer'), text)
    return True


# ---------------------------------------------------------------------------
# Plan usage (approach adapted from Claudeland by FabioSM46, MIT — see
# usage.js for the notice): the dropdown's cache, refreshed here when old.

_usage_lock = threading.Lock()
_usage_next = [0.0]  # no new request before this time (back-off)


def usage():
    data = read_json(USAGE_CACHE, None)
    fresh = data and time.time() * 1000 - data.get('fetchedAt', 0) < 10 * 60 * 1000
    if not fresh and time.time() >= _usage_next[0] and _usage_lock.acquire(blocking=False):
        _usage_next[0] = time.time() + 600
        threading.Thread(target=_fetch_usage, daemon=True).start()
    if not data:
        return None
    return {'session': data.get('session'), 'week': data.get('week'), 'fetchedAt': data.get('fetchedAt')}


def _fetch_usage():
    try:
        creds = read_json(CREDENTIALS, {}) or {}
        token = (creds.get('claudeAiOauth') or {}).get('accessToken')
        if not token:
            return
        req = urllib.request.Request('https://api.anthropic.com/api/oauth/usage', headers={
            'Authorization': f'Bearer {token}', 'anthropic-beta': 'oauth-2025-04-20',
            'User-Agent': 'claude-island-bridge'})
        with urllib.request.urlopen(req, timeout=20) as r:
            body = json.load(r)

        def limit(e):
            if not isinstance(e, dict) or not isinstance(e.get('utilization'), (int, float)):
                return None
            ra = e.get('resets_at')
            try:
                ms = int(datetime.fromisoformat(ra.replace('Z', '+00:00')).timestamp() * 1000) if ra else None
            except ValueError:
                ms = None
            return {'percent': max(0, min(100, round(e['utilization']))), 'resetsAt': ms}
        out = {'fetchedAt': int(time.time() * 1000), 'session': limit(body.get('five_hour')),
               'week': limit(body.get('seven_day'))}
        private_dir(os.path.dirname(USAGE_CACHE))
        write_private(USAGE_CACHE, json.dumps(out))
    except urllib.error.HTTPError as e:  # e.g. 429: wait as long as asked
        retry = e.headers.get('retry-after') if e.headers else None
        if retry and retry.isdigit():
            _usage_next[0] = time.time() + max(600, int(retry))
        log('usage: HTTP', e.code)
    except Exception as e:  # network, bad JSON: keep the old numbers
        log('usage:', type(e).__name__)
    finally:
        _usage_lock.release()


# ---------------------------------------------------------------------------
# Last week's numbers, from all transcripts (cached per file)

_week_cache = {}


def week_stats():
    today = datetime.now().astimezone().date()
    start = today - timedelta(days=today.weekday() + 7)  # last Monday-to-Sunday
    end = start + timedelta(days=7)
    t0 = datetime(start.year, start.month, start.day).astimezone().timestamp()
    t1 = datetime(end.year, end.month, end.day).astimezone().timestamp()
    total = {'seconds': 0, 'sessions': set(), 'files': set(), 'added': 0, 'removed': 0,
             'commands': 0, 'allowed': 0, 'denied': 0, 'models': {}}
    for path in glob.glob(os.path.join(PROJECTS, '*', '*.jsonl')):
        try:
            st = os.stat(path)
        except OSError:
            continue
        if st.st_mtime < t0:
            continue
        key = (path, st.st_size, int(st.st_mtime), t0)
        part = _week_cache.get(path)
        if not part or part[0] != key:
            part = (key, _scan_week(path, t0, t1))
            _week_cache[path] = part
        s = part[1]
        total['seconds'] += s['seconds']
        total['sessions'] |= s['sessions']
        total['files'] |= s['files']
        for k in ('added', 'removed', 'commands', 'allowed', 'denied'):
            total[k] += s[k]
        for m, n in s['models'].items():
            total['models'][m] = total['models'].get(m, 0) + n
    model = max(total['models'], key=total['models'].get) if total['models'] else None
    return {'from': start.isoformat(), 'to': (end - timedelta(days=1)).isoformat(),
            'seconds': int(total['seconds']), 'sessions': len(total['sessions']),
            'filesChanged': len(total['files']), 'added': total['added'], 'removed': total['removed'],
            'commands': total['commands'], 'allowed': total['allowed'], 'denied': total['denied'],
            'mostUsedModel': model}


def _scan_week(path, t0, t1):
    s = {'seconds': 0.0, 'sessions': set(), 'files': set(), 'added': 0, 'removed': 0,
         'commands': 0, 'allowed': 0, 'denied': 0, 'models': {}}
    last = None
    try:
        f = open(path, encoding='utf-8', errors='replace')
    except OSError:
        return s
    with f:
        for line in f:
            if '"timestamp"' not in line:
                continue
            try:
                d = json.loads(line)
                ts = datetime.fromisoformat(d['timestamp'].replace('Z', '+00:00')).timestamp()
            except (ValueError, KeyError, TypeError, AttributeError):
                continue
            if not t0 <= ts < t1 or d.get('isSidechain'):
                continue
            if last is not None and 0 < ts - last < 300:
                s['seconds'] += ts - last  # active time: gaps under 5 minutes
            last = ts
            if d.get('sessionId'):
                s['sessions'].add(d['sessionId'])
            pd = d.get('permissionDecision')
            if isinstance(pd, dict) and pd.get('source') in ('user_temporary', 'user_permanent', 'hook', 'user'):
                s['allowed' if pd.get('decision') == 'accept' else 'denied'] += 1
            r = d.get('toolUseResult')
            if isinstance(r, dict) and r.get('filePath'):
                lines = patch_lines(r)
                if lines:
                    s['files'].add(r['filePath'])
                    s['added'] += sum(1 for l in lines if l.startswith('+'))
                    s['removed'] += sum(1 for l in lines if l.startswith('-'))
            if d.get('type') == 'assistant':
                msg = d.get('message') or {}
                m = msg.get('model')
                if m and not str(m).startswith('<'):
                    fam = next((n for n in ('opus', 'sonnet', 'haiku', 'fable') if n in m), m)
                    s['models'][fam.capitalize()] = s['models'].get(fam.capitalize(), 0) + 1
                for c in msg.get('content') or []:
                    if isinstance(c, dict) and c.get('type') == 'tool_use' and c.get('name') == 'Bash':
                        s['commands'] += 1
    return s


# ---------------------------------------------------------------------------
# Chat from the phone: `claude -p`, like the dropdown's quick-ask

class Chat:
    def __init__(self):
        self.lock = threading.Lock()
        data = read_json(CHAT_FILE, {}) or {}
        self.messages = data.get('messages', [])[-80:]
        self.session = data.get('session')
        self.cwd = data.get('cwd')      # the folder of a chat picked from the list
        self.title = data.get('title')
        # A chat picked from the list belongs to a terminal or the Claude app:
        # the phone's first message starts a copy of it (--fork-session), so
        # the phone never writes into a transcript another window has open.
        self.fork = bool(data.get('fork'))
        self.copy = bool(data.get('copy'))  # this chat is the phone's copy of another
        if 'fork' not in data and self.session and self.cwd and \
                os.path.realpath(self.cwd) != os.path.realpath(WORK_DIR):
            self.fork = self.copy = True  # picked before copies existed
        self.proc = None

    def save(self):
        private_dir(os.path.dirname(CHAT_FILE))
        write_private(CHAT_FILE, json.dumps({'messages': self.messages[-80:], 'session': self.session,
                                             'cwd': self.cwd, 'title': self.title,
                                             'fork': self.fork, 'copy': self.copy}))

    def public(self):
        with self.lock:
            return {'messages': self.messages[-80:], 'running': self.proc is not None,
                    'session': self.session, 'title': self.title, 'copy': self.copy}

    def clear(self):
        with self.lock:
            self.messages, self.session, self.cwd, self.title = [], None, None, None
            self.fork = self.copy = False
            self.save()

    def open(self, sid):
        """Switch to an earlier Claude Code chat, to carry on from where it stopped."""
        found = history.find(sid)
        if not found:
            return 404
        path, info = found
        msgs = history.messages(path)
        with self.lock:
            if self.proc is not None:
                return 409
            self.messages, self.session = msgs, sid
            self.cwd = info['cwd'] or None
            self.title = info['custom'] or info['ai'] or (info['first'] or '').split('\n')[0][:80]
            # The phone's own chats carry on as they are; any other is copied.
            ours = bool(self.cwd) and os.path.realpath(self.cwd) == os.path.realpath(WORK_DIR)
            self.fork = self.copy = not ours
            self.save()
        return 200

    def ask(self, text, model, effort, fresh):
        with self.lock:
            if self.proc is not None:
                return False
            if fresh:
                self.session, self.cwd, self.title = None, None, None
                self.fork = self.copy = False
            self.messages.append({'role': 'user', 'text': text, 'time': int(time.time())})
            self.save()
            self.proc = True  # reserved until the thread starts it
        threading.Thread(target=self._run, args=(text, model, effort), daemon=True).start()
        return True

    def stop(self):
        with self.lock:
            p = self.proc
        if p not in (None, True):
            p.terminate()

    def _run(self, text, model, effort):
        os.makedirs(WORK_DIR, mode=0o700, exist_ok=True)
        hook = {'hooks': {'PermissionRequest': [{'hooks': [{
            'type': 'command', 'timeout': 330,
            'command': f'bash {shquote(HOOK)} {shquote(PERMISSION_DIR)}'}]}]}}
        claude = shutil_which('claude') or os.path.join(HOME, '.local', 'bin', 'claude')
        argv = [claude, '-p', '--output-format', 'json', '--model', model, '--effort', effort,
                '--settings', json.dumps(hook)]
        if self.session:
            argv += ['--resume', self.session]
            if self.fork:
                argv += ['--fork-session']
        argv += ['--', text]
        # A chat resumes from the folder it was started in (Claude Code files
        # chats by folder). Recreate a deleted one, inside home only.
        cwd = WORK_DIR
        if self.cwd and os.path.isabs(self.cwd) and os.path.realpath(self.cwd).startswith(HOME + os.sep):
            os.makedirs(self.cwd, mode=0o700, exist_ok=True)
            cwd = self.cwd
        elif self.cwd == HOME:
            cwd = HOME
        env = dict(os.environ, CLAUDE_ISLAND_PANEL_RUN='1')
        reply, ok = '', False
        try:
            p = subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            with self.lock:
                self.proc = p
            try:
                out, err = p.communicate(timeout=1800)  # long tasks in big chats take a while
            except subprocess.TimeoutExpired:
                p.terminate()
                out, err = p.communicate()
            try:
                res = json.loads(out)
                reply = str(res.get('result') or '')
                ok = not res.get('is_error')
                if res.get('session_id'):
                    if res['session_id'] != self.session:
                        self.fork = False  # the copy exists now: keep adding to it
                    self.session = res['session_id']
            except ValueError:
                reply = (err or out or '').strip()[-2000:] or f'claude exited with status {p.returncode}'
        except OSError as e:
            reply = f'Could not start claude: {e}'
        finally:
            deny_panel()
            with self.lock:
                self.proc = None
                self.messages.append({'role': 'claude', 'text': reply or '(empty reply)', 'error': not ok,
                                      'time': int(time.time())})
                self.save()
            bump()


def deny_panel():
    """Requests the phone's own chat run left waiting are denied."""
    for r in approvals():
        if r['origin'] == 'panel':
            path = os.path.join(PERMISSION_DIR, r['id'] + '.answer')
            if not os.path.exists(path):
                write_private(path, 'deny')


def shquote(s):
    return "'" + s.replace("'", "'\"'\"'") + "'"


def shutil_which(name):
    for d in os.environ.get('PATH', '').split(':'):
        p = os.path.join(d, name)
        if os.access(p, os.X_OK):
            return p
    return None


# ---------------------------------------------------------------------------
# Change tracking for long polling

_changed = threading.Condition()
_version = [0]
_last_key = ['']


def bump():
    with _changed:
        _version[0] += 1
        _changed.notify_all()


def snapshot():
    try:
        status = open(STATUS_FILE).read().strip()
    except OSError:
        status = 'idle'
    return {'status': status, 'sessions': sessions(), 'approvals': approvals(),
            'usage': usage(), 'chatRunning': chat.proc is not None}


def watcher():
    while True:
        if not devices.devices:  # nobody to tell
            time.sleep(2)
            continue
        try:
            key = json.dumps({k: v for k, v in snapshot().items() if k != 'usage'}, sort_keys=True)
            u = read_json(USAGE_CACHE, {}) or {}
            key += str(u.get('fetchedAt'))
            if key != _last_key[0]:
                _last_key[0] = key
                bump()
        except Exception as e:
            log('watch:', type(e).__name__, e)
        time.sleep(1)


# ---------------------------------------------------------------------------
# Address updates: a quick tunnel gets a new address whenever it starts.
# The new address is published, encrypted, to each paired phone's own board
# on ntfy.sh (a free public notification relay). Each phone has its own
# random 128-bit board name and 256-bit key, handed over only through the
# tunnel when it pairs. Messages are AES-256-GCM encrypted and authenticated
# (with the board name as associated data) and carry the time, so ntfy.sh
# and anyone who finds the board see only ciphertext, can't forge an
# address, and old messages can't be replayed as new. The address alone
# lets nobody in: every request still needs the phone's token.

RELAY = 'https://ntfy.sh'
REPUBLISH_S = 6 * 3600  # ntfy.sh keeps messages for about 12 hours


def new_relay():
    return {'topic': 'ci-' + secrets.token_hex(16), 'key': base64.b64encode(secrets.token_bytes(32)).decode()}


def seal(relay, url):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    nonce = secrets.token_bytes(12)
    plain = json.dumps({'url': url, 't': int(time.time() * 1000)}).encode()
    box = AESGCM(base64.b64decode(relay['key'])).encrypt(nonce, plain, relay['topic'].encode())
    return 'v1.' + base64.b64encode(nonce + box).decode()


def publish(url):
    ok = True
    for relay in devices.relays():
        try:
            req = urllib.request.Request(f'{RELAY}/{relay["topic"]}', data=seal(relay, url).encode(),
                                         method='POST', headers={'User-Agent': 'claude-island-bridge'})
            urllib.request.urlopen(req, timeout=20).close()
        except Exception as e:
            log('relay:', type(e).__name__)
            ok = False
    return ok


def publisher():
    sent, at, delay = None, 0.0, 30
    while True:
        url = tunnel['url']
        due = url and devices.devices and (url != sent or time.time() - at > REPUBLISH_S)
        if due:
            if publish(url):
                sent, at, delay = url, time.time(), 30
                log('address published')
            else:
                time.sleep(delay)
                delay = min(delay * 2, 900)
                continue
        time.sleep(2)


# ---------------------------------------------------------------------------
# HTTP API

class Handler(http.server.BaseHTTPRequestHandler):
    server_version = 'ClaudeIslandBridge/1'
    sys_version = ''

    def log_message(self, fmt, *args):
        pass  # no request logging (paths can hold ids)

    def _send(self, code, obj=None, ctype='application/json'):
        body = b'' if obj is None else (obj if isinstance(obj, bytes) else json.dumps(obj).encode())
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def _body(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n > MAX_BODY:
            raise ValueError('too large')
        try:
            return json.loads(self.rfile.read(n) or b'{}')
        except ValueError:
            raise ValueError('bad json')

    # The caller's address: Cloudflare passes it on; only cloudflared and
    # local programs can reach the port at all.
    def _addr(self):
        return self.headers.get('Cf-Connecting-Ip') or self.client_address[0]

    def _auth(self):
        if devices.blocked(self._addr()):
            self._send(429, {'error': 'Too many tries. Wait a minute.'})
            return None
        h = self.headers.get('Authorization') or ''
        dev = devices.check(h[7:] if h.startswith('Bearer ') else '')
        if not dev:
            devices.fail(self._addr())
            self._send(401, {'error': 'Not paired. Scan the QR code in Claude Island.'})
        return dev

    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        q = urllib.parse.parse_qs(url.query)
        if url.path == '/v1/hello':
            return self._send(200, {'app': 'claude-island', 'version': VERSION})
        dev = self._auth()
        if not dev:
            return
        if url.path == '/v1/state':
            return self._send(200, {'version': _version[0], 'host': os.uname().nodename, **snapshot()})
        if url.path == '/v1/wait':
            since = int((q.get('since') or ['0'])[0])
            with _changed:
                _changed.wait_for(lambda: _version[0] != since, timeout=25)
            return self._send(200, {'version': _version[0]})
        if url.path == '/v1/diff':
            sid, file = (q.get('sid') or [''])[0], (q.get('file') or [''])[0]
            for s in sessions(with_lines=True):
                if s['sid'] == sid:
                    for e in s['edits']:
                        if e['file'] == file:
                            return self._send(200, e)
            return self._send(404, {'error': 'That change is gone.'})
        if url.path == '/v1/week':
            return self._send(200, week_stats())
        if url.path == '/v1/relay':
            relay = devices.relay_for(dev['id'])
            if tunnel['url']:  # so the board has the current address right away
                threading.Thread(target=publish, args=(tunnel['url'],), daemon=True).start()
            return self._send(200, relay)
        if url.path == '/v1/chat':
            return self._send(200, chat.public())
        if url.path == '/v1/chats':
            q_text = (q.get('q') or [''])[0][:200]
            return self._send(200, {'chats': history.chats(q_text, WORK_DIR), 'current': chat.session})
        self._send(404, {'error': 'Not found'})

    def do_POST(self):
        url = urllib.parse.urlsplit(self.path)
        try:
            body = self._body()
        except ValueError as e:
            return self._send(400, {'error': str(e)})
        if url.path == '/v1/pair':
            if devices.blocked(self._addr()):
                return self._send(429, {'error': 'Too many tries. Wait a minute.'})
            res = devices.pair(str(body.get('secret') or ''), body.get('name') or 'Phone')
            if not res:
                devices.fail(self._addr())
                return self._send(403, {'error': 'This code has expired or was used. Make a new one in Claude Island.'})
            dev, token = res
            # Fill the new phone's address board right away (not only when the
            # tunnel next moves), so it can always find this computer.
            if tunnel['url']:
                threading.Thread(target=publish, args=(tunnel['url'],), daemon=True).start()
            _pair['secret'] = None  # used: the QR code goes away
            try:
                os.unlink(os.path.join(STATE_DIR, 'pair.png'))
            except OSError:
                pass
            write_status()
            return self._send(200, {'token': token, 'id': dev['id'], 'host': os.uname().nodename,
                                    'relay': dev['relay']})
        dev = self._auth()
        if not dev:
            return
        if url.path == '/v1/answer':
            rid = str(body.get('id') or '')
            ok = answer(rid, choice=body.get('choice'), answers=body.get('answers'))
            bump()
            return self._send(200 if ok else 409, {'ok': ok})
        if url.path == '/v1/chat':
            text = str(body.get('text') or '').strip()[:8000]
            model = body.get('model') if body.get('model') in ('opus', 'sonnet', 'haiku') else 'sonnet'
            effort = body.get('effort') if body.get('effort') in ('low', 'medium', 'high') else 'medium'
            if not text:
                return self._send(400, {'error': 'Empty message'})
            ok = chat.ask(text, model, effort, bool(body.get('new')))
            bump()
            return self._send(200 if ok else 409, {'ok': ok})
        if url.path == '/v1/chat/stop':
            chat.stop()
            return self._send(200, {'ok': True})
        if url.path == '/v1/chat/clear':
            chat.clear()
            bump()
            return self._send(200, {'ok': True})
        if url.path == '/v1/chat/open':
            code = chat.open(str(body.get('id') or ''))
            bump()
            return self._send(code, {'ok': code == 200, 'error': {404: 'That chat is gone.',
                                                                  409: 'Claude is still answering.'}.get(code)})
        if url.path == '/v1/unpair':
            devices.remove(dev['id'])
            write_status()
            return self._send(200, {'ok': True})
        self._send(404, {'error': 'Not found'})


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


# ---------------------------------------------------------------------------
# Tunnel, status file and commands from the extension

tunnel = {'url': None, 'proc': None, 'error': None}


def tunnel_answers(url):
    """Ask url for /v1/hello through Cloudflare's edge directly. Going by the
    edge's address skips this computer's DNS, which remembers "no such host"
    for a new tunnel name looked up a moment too early."""
    host = urllib.parse.urlparse(url).hostname
    try:
        edge = socket.getaddrinfo('api.trycloudflare.com', 443, socket.AF_INET, socket.SOCK_STREAM)[0][4][0]
        raw = socket.create_connection((edge, 443), timeout=8)
        with ssl.create_default_context().wrap_socket(raw, server_hostname=host) as s:
            s.sendall(f'GET /v1/hello HTTP/1.1\r\nHost: {host}\r\nUser-Agent: claude-island-bridge\r\n'
                      'Connection: close\r\n\r\n'.encode())
            reply = b''
            while len(reply) < 65536:
                chunk = s.recv(4096)
                if not chunk:
                    break
                reply += chunk
        return reply.startswith(b'HTTP/1.1 200') and b'"claude-island"' in reply
    except (OSError, ValueError):
        return False


def online():
    """Whether this computer can reach the internet at all."""
    try:
        socket.getaddrinfo('cloudflare.com', 443)
        return True
    except OSError:
        return False


def confirm_tunnel(url, proc):
    """Wait until url reaches this bridge over the internet, use it, then keep checking it."""
    deadline = time.time() + 90
    while time.time() < deadline and proc.poll() is None:
        if tunnel_answers(url):
            break
        time.sleep(2)
    else:
        if proc.poll() is None and online():
            log('tunnel address never answered; opening a new one')
            proc.terminate()
            return
        log('tunnel address never answered; using it anyway')
    if proc.poll() is not None or tunnel.get('checking') != url:
        return
    # A few more seconds for Cloudflare's other edges to catch up.
    time.sleep(4)
    tunnel['url'], tunnel['error'], tunnel['checking'] = url, None, None
    log('tunnel up')
    write_status()
    # Quick-tunnel addresses sometimes stop resolving while cloudflared keeps
    # running. Check every minute; after three misses in a row (with the
    # internet working) open a new tunnel, whose address the phones follow.
    misses = 0
    while proc.poll() is None:
        time.sleep(60)
        if proc.poll() is not None:
            return
        if tunnel_answers(url):
            misses = 0
            continue
        misses += 1
        if misses >= 3 and online():
            log('tunnel address stopped answering; opening a new one')
            proc.terminate()
            return


def tunnel_needed():
    # Only open to the internet while a phone is paired or a code is showing.
    return bool(devices.devices) or bool(_pair['secret'] and time.time() < _pair['expires'])


def run_tunnel():
    cloudflared = shutil_which('cloudflared') or os.path.join(HOME, '.local', 'bin', 'cloudflared')
    delay = 5
    while True:
        if not tunnel_needed():
            time.sleep(1)
            continue
        try:
            p = subprocess.Popen([cloudflared, 'tunnel', '--no-autoupdate', '--url', f'http://127.0.0.1:{PORT}'],
                                 stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        except OSError as e:
            tunnel['error'] = f'cloudflared not found ({e.strerror})'
            write_status()
            time.sleep(60)
            continue
        tunnel['proc'] = p

        def close_when_unneeded(proc=p):
            while proc.poll() is None:
                if not tunnel_needed():
                    proc.terminate()
                    return
                time.sleep(2)
        threading.Thread(target=close_when_unneeded, daemon=True).start()
        for line in p.stderr:
            m = re.search(r'https://[a-z0-9-]+\.trycloudflare\.com', line)
            if m and tunnel['url'] != m.group(0) and tunnel.get('checking') != m.group(0):
                # A brand-new quick-tunnel address takes a few seconds to work
                # everywhere; a phone that looks it up too early gets "no such
                # host" (and its resolver remembers that). Only publish the
                # address, and show the pairing QR, once it really answers.
                tunnel['checking'] = m.group(0)
                tunnel['error'] = 'Opening the tunnel…'
                write_status()
                threading.Thread(target=confirm_tunnel, args=(m.group(0), p), daemon=True).start()
                delay = 5
        p.wait()
        tunnel['proc'] = None
        if not tunnel_needed():
            tunnel['url'], tunnel['error'] = None, None
            log('tunnel closed (no phone paired)')
            write_status()
            continue
        tunnel['url'], tunnel['error'] = None, 'Tunnel stopped; restarting…'
        write_status()
        time.sleep(delay)
        delay = min(delay * 2, 300)


_pair = {'secret': None, 'expires': 0}


def write_status():
    private_dir(STATE_DIR)
    write_private(os.path.join(STATE_DIR, 'status.json'), json.dumps({
        'pid': os.getpid(), 'url': tunnel['url'], 'error': tunnel['error'], 'port': PORT,
        'devices': devices.public(),
        'pairing': {'expires': _pair['expires'], 'png': os.path.join(STATE_DIR, 'pair.png'),
                    'link': pair_link()} if _pair['secret'] and time.time() < _pair['expires'] else None,
    }))
    # The hook may wait for an answer from the phone while a phone is paired.
    listening = os.path.join(PERMISSION_DIR, '.listening-bridge')
    try:
        if devices.devices and tunnel['url']:
            private_dir(PERMISSION_DIR)
            write_private(listening, str(os.getpid()))
        elif os.path.exists(listening):
            os.unlink(listening)
    except OSError:
        pass


def pair_link():
    if not _pair['secret'] or not tunnel['url']:
        return None
    return 'claudeisland://pair?' + urllib.parse.urlencode({'url': tunnel['url'], 'secret': _pair['secret'],
                                                            'host': os.uname().nodename})


def make_pairing():
    _pair['secret'] = devices.new_pairing()
    _pair['expires'] = time.time() + PAIR_TTL
    link = pair_link()
    if link:
        write_private(os.path.join(STATE_DIR, 'pair.png'), qr.png(link, scale=8, border=3))
    write_status()


def commands():
    while True:
        try:
            for name in sorted(os.listdir(CMD_DIR)):
                path = os.path.join(CMD_DIR, name)
                try:
                    os.unlink(path)
                except OSError:
                    continue
                if name.startswith('pair'):
                    make_pairing()
                elif name.startswith('unpair-'):
                    devices.remove(name[len('unpair-'):])
                    write_status()
                elif name.startswith('cancel-pair'):
                    _pair['secret'] = None
                    devices.pairing = None
                    write_status()
            if _pair['secret'] and time.time() > _pair['expires']:
                _pair['secret'] = None
                write_status()
            if _pair['secret'] and tunnel['url'] and not os.path.exists(os.path.join(STATE_DIR, 'pair.png')):
                make_pairing()
        except OSError:
            private_dir(CMD_DIR)
        time.sleep(0.5)


def main():
    global devices, chat
    private_dir(STATE_DIR)
    private_dir(CMD_DIR)
    devices = Devices()
    chat = Chat()
    server = Server(('127.0.0.1', PORT), Handler)
    write_status()
    for target in (watcher, commands, publisher):
        threading.Thread(target=target, daemon=True).start()
    if os.environ.get('CLAUDE_ISLAND_NO_TUNNEL') != '1':
        threading.Thread(target=run_tunnel, daemon=True).start()
    else:  # testing on this computer only
        tunnel['url'] = f'http://127.0.0.1:{PORT}'
        write_status()

    def stop(*_):
        if tunnel['proc']:
            tunnel['proc'].terminate()
        try:
            os.unlink(os.path.join(PERMISSION_DIR, '.listening-bridge'))
        except OSError:
            pass
        try:
            os.unlink(os.path.join(STATE_DIR, 'status.json'))
        except OSError:
            pass
        os._exit(0)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    log(f'listening on 127.0.0.1:{PORT}')
    server.serve_forever()


devices = None
chat = None

if __name__ == '__main__':
    main()
