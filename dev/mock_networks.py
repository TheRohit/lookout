"""In-memory Wi-Fi trials. Only public inventory fields survive a request."""
import math
import re
import secrets
import threading
import time
from copy import deepcopy

SECURITY = {'psk2': 'WPA2', 'sae': 'WPA3', 'sae-mixed': 'WPA2/WPA3'}


def validate(a):
    action = a.get('action')
    allowed = {'action', 'id'}
    if action in ('confirm', 'rollback'):
        if not re.fullmatch('[a-fA-F0-9]{32}', a.get('id') if isinstance(a.get('id'), str) else ''):
            return 'invalid_id'
    elif action in ('add', 'rename', 'password', 'enable', 'disable', 'remove', 'options'):
        allowed.add('radio')
        for key in ('radio',) if action == 'add' else ('radio', 'id'):
            if not isinstance(a.get(key), str) or not re.fullmatch('[a-zA-Z0-9_]{1,63}', a[key]):
                return 'invalid_' + key
        if action == 'add':
            allowed.remove('id')
            allowed.add('network')
            if a.get('network') not in ('lan', 'guest'): return 'invalid_network'
            if a['network'] == 'guest' and a.get('isolate') is False: return 'unsupported'
        else:
            allowed.add('expected_ssid')
        if action in ('add', 'rename'): allowed.add('ssid')
        for key in allowed & {'ssid', 'expected_ssid'}:
            s = a.get(key)
            if not isinstance(s, str) or not s or s != s.strip(' ') or re.search(r'[\x00-\x1f\x7f-\x9f\ud800-\udfff]', s) or len(s.encode()) > 32:
                return 'invalid_ssid'
        if action in ('add', 'password'):
            allowed.add('password')
            if not isinstance(a.get('password'), str) or not re.fullmatch('[ -~]{8,63}', a['password']):
                return 'invalid_password'
        if action in ('add', 'options'):
            allowed.update(('security', 'hidden', 'isolate'))
            if 'security' in a and a['security'] not in tuple(SECURITY): return 'unsupported'
            for key in ('hidden', 'isolate'):
                if (action == 'options' or key in a) and not isinstance(a.get(key), bool): return 'invalid_args'
    else:
        return 'invalid_action'
    if a.keys() - allowed: return 'invalid_args'


def inventory(radios, manage):
    networks, candidates = [], []
    for r in radios:
        if r.get('node'): continue
        radio = dict(id=r.get('id'), band=r.get('band'))
        editable = bool(manage and radio['band'] in ('5', '2.4') and r.get('bss'))
        if editable: candidates.append(radio)
        for b in r.get('bss', []):
            segment = b.get('segment') or 'lan'
            networks.append(dict(id=re.sub(r'\W', '_', b['ifname']) if editable else b.get('ifname'),
                                 ifname=b.get('ifname'), radio=radio['id'], band=radio['band'],
                                 ssid=b.get('ssid'), hidden=bool(b.get('hidden')), isolate=segment == 'guest',
                                 enabled=True, up=True, network=segment, editable=editable, removable=False,
                                 can_password=editable, security='WPA2/WPA3' if editable else 'Unknown'))
    if candidates:
        r = candidates[0]
        networks.append(dict(id='office', radio=r['id'], band=r['band'], ssid='Office', hidden=True,
                             enabled=False, up=False, network='lan', security='WPA3', isolate=False,
                             editable=True, can_password=True, removable=False))
    ok = bool(candidates)
    return dict(v=1, networks=networks, radios=candidates, can_manage=ok, lan=ok, guest=ok, sae=ok)


def apply(doc, a, caller_ifname=None):
    action = a['action']
    radio = next((r for r in doc['radios'] if r['id'] == a['radio']), None)
    if not radio: return 'unsupported'
    rows = doc['networks']
    target = next((n for n in rows if n['id'] == a.get('id')), None)
    others = [n for n in rows if n is not target]
    if any(n['radio'] == a['radio'] and n['ssid'] in (a.get('ssid'), a.get('expected_ssid')) for n in others):
        return 'duplicate'
    if action == 'add':
        rows.append(dict(id='lookout_' + secrets.token_hex(6), radio=a['radio'], band=radio['band'],
                         ssid=a['ssid'], network=a['network'], hidden=a.get('hidden', False),
                         isolate=a['network'] == 'guest' or a.get('isolate', False), security=SECURITY[a.get('security', 'psk2')],
                         enabled=True, up=True, editable=True, can_password=True, removable=True))
        return
    if not target or target['radio'] != a['radio'] or target['ssid'] != a['expected_ssid']: return 'stale'
    if not target['editable'] or (not target['enabled'] and action not in ('remove', 'enable')): return 'unsupported'
    if action in ('disable', 'remove') and target['enabled'] and caller_ifname and target.get('ifname') == caller_ifname: return 'connected'
    if action == 'remove' and not target['removable']: return 'unsupported'
    if action in ('remove', 'disable') and target['enabled'] and not any(n['up'] for n in others):
        return 'last_network'
    if action == 'remove': rows.remove(target)
    elif action in ('enable', 'disable'):
        if target['enabled'] == (action == 'enable'): return 'stale'
        target['enabled'] = target['up'] = action == 'enable'
    elif action == 'rename':
        if target['ssid'] == a['ssid']: return 'unchanged'
        target['ssid'] = a['ssid']
    elif action == 'options':
        if target['network'] == 'guest' and not a['isolate']: return 'unsupported'
        options = dict(hidden=a['hidden'], isolate=a['isolate'])
        if 'security' in a: options['security'] = SECURITY[a['security']]
        if options.items() <= target.items(): return 'unchanged'
        target.update(options)
    # Password-only changes still restart Wi-Fi, but have no public fields.


class Inventory:
    def __init__(self, clock=time.monotonic):
        self.clock = clock
        self.lock = threading.Lock()
        self.saved = self.trial = None

    def request(self, radios, manage, body=None, caller_ifname=None):
        with self.lock:
            now = self.clock()
            if self.saved is None or not self.saved['can_manage']:
                self.saved = inventory(radios, manage)
            pending = None
            if self.trial:
                token, start, proposed, summary = self.trial
                elapsed = now - start
                if elapsed >= 90: self.trial = None
                else: pending = dict(summary, id=token, remaining_s=math.ceil(90 - elapsed), ready=elapsed >= 3)
            if body is None:
                if pending: return 200, proposed | {'pending_change': pending}
                return 200, self.saved
            error = validate(body)
            if error: return 400, {'error': error}
            if not self.saved['can_manage']: return 400, {'error': 'unsupported'}
            if body['action'] in ('confirm', 'rollback'):
                if not pending or pending['id'] != body['id']: return 400, {'error': 'expired'}
                if body['action'] == 'confirm':
                    if not pending['ready']: return 400, {'error': 'not_ready'}
                    self.saved = proposed
                self.trial = None
                return 200, {'ok': True}
            if pending: return 400, {'error': 'busy'}
            proposed = deepcopy(self.saved)
            error = apply(proposed, body, caller_ifname)
            if error: return 400, {'error': error}
            token = secrets.token_hex(16)
            radio = next(r for r in proposed['radios'] if r['id'] == body['radio'])
            summary = dict(action=body['action'], radio=radio['id'], band=radio['band'],
                           target=body.get('id') or proposed['networks'][-1]['id'],
                           ssid=body.get('ssid') or body.get('expected_ssid'))
            self.trial = token, now, proposed, summary
            return 200, dict(ok=True, pending_change=dict(summary, id=token, remaining_s=90, ready=False))
