"""In-memory filtering fixture. Never resolve or fetch a submitted list."""
import hashlib
import re
import secrets
import threading
import time
from copy import deepcopy

_lock = threading.Lock()
_catalog = {f'https://adguardteam.github.io/HostlistsRegistry/assets/filter_{i}.txt' for i in (1, 2)}
_state = {}
_filters = {'filtering', 'parental', 'safe_search', 'safe_browsing'}
_services = {'youtube': 'YouTube', 'discord': 'Discord', 'tiktok': 'TikTok', 'facebook': 'Facebook',
             'netflix': 'Netflix', 'instagram': 'Instagram', 'reddit': 'Reddit', 'twitch': 'Twitch',
             'spotify': 'Spotify', 'snapchat': 'Snapchat', 'whatsapp': 'WhatsApp', 'telegram': 'Telegram',
             'pinterest': 'Pinterest', 'roblox': 'Roblox'}
_fields = {
    'policy': _filters | {'key', 'client_id', 'inherit', 'inherit_services', 'blocked', 'dns'},
    'permission': {'enabled'}, 'protection': {'enabled', 'minutes'},
    'refresh': {'allow'}, 'add': {'name', 'url', 'allow'},
    'toggle': {'id', 'enabled'}, 'remove': {'id'},
    'domain': {'domain', 'mode'}, 'rules': {'rules'},
}


def _device(identifier, name, kind='client_id', configured=True):
    return dict(key=secrets.token_hex(32), identifier=identifier, name=name, kind=kind,
                configured=configured, inherit=True, filtering=True, parental=False,
                safe_search=False, safe_browsing=False, inherit_services=True, blocked=[], dns='inherit')


def reset():
    with _lock:
        updated = int(time.time()) - 10800
        _state.clear()
        _state.update(grant=False, rev=secrets.token_hex(32), policy_rev=secrets.token_hex(32), protection=True, until=0,
                      devices=[dict(_device('tablet', 'Family tablet'), inherit=False, safe_search=True,
                                    inherit_services=False, blocked=['tiktok']),
                               _device('d6:49:3c:9d:5c:34', 'Kitchen iPad', 'mac', False),
                               dict(_device('office', 'Office'), dns='custom')],
                      rules=['! Local exceptions', '@@||news.example.org^', '||ads.example.org^'],
                      lists=[dict(id=hashlib.sha256(min(_catalog).encode()).hexdigest(), name='AdGuard DNS filter', enabled=True,
                                  can_refresh=True, can_toggle=True,
                                  allow=False, count=202849, updated=updated),
                             dict(id='b2', name='Tracking domains', enabled=False,
                                  can_refresh=False, can_toggle=False, allow=False, count=13420, updated=updated),
                             dict(id='a1', name='Work exceptions', enabled=True,
                                  can_refresh=False, can_toggle=False, allow=True, count=34, updated=updated)])


reset()


def relink():
    """Permission belongs to the link, not to the upstream filtering state."""
    with _lock:
        _state.update(grant=False, rev=secrets.token_hex(32), policy_rev=secrets.token_hex(32))


def editable():
    with _lock:
        return _state['grant']


def _error(reason='invalid'):
    return 400, {'error': 'adguard_' + reason}


def _status(managed):
    s = _state
    body = dict(ok=True, managed=managed, editable=managed or s['grant'], rev=s['rev'],
                protection=s['protection'], filtering=True, lists=deepcopy(s['lists']),
                rules=s['rules'][:] if managed or s['grant'] else [], rules_locked=not (managed or s['grant']))
    if s['grant'] and not managed: body['grant_rev'] = s['grant_rev']
    if s['until']:
        body['paused_until'] = s['until']
    return 200, body


def _text(value, limit):
    return (isinstance(value, str) and value.isprintable() and len(value) <= limit
            and len(value.encode()) <= limit)


def _domain(name):
    return (_text(name, 253) and '.' in name and not name.split('.')[-1].isdigit()
            and all(re.fullmatch('[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?', label)
                    for label in name.split('.')))


def _add(a, now):
    name, url = a.get('name'), a.get('url')
    if not _text(name, 128) or not name.strip() or '://' in name or not _text(url, 2048):
        return _error()
    if a['allow'] or url not in _catalog:
        return _error('private')
    # Only the opaque fingerprint survives this request, including for duplicate checks.
    key = hashlib.sha256(url.encode()).hexdigest()
    if any(row['id'] == key for row in _state['lists']):
        return _error('duplicate')
    _state['lists'].append(dict(id=key, name=name.strip(), enabled=True,
                                can_refresh=True, can_toggle=True, allow=False, count=128, updated=now))


def _queries(search, now):
    if not _text(search, 253):
        return _error()
    domains = ('news.example.org', 'ads.example.org', 'cdn.example.net',
               'metrics.example.com', 'mail.example.net', 'updates.example.org')
    rules = {r.lower() for r in _state['rules']}
    rows = []
    for i in range(50):
        domain = domains[i % len(domains)]
        client = '192.168.1.' + str(10 + i % 5)
        if search.lower() in domain:
            rule = '||' + domain + '^'
            blocked = rule in rules or domain.startswith(('ads.', 'metrics.'))
            rows.append(dict(ts=now - i * 7, domain=domain, client=client,
                             blocked=_state['protection'] and blocked and '@@' + rule not in rules))
    return 200, dict(ok=True, queries=rows)


def _policies(managed):
    return 200, dict(ok=True, managed=managed, rev=_state['policy_rev'], skipped=2,
                     services=[dict(id=k, name=v) for k, v in _services.items()],
                     devices=deepcopy(_state['devices']))


def _policy(a, managed):
    devices = _state['devices']
    if ('key' in a) == ('client_id' in a):
        return _error()
    if 'key' in a:
        row = next((d for d in devices if d['key'] == a['key']), None)
        if not row:
            return _error()
    else:
        identifier = a['client_id']
        if not isinstance(identifier, str) or not re.fullmatch('[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?', identifier):
            return _error()
        if any(identifier in (d['identifier'], d['name'].lower()) for d in devices):
            return _error('duplicate')
        row = _device(identifier, identifier)

    blocked, dns = a.get('blocked'), a.get('dns')
    if (not isinstance(blocked, list) or len(blocked) > 64
            or not all(isinstance(v, str) and v in _services for v in blocked)
            or len(set(blocked)) != len(blocked)
            or dns not in ('inherit', 'cloudflare_doh', 'google_doh', 'adguard_doq', 'custom')):
        return _error()
    if dns != row['dns'] and (not managed or 'custom' in (dns, row['dns'])):
        return _error('unsupported' if managed else 'readonly')

    row.update(configured=True, inherit=a['inherit'], inherit_services=a['inherit_services'], dns=dns)
    if not row['inherit']:
        row.update({field: a[field] for field in _filters})
    if not row['inherit_services']:
        row['blocked'] = blocked[:]
    if 'client_id' in a:
        devices.append(row)


def request(args, managed, connected):
    with _lock:
        return _request(args, bool(managed), connected, int(time.time()))


def _request(a, managed, connected, now):
    if not managed and not connected:
        return _error('unsupported')
    if not isinstance(a, dict) or not isinstance(a.get('action'), str):
        return _error()
    s = _state
    if s['until'] and s['until'] <= now:
        s.update(until=0, protection=True, rev=secrets.token_hex(32))
    action = a['action']
    if action == 'status' and len(a) == 1:
        return _status(managed)
    if action == 'policies' and len(a) == 1:
        return _policies(managed) if managed or s['grant'] else _error('readonly')
    if action == 'queries' and not a.keys() - {'action', 'search'}:
        if not (managed or s['grant']): return _error('readonly')
        return _queries(a.get('search', ''), now)
    if action not in _fields or a.keys() - {'action', 'rev'} - _fields[action]:
        return _error()
    if not isinstance(a.get('rev'), str) or not re.fullmatch('[0-9a-f]{64}', a['rev']):
        return _error()
    if action == 'policy' and not (managed or s['grant']):
        return _error('readonly')
    if action == 'permission' and not managed and a.get('enabled') is False:
        if not s['grant'] or a['rev'] != s.get('grant_rev'): return _error('stale')
        s.update(grant=False, rev=secrets.token_hex(32), policy_rev=secrets.token_hex(32))
        return 200, dict(ok=True, editable=False, permission_saved=True, revoked=True)
    if a['rev'] != s['policy_rev' if action == 'policy' else 'rev']:
        return _error('stale')
    if action != 'permission' and not (managed or s['grant']):
        return _error('readonly')
    for field in _fields[action] & (_filters | {'enabled', 'allow', 'inherit', 'inherit_services'}):
        if not isinstance(a.get(field), bool):
            return _error()

    if action == 'permission':
        if managed:
            return _error('unsupported')
        s['grant'] = a['enabled']
        s['grant_rev'] = secrets.token_hex(32)
    elif action == 'policy':
        error = _policy(a, managed)
        if error:
            return error
    elif action == 'protection':
        minutes = a.get('minutes', 0)
        if 'minutes' in a and (a['enabled'] or type(minutes) is not int or minutes not in (5, 30, 60)):
            return _error()
        s.update(protection=a['enabled'], until=now + minutes * 60 if minutes else 0)
    elif action == 'refresh':
        rows = [r for r in s['lists'] if r['allow'] == a['allow'] and r['enabled']]
        if any(not row['can_refresh'] for row in rows):
            return _error('private')
        for row in rows:
            row['updated'] = now
    elif action == 'add':
        error = _add(a, now)
        if error:
            return error
    elif action in ('toggle', 'remove'):
        row = next((r for r in s['lists'] if r['id'] == a.get('id')), None)
        if not row:
            return _error()
        if action == 'remove':
            s['lists'].remove(row)
        elif row['can_toggle']:
            row['enabled'] = a['enabled']
        else:
            return _error('private')
    else:
        rules = a.get('rules')
        if action == 'domain':
            domain, mode = a.get('domain'), a.get('mode')
            if not _domain(domain) or mode not in ('block', 'allow', 'clear'):
                return _error()
            block = '||' + domain.lower() + '^'
            rules = [r for r in s['rules'] if r.lower() not in (block, '@@' + block)]
            if mode != 'clear':
                rules.append(('@@' if mode == 'allow' else '') + block)
        if (not isinstance(rules, list) or len(rules) > 256
                or not all(_text(r, 8192) for r in rules) or len('\n'.join(rules).encode()) > 8192):
            return _error()
        s['rules'] = rules[:]
    if action in ('policy', 'permission'):
        s['policy_rev'] = secrets.token_hex(32)
    if action == 'policy':
        return _policies(managed)
    s['rev'] = secrets.token_hex(32)
    code, body = _status(managed)
    if action == 'permission':
        body['permission_saved'] = True
    if action == 'refresh':
        body.update(updated=len(rows), updates_confirmed=bool(rows))
    return code, body
