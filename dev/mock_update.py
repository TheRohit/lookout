"""Updates for dev/mock.py: op=update and op=update_check, as router/api.lua answers them from
lib/lookout/update.lua (view(), check()). The notes come from the repository's CHANGELOG.md, parsed
the way update.parse() does it.

  mode   'ok' (default): up to date, checked 3 h ago        'available': the third-newest release
         installed, the newest out (two releases of notes)  'error': the download site did not answer
         'updated': just updated (what changed: the notes of the release now installed)
         'never': not checked yet (--empty)                  'off': automatic checks off, never checked
         'dev': a development copy"""
import os, re, time
HERE = os.path.dirname(os.path.abspath(__file__))
LINK = 'https://github.com/TheRohit/lookout/releases'
COMMAND = 'wget -qO- https://lookout.rohitm.dev/install.sh | sh'
RELEASES, ITEMS, CHARS = 6, 12, 400
MODES = ('ok', 'available', 'error', 'updated', 'never', 'off', 'dev')
S = {'mode': 'ok', 'checked': 0, 'tried': 0, 'auto': True}

def clean(s):
    s = re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', s)
    s = re.sub(r'\s+', ' ', s).strip()
    return s if len(s) <= CHARS else s[:CHARS - 3].rstrip() + '…'

def parse(text, current=None, latest=None):
    """update.parse(): the releases newer than current, up to latest, newest first; and how many more"""
    def key(v): return tuple(int(x) for x in v.split('.'))
    out, more, r, sec, buf, kind = [], 0, None, None, None, None
    def flush():
        nonlocal buf
        if buf is None: return
        s = clean(' '.join(buf)); buf = None
        if not s or r is None or sec is None or sec.get('skip'): return
        if kind == 'li':
            r['n'] += 1
            if r['n'] > ITEMS: r['more'] = r.get('more', 0) + 1; return
            sec['items'].append(s)
        elif 'h' not in sec and not sec['items'] and 'intro' not in r: r['intro'] = s
        elif 'h' in sec and not sec['items'] and 'p' not in sec: sec['p'] = s
    def close():
        nonlocal r, sec, more
        flush()
        if r is None: return
        r['sections'] = [{k: v for k, v in x.items() if k != 'skip'} for x in r['sections'] if not x.get('skip') and (x['items'] or 'p' in x)]
        del r['n']
        if len(out) < RELEASES: out.append(r)
        else: more += 1
        r = sec = None
    for line in text.split('\n'):
        line = line.rstrip('\r')
        m = re.match(r'^## v?(\d+\.\d+\.\d+):?\s*(.*?)\s*$', line)
        if m:
            close()
            v = m.group(1)
            if (not current or key(v) > key(current)) and (not latest or key(v) <= key(latest)):
                sec = {'items': []}
                r = {'version': v, 'sections': [sec], 'n': 0}
                if m.group(2): r['title'] = clean(m.group(2))
        elif re.match(r'^##?\s', line): close()
        elif r is not None:
            h = re.match(r'^###\s+(.*?)\s*$', line); li = re.match(r'^\s?[-*]\s+(.*)$', line)
            if h:
                flush(); sec = {'h': clean(h.group(1)), 'items': [], 'skip': h.group(1).lower() == 'development'}; r['sections'].append(sec)
            elif li: flush(); buf, kind = [li.group(1)], 'li'
            elif not line.strip(): flush()
            elif buf is not None and ((kind == 'li' and line.startswith('  ')) or kind == 'p'): buf.append(line)
            else: flush(); buf, kind = [line], 'p'
    close()
    return out, more

def versions():
    return re.findall(r'^## (\d+\.\d+\.\d+)', open(os.path.join(HERE, '..', 'CHANGELOG.md'), encoding='utf-8').read(), re.M)

def reset(mode):
    if mode not in MODES: raise SystemExit('mock.py: --update is ' + '|'.join(MODES))
    now = int(time.time())
    S.clear(); S.update({'mode': mode, 'auto': mode != 'off', 'tried': 0, 'checked': 0})
    if mode in ('ok', 'available', 'updated'): S['tried'] = S['checked'] = now - 3 * 3600
    if mode == 'error': S['tried'] = now - 2 * 3600; S['checked'] = 0

def view():
    v = versions(); text = open(os.path.join(HERE, '..', 'CHANGELOG.md'), encoding='utf-8').read()
    mode = S['mode']
    cur = v[2] if mode == 'available' else v[0]
    o = {'v': 1, 'current': 'dev' if mode == 'dev' else cur, 'auto': S['auto'], 'newer': False, 'notes': [], 'more': 0, 'command': COMMAND, 'link': LINK}
    if mode == 'dev': o['status'] = 'dev'; return o
    o['status'] = 'error' if mode == 'error' else 'never' if mode in ('never', 'off') else 'ok'
    if S['tried']: o['tried'] = S['tried']
    if S['checked']: o['checked'] = S['checked']
    if mode == 'error': o['error'] = 'unreachable'
    if o['status'] == 'ok':
        o['latest'] = v[0]
        if mode == 'available':
            o['newer'] = True; o['link'] = f'{LINK}/tag/v{v[0]}'
            o['notes'], o['more'] = parse(text, cur, v[0])
        if mode == 'updated':
            o['was'] = {'from': v[1], 'notes': parse(text, v[1], v[0])[0]}
    return o

def check():
    """POST update_check: the CLI asks the download site (a second here)"""
    time.sleep(1)
    now = int(time.time())
    S['tried'] = now
    if S['mode'] in ('never', 'off'): S['mode'] = 'ok'
    if S['mode'] != 'error': S['checked'] = now
    return 200, view()
