"""Run with python3 dev/test_mock_networks.py; no router or wall-clock waits."""
import unittest

import mock
from mock_networks import Inventory


class NetworkTests(unittest.TestCase):
    def setUp(self):
        mock.configure(['--ubus', '--device', 'generic'])
        self.radios = mock.state()['radios']
        self.now = 0
        self.api = Inventory(lambda: self.now)
        self.add = dict(action='add', radio='radio0', network='guest', ssid='Visitors',
                        password='test only', hidden=True, isolate=True, security='sae')

    def request(self, body=None, error=None):
        status, result = self.api.request(self.radios, True, body)
        if error:
            self.assertEqual((status, result), (400, {'error': error}))
        else:
            self.assertEqual(status, 200, result)
        return result

    def test_confirm_then_rollback_and_expire(self):
        pending = self.request(self.add)['pending_change']
        self.assertEqual(pending, dict(id=pending['id'], remaining_s=90, ready=False, action='add',
                                       target=pending['target'], radio='radio0', band='5', ssid='Visitors'))
        self.assertTrue(pending['target'].startswith('lookout_'))
        confirm = dict(action='confirm', id=pending['id'])
        self.request(confirm, 'not_ready')
        self.request(self.add, 'busy')
        self.assertNotIn(self.add['password'], repr(vars(self.api)))
        self.now = 3
        self.assertEqual(self.request()['pending_change'], dict(pending, remaining_s=87, ready=True))
        self.assertEqual(self.request(confirm), {'ok': True})
        saved = self.request()
        n = saved['networks'][-1]
        self.assertTrue(n['hidden'] and n['isolate'] and n['removable'])
        self.assertEqual(n['security'], 'WPA3')
        target = dict(id=n['id'], radio=n['radio'], expected_ssid=n['ssid'])
        trial = self.request(dict(target, action='options', hidden=False, isolate=True, security='psk2'))
        self.assertEqual(self.request()['networks'][-1]['security'], 'WPA2')
        self.request(dict(action='rollback', id=trial['pending_change']['id']))
        self.assertEqual(self.request(), saved)
        trial = self.request(dict(target, action='remove'))
        self.assertNotIn(n, self.request()['networks'])
        self.now += 90
        self.request(dict(action='confirm', id=trial['pending_change']['id']), 'expired')
        self.assertEqual(self.request(), saved)

    def test_validation_and_read_only(self):
        self.assertFalse(self.api.request(self.radios, False)[1]['can_manage'])
        self.assertEqual(self.api.request(self.radios, False, self.add), (400, {'error': 'unsupported'}))
        self.request(dict(self.add, password='short'), 'invalid_password')
        self.request(dict(self.add, ssid='é' * 17), 'invalid_ssid')
        self.request(dict(self.add, security='none'), 'unsupported')
        self.request(dict(self.add, hidden=1), 'invalid_args')
        self.request(dict(self.add, isolate=False), 'unsupported')
        self.request(dict(self.add, ssid='Home'), 'duplicate')
        n = self.request()['networks'][0]
        target = dict(id=n['id'], radio=n['radio'], expected_ssid=n['ssid'])
        self.request(dict(target, action='remove'), 'unsupported')
        self.assertEqual(self.api.request(self.radios, True, dict(target, action='disable'), n['ifname']),
                         (400, {'error': 'connected'}))
        self.request(dict(target, action='disable', expected_ssid='Old'), 'stale')
        self.request(dict(target, action='rename', ssid='New'))
        self.assertEqual(self.request()['networks'][0]['ssid'], 'New')


if __name__ == '__main__':
    unittest.main()
