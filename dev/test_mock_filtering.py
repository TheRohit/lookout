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
        self.assertTrue(grant['editable'] and filtering.editable())
        self.assertFalse(grant['managed'])
        self.assertEqual(self.write('rules', rules=[])['rules'], [])
        self.assertFalse(self.write('permission', enabled=False)['editable'])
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
        args = dict(name='Exceptions', url='https://lists.example.org/path.txt', allow=True)
        with patch('socket.getaddrinfo', side_effect=AssertionError):
            added = self.write('add', **args)
        self.assertNotIn('path.txt', repr((added, filtering._state)))
        row = added['lists'][-1]
        self.assertTrue(row['allow'] and row['enabled'])
        self.assertEqual(self.write('add', **args)['error'], 'adguard_duplicate')
        self.assertFalse(self.write('toggle', id=row['id'], enabled=False)['lists'][-1]['enabled'])
        refreshed = self.write('refresh', allow=True)
        self.assertEqual(refreshed['updated'], 1)
        self.assertEqual(refreshed['lists'][0], before['lists'][0])
        self.assertEqual(self.write('remove', id=row['id'])['lists'], refreshed['lists'][:-1])
        self.assertEqual(self.write('remove', id=row['id'])['error'], 'adguard_invalid')
        self.assertTrue(self.write('add', **args)['ok'])

    def test_invalid_lists(self):
        before = self.call()
        for url in ('http://lists.example.org', 'https://user:secret@example.org',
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

    def test_queries(self):
        self.managed = False
        self.assertEqual(self.call('queries')['error'], 'adguard_readonly')
        before = self.write('permission', enabled=True)
        self.assertNotIn('queries', before)
        self.assertEqual(len(self.call('queries')['queries']), 50)
        rows = self.call('queries', search='ADS.')['queries']
        self.assertTrue(rows and all(r['blocked'] and r['domain'].startswith('ads.') for r in rows))
        self.assertEqual(self.call('queries', search='no matches')['queries'], [])
        self.assertEqual(self.call(), before)


if __name__ == '__main__':
    unittest.main()
