"""In-process filtering tests; no HTTP server, DNS or upstream needed."""
import unittest
from unittest.mock import patch

import mock_filtering as filtering


class Filtering(unittest.TestCase):
    def setUp(self):
        filtering.reset()
        self.managed = True

    def call(self, action='status', **fields):
        code, body = filtering.request(dict(fields, action=action), self.managed, not self.managed)
        self.assertEqual(code, 200 if body.get('ok') else 400)
        return body

    def write(self, action, **fields):
        return self.call(action, rev=self.call()['rev'], **fields)

    def test_permission(self):
        self.assertEqual(filtering.request({'action': 'status'}, False, False),
                         (400, {'error': 'adguard_unsupported'}))
        self.assertTrue(self.call()['editable'])
        self.assertFalse(filtering.editable())
        self.assertEqual(self.write('permission', enabled=False)['error'], 'adguard_unsupported')
        self.managed = False
        self.assertFalse(self.call()['editable'])
        self.assertEqual(self.write('rules', rules=[])['error'], 'adguard_readonly')
        grant = self.write('permission', enabled=True)
        self.assertTrue(grant['permission_saved'] and grant['editable'] and filtering.editable())
        self.assertFalse(grant['managed'])
        self.assertEqual(self.write('rules', rules=[])['rules'], [])
        self.assertFalse(self.call('permission', rev=grant['grant_rev'], enabled=False)['editable'])
        self.write('permission', enabled=True)
        filtering.reset()
        self.assertFalse(filtering.editable())
        self.assertEqual(self.call('rules', rev=grant['rev'], rules=[])['error'], 'adguard_stale')

    def test_pause(self):
        with patch.object(filtering.time, 'time', return_value=1000) as clock:
            old = self.call()
            self.assertRegex(old['rev'], '^[a-f0-9]{64}$')
            self.assertEqual(self.call('protection', enabled=False)['error'], 'adguard_invalid')
            for enabled, minutes in [(True, 5), (False, 6), (False, None), (0, 30)]:
                result = self.write('protection', enabled=enabled, minutes=minutes)
                self.assertEqual(result, {'error': 'adguard_invalid'})
            self.assertEqual(old, self.call())
            paused = self.write('protection', enabled=False, minutes=5)
            self.assertEqual(paused['paused_until'], 1300)
            self.assertFalse(paused['protection'])
            self.assertEqual(self.call('rules', rev=old['rev'], rules=[])['error'], 'adguard_stale')
            clock.return_value = 1300
            self.assertTrue(self.call()['protection'])
            self.assertNotIn('paused_until', self.call())

    def test_lists(self):
        before = self.call()
        args = dict(name='Ads', url='https://adguardteam.github.io/HostlistsRegistry/assets/filter_2.txt', allow=False)
        self.assertEqual(self.write('add', **dict(args, allow=True))['error'], 'adguard_private')
        self.assertEqual(self.write('refresh', allow=True)['error'], 'adguard_private')
        self.assertEqual(self.write('toggle', id='b2', enabled=True)['error'], 'adguard_private')
        with patch('socket.getaddrinfo', side_effect=AssertionError):
            added = self.write('add', **args)
        self.assertNotIn('filter_2.txt', repr((added, filtering._state)))
        row = added['lists'][-1]
        self.assertTrue(not row['allow'] and row['enabled'])
        self.assertEqual(self.write('add', **args)['error'], 'adguard_duplicate')
        self.assertFalse(self.write('toggle', id=row['id'], enabled=False)['lists'][-1]['enabled'])
        refreshed = self.write('refresh', allow=False)
        self.assertEqual(refreshed['updated'], 1)
        self.assertTrue(refreshed['updates_confirmed'])
        self.assertEqual(refreshed['lists'][1], before['lists'][1])
        self.assertEqual(self.write('remove', id=row['id'])['lists'], refreshed['lists'][:-1])
        self.assertEqual(self.write('remove', id=row['id'])['error'], 'adguard_invalid')
        self.assertTrue(self.write('add', **args)['ok'])

    def test_invalid_lists(self):
        before = self.call()
        for url in ('https://lists.example.org/path.txt', 'http://lists.example.org', 'https://user:secret@example.org',
                    'https://example.org/?secret', 'https://example.org/#secret',
                    'https://127.0.0.1', 'https://[::1]', 'https://router.lan',
                    'https://localhost', 'https://example.org\n', None):
            result = self.write('add', name='Test', url=url, allow=False)
            self.assertIn(result['error'], ('adguard_invalid', 'adguard_private'))
            self.assertNotIn('secret', repr((result, filtering._state)))
        self.assertEqual(self.call(), before)

    def test_rules(self):
        keep = ['! Comment', '||test.org^$important', '||sub.test.org^', '']
        self.write('rules', rules=keep + ['@@||test.org^', '||test.org^'])
        for mode, suffix in [('block', ['||test.org^']), ('allow', ['@@||test.org^']), ('clear', [])]:
            self.assertEqual(self.write('domain', domain='Test.org', mode=mode)['rules'], keep + suffix)
        self.assertEqual(self.write('domain', domain='bad/test.org', mode='clear')['error'], 'adguard_invalid')
        for rules in [['é' * 4097], [''] * 257, ['a\nb'], [False], {}]:
            self.assertEqual(self.write('rules', rules=rules)['error'], 'adguard_invalid')
        self.assertEqual(self.call()['rules'], keep)
        self.assertTrue(self.write('rules', rules=['é' * 4096])['ok'])
        self.assertEqual(self.write('domain', domain='test.org', mode='allow')['error'], 'adguard_invalid')

    def policy(self, **fields):
        args = dict(inherit=False, filtering=True, parental=True, safe_search=True,
                    safe_browsing=True, inherit_services=False, blocked=['youtube'], dns='inherit')
        args.update(fields)
        return self.call('policy', rev=self.call('policies').get('rev', 'a' * 64), **args)

    def test_policies(self):
        self.assertNotIn('devices', self.call())
        doc = self.call('policies')
        self.assertTrue(doc['managed'] and doc['skipped'])
        self.assertIn('youtube', [s['id'] for s in doc['services']])
        mac = next(d for d in doc['devices'] if d['kind'] == 'mac')
        self.assertFalse(mac['configured'])
        key = mac['key']
        self.assertRegex(key, '^[0-9a-f]{64}$')
        filtering_rev = self.call()['rev']
        saved = self.policy(key=key, dns='google_doh')
        self.assertEqual(filtering_rev, self.call()['rev'])
        self.assertEqual(saved, self.call('policies'))
        row = next(d for d in saved['devices'] if d['key'] == key)
        self.assertTrue(row['configured'] and row['parental'])
        self.assertEqual(row['dns'], 'google_doh')
        self.assertEqual(self.call('policy', rev=doc['rev'], key=key)['error'], 'adguard_stale')
        reset = self.policy(key=key, inherit=True, parental=False, inherit_services=True, blocked=[])
        self.assertIn(dict(row, inherit=True, inherit_services=True, dns='inherit'), reset['devices'])

    def test_client_ids(self):
        for identifier in ('a', 'a' * 63, 'phone-2'):
            row = self.policy(client_id=identifier)['devices'][-1]
            self.assertEqual((row['name'], row['identifier'], row['kind']), (identifier, identifier, 'client_id'))
            self.assertEqual(self.policy(client_id=identifier)['error'], 'adguard_duplicate')
        before = self.call('policies')
        for identifier in ('', 'a' * 64, 'A', '-a', 'a-', '1a', 'a.b', '192.168.1.1',
                           '02:00:00:00:00:21', 'a\n', None):
            self.assertEqual(self.policy(client_id=identifier)['error'], 'adguard_invalid')
        key = before['devices'][0]['key']
        for args in ({}, dict(key='0' * 64), dict(key=key, client_id='b'), dict(key=key, mac='any')):
            self.assertEqual(self.policy(**args)['error'], 'adguard_invalid')
        for args in (dict(inherit=1), dict(filtering=None), dict(blocked={}), dict(blocked=[{}]),
                     dict(blocked=['unknown']), dict(blocked=['youtube'] * 65), dict(dns='https://example.org')):
            self.assertEqual(self.policy(key=key, **args)['error'], 'adguard_invalid')
        custom = next(d for d in before['devices'] if d['dns'] == 'custom')
        self.assertEqual(self.policy(key=custom['key'])['error'], 'adguard_unsupported')
        self.assertEqual(before, self.call('policies'))
        self.assertTrue(self.policy(key=custom['key'], dns='custom')['ok'])

    def test_external_policies(self):
        self.managed = False
        self.assertEqual(self.call('policies')['error'], 'adguard_readonly')
        self.assertEqual(self.policy(client_id='new')['error'], 'adguard_readonly')
        self.write('permission', enabled=True)
        doc = self.call('policies')
        self.assertFalse(doc['managed'])
        key = doc['devices'][0]['key']
        self.assertEqual(self.policy(key=key, dns='adguard_doq')['error'], 'adguard_readonly')
        self.assertEqual(self.policy(client_id='new', dns='cloudflare_doh')['error'], 'adguard_readonly')
        self.assertTrue(self.policy(key=key)['devices'][0]['parental'])
        filtering.relink()
        self.assertEqual(self.call('policies')['error'], 'adguard_readonly')

    def test_queries(self):
        self.managed = False
        self.assertEqual(self.call('queries')['error'], 'adguard_readonly')
        self.assertTrue(self.write('permission', enabled=True)['permission_saved'])
        before = self.call()
        self.assertNotIn('queries', before)
        self.assertEqual(len(self.call('queries')['queries']), 50)
        rows = self.call('queries', search='ADS.')['queries']
        self.assertTrue(rows and all(r['blocked'] and r['domain'].startswith('ads.') for r in rows))
        self.assertEqual(self.call('queries', search='no matches')['queries'], [])
        self.assertEqual(self.call(), before)


if __name__ == '__main__':
    unittest.main()
