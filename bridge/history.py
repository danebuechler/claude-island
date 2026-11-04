"""
Claude Code's past chats on this computer (~/.claude/projects), for the
phone's chat list: titles and folders for the list, and the last messages
of one chat to pick it up again.

Transcripts can be large, so each file is read once and then only its new
lines, and only the few kinds of line the list needs are parsed.
"""
import json
import os
import re
import threading
import time
from datetime import datetime

PROJECTS = os.path.join(os.path.expanduser('~'), '.claude', 'projects')
SID = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
ACTIVE_S = 120          # written to this recently: open somewhere right now
TAIL = 8 * 1024 * 1024  # a chat's messages are read from at most its last 8 MB

_cache = {}
_lock = threading.Lock()


def _text(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return '\n'.join(b.get('text') or '' for b in content if isinstance(b, dict) and b.get('type') == 'text')
    return ''


def _said(o):
    """What the person typed, or '' for tool results, hook notes and commands."""
    if o.get('isMeta') or o.get('isSidechain') or o.get('isCompactSummary') or o.get('toolUseResult') is not None:
        return ''
    t = _text((o.get('message') or {}).get('content')).strip()
    return '' if t.startswith('<') else t


def _epoch(stamp):
    try:
        return int(datetime.fromisoformat(str(stamp).replace('Z', '+00:00')).timestamp())
    except ValueError:
        return 0


def _scan(path):
    st = os.stat(path)
    info = _cache.get(path)
    if info and info['size'] == st.st_size and info['mtime'] == st.st_mtime:
        return info
    if not info or st.st_size < info['offset']:
        info = {'offset': 0, 'custom': None, 'ai': None, 'first': None, 'cwd': None, 'turns': 0}
    with open(path, 'rb') as f:
        f.seek(info['offset'])
        for line in f:
            if not line.endswith(b'\n'):
                break  # still being written
            info['offset'] += len(line)
            if b'"custom-title"' in line or b'"ai-title"' in line:
                try:
                    o = json.loads(line)
                except ValueError:
                    continue
                if o.get('type') == 'custom-title':
                    info['custom'] = o.get('customTitle') or info['custom']
                elif o.get('type') == 'ai-title':
                    info['ai'] = o.get('aiTitle') or info['ai']
            elif b'"type":"user"' in line and b'"toolUseResult"' not in line:
                try:
                    o = json.loads(line)
                except ValueError:
                    continue
                said = _said(o)
                if said:
                    info['turns'] += 1
                    info['first'] = info['first'] or said[:200]
                    info['cwd'] = info['cwd'] or o.get('cwd')
    info['size'], info['mtime'] = st.st_size, st.st_mtime
    _cache[path] = info
    return info


def _place(cwd, work_dir):
    home = os.path.expanduser('~')
    if not cwd:
        return ''
    if work_dir and os.path.realpath(cwd) == os.path.realpath(work_dir):
        return 'Phone'
    if os.sep + os.path.join('.config', 'Claude', 'scratch') in cwd:
        return 'Claude app'
    if cwd == home:
        return '~'
    return os.path.basename(cwd.rstrip(os.sep))


def _files():
    try:
        dirs = os.listdir(PROJECTS)
    except OSError:
        return
    for d in dirs:
        try:
            names = os.listdir(os.path.join(PROJECTS, d))
        except OSError:
            continue
        for n in names:
            if n.endswith('.jsonl') and SID.match(n[:-6]):
                yield n[:-6], os.path.join(PROJECTS, d, n)


def chats(query='', work_dir=None, limit=300):
    """Every chat with something typed in it, newest first."""
    query = query.strip().lower()
    now = time.time()
    out = []
    with _lock:
        for sid, path in _files():
            try:
                info = _scan(path)
            except OSError:
                continue
            if not info['first']:
                continue
            title = info['custom'] or info['ai'] or info['first'].split('\n')[0][:80]
            place = _place(info['cwd'], work_dir)
            if query and query not in f"{title}\n{info['first']}\n{place}".lower():
                continue
            out.append({'id': sid, 'title': title, 'place': place, 'updated': int(info['mtime']),
                        'active': now - info['mtime'] < ACTIVE_S, 'turns': info['turns']})
    out.sort(key=lambda c: -c['updated'])
    return out[:limit]


def find(sid):
    """(path, info) for a chat id, or None."""
    if not SID.match(sid or ''):
        return None
    for s, path in _files():
        if s == sid:
            with _lock:
                try:
                    return path, _scan(path)
                except OSError:
                    return None
    return None


def messages(path, limit=80):
    """The chat's last messages: what was typed, and Claude's written replies (not its tool calls)."""
    out = []
    with open(path, 'rb') as f:
        size = os.fstat(f.fileno()).st_size
        if size > TAIL:
            f.seek(size - TAIL)
            f.readline()  # skip the partial line
        for line in f:
            if b'"type":"user"' in line:
                if b'"toolUseResult"' in line:
                    continue
                try:
                    o = json.loads(line)
                except ValueError:
                    continue
                said = _said(o)
                if said:
                    out.append({'role': 'user', 'text': said[:8000], 'time': _epoch(o.get('timestamp'))})
            elif b'"type":"assistant"' in line:
                try:
                    o = json.loads(line)
                except ValueError:
                    continue
                if o.get('isSidechain'):
                    continue
                t = _text((o.get('message') or {}).get('content')).strip()
                if not t:
                    continue
                if out and out[-1]['role'] == 'claude':
                    out[-1]['text'] = (out[-1]['text'] + '\n\n' + t)[-8000:]
                else:
                    out.append({'role': 'claude', 'text': t[-8000:], 'error': bool(o.get('isApiErrorMessage')),
                                'time': _epoch(o.get('timestamp'))})
    return out[-limit:]
