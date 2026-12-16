"""Exercise DNS writes and the queued result through the mock API without a socket."""
import io
import json
import unittest

import mock
import mock_spool


def request(op, body=None, auth=True):
    handler = object.__new__(mock.H)
    handler.path = '/api/x?op=' + op
    data = json.dumps(body).encode()
    handler.rfile = io.BytesIO(data)
    handler.headers = {'Content-Length': str(len(data)), 'Content-Type': 'application/json'}
    if auth: handler.headers['Cookie'] = 'lookout_key=' + mock.KEY
    handler.j = lambda status, reply: (status, reply)
    return handler.route('GET' if body is None else 'POST')


class DNS(unittest.TestCase):
    def setUp(self):
        mock.configure(['--device', 'generic'])
        mock_spool.RESULTS.clear()

    def test_initial_provider(self):
        self.assertEqual(mock.upstream(), {'provider':'isp','editable':True,'encrypted':True})
        self.change('nextdns', profile='123abc')
        for argv in ([], ['--device=generic', '--adguard-mine'], ['--device=generic', '--adguard']):
            mock.configure(argv)
            self.assertEqual(mock.DNS_UP, {'provider':'cloudflare'})

    def change(self, provider, **args):
        status, reply = request('dns_provider', dict(provider=provider, **args))
        self.assertEqual(status, 202)
        self.assertEqual(set(reply), {'queued'})
        return request('result&id=' + reply['queued'])

    def test_install_restore(self):
        self.assertEqual(self.change('isp'), (200, {'ok': True, 'provider': 'isp'}))
        for provider in mock_spool.DNS_PROXY:
            args = {'nextdns': {'profile': 'aBcD19'},
                    'custom_doh': {'url': 'https://resolver.example.org/dns-query'}}.get(provider, {})
            self.assertTrue(mock.upstream()['encrypted'])
            self.assertEqual(self.change(provider, **args), (200, {'ok': True, 'provider': provider}))
            state = mock.state()
            u = state['dns']['upstream']
            self.assertEqual(u['provider'], provider)
            self.assertTrue(u['owned'])
            self.assertNotIn('encrypted', u)
            for secret in args.values():
                self.assertNotIn(secret, repr((state, mock.DNS_UP, mock_spool.RESULTS)))
            self.assertEqual(self.change('google'), (400, {'error': 'dns_conflict'}))
            self.assertEqual(self.change('restore'), (200, {'ok': True, 'provider': 'isp'}))
            self.assertNotIn('owned', mock.upstream())

    def test_modes(self):
        mock.configure([])
        self.assertNotIn('encrypted', mock.upstream())
        self.assertEqual(self.change('google_doh'), (400, {'error': 'dns_unsupported'}))
        mock.configure(['--device', 'generic', '--adguard'])
        self.assertFalse(mock.upstream()['editable'])
        self.assertEqual(self.change('google'), (400, {'error': 'dns_adguard_readonly'}))
        self.assertEqual(mock.upstream()['provider'], 'cloudflare')
        mock.configure(['--device', 'generic', '--adguard-mine'])
        self.assertNotIn('encrypted', mock.upstream())
        for provider in mock_spool.DNS_ADGUARD:
            self.assertEqual(self.change(provider), (200, {'ok': True, 'provider': provider}))
            self.assertNotIn('owned', mock.upstream())
        self.assertEqual(request('adguard_remove', {}), (400, {'error': 'adguard_dns_encrypted'}))
        self.assertEqual(self.change('cloudflare_h3'), (400, {'error': 'dns_unsupported'}))

    def test_rejected_before_queue(self):
        self.assertEqual(request('dns_provider', {'provider': 'isp'}, False), (401, {'error': 'key'}))
        bad = [{}, {'provider': []}, {'provider': 'restore', 'url': ''}, {'provider': 'google', 'extra': True}]
        bad += [dict(provider='nextdns', profile=p) for p in (123456, '12345', '0123456', 'abcdeG', 'abcdef\n')]
        bad += [dict(provider='custom_doh', url=url) for url in (
            None, 'http://dns.google/dns-query', 'https://dns.google:443/dns-query',
            'https://dns.google/secret/dns-query', 'https://dns.google/dns-query#secret',
            'https://localhost/dns-query', 'https://router.local/dns-query', 'https://a..org/dns-query')]
        for body in bad:
            self.assertEqual(request('dns_provider', body), (400, {'error': 'provider'}), body)
        self.assertFalse(mock_spool.RESULTS)


if __name__ == '__main__':
    unittest.main()
