#!/usr/bin/env python3
"""Run the real stdio process against a loopback-only mock."""
import contextlib
import http.server
import json
import os
import http.client
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest

import mock

SERVER = Path(__file__).resolve().parents[1] / "mcp" / "lookout-mcp.py"
TOKEN = "0" * 32
LATEST = "2025-11-25"


class Handler(mock.H):
    calls = 0

    def do_POST(self):
        Handler.calls += 1
        if self.path.startswith("/invalid/"):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'{"jsonrpc":"2.0","id":13,"result":{"structuredContent":{"isp":"bad\xff"}}}')
        elif self.path.startswith("/redirect/"):
            self.send_response(302)
            self.send_header("Location", self.server.target)
            self.end_headers()
        else:
            super().do_POST()


@contextlib.contextmanager
def client(url, **env):
    config = {k: v for k, v in os.environ.items() if not k.startswith("LOOKOUT_")}
    config.update(LOOKOUT_URL=url, **env)
    with subprocess.Popen([sys.executable, str(SERVER)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True, env=config) as proc:
        def request(method, params=None, notify=False):
            message = dict(jsonrpc="2.0", method=method, params=params or {})
            if not notify:
                message["id"] = 13
            print(json.dumps(message), file=proc.stdin, flush=True)
            if notify:
                return
            line = proc.stdout.readline()
            assert TOKEN not in line
            reply = json.loads(line)
            assert reply["id"] == 13 and reply["jsonrpc"] == "2.0"
            return reply
        try:
            yield request
        finally:
            proc.stdin.close()
            assert proc.wait(timeout=5) == 0
            assert not proc.stdout.read()
            assert TOKEN not in proc.stderr.read()


def tool(request, name="network_status", **args):
    return request("tools/call", {"name": name, "arguments": args})["result"]


class MCP(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.url = "http://127.0.0.1:%s" % cls.http.server_port
        cls.http.target = "http://localhost:%s/api/x?op=mcp" % cls.http.server_port
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()

    def setUp(self):
        mock.configure([])
        Handler.calls = 0

    def test_protocol(self):
        with client(self.url, LOOKOUT_TOKEN=TOKEN) as request:
            for version in ("2024-11-05", "2025-03-26", LATEST, "future"):
                result = request("initialize", {"protocolVersion": version})["result"]
                self.assertEqual(result["protocolVersion"], LATEST if version == "future" else version)
                self.assertEqual(result["capabilities"], {"tools": {}})
            request("notifications/initialized", notify=True)
            self.assertEqual(request("ping")["result"], {})
            self.assertEqual(request("unknown")["error"]["code"], -32601)
            tools = request("tools/list")["result"]["tools"]
            self.assertEqual(sorted(t["name"] for t in tools), sorted([
                "network_status", "list_devices", "device_status", "bandwidth_usage", "network_insights", "network_activity", "network_events", "access_status", "wifi_status", "blocking_status"]))
            for t in tools:
                self.assertTrue(t["annotations"]["readOnlyHint"])
                self.assertIn("instructions", t["description"])

                if t["name"] == "device_status":
                    self.assertIn("partial name", t["description"])
            self.assertTrue(tool(request, "device_status")["isError"])
            self.assertTrue(tool(request, "list_devices", limit=True)["isError"])
            self.assertTrue(tool(request, "bandwidth_usage", period="year")["isError"])
            self.assertGreater(Handler.calls, 0)

    def test_direct(self):
        c = http.client.HTTPConnection("127.0.0.1", self.http.server_port)
        headers = {"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json",
                   "MCP-Protocol-Version": LATEST, "Accept": "application/json, text/event-stream"}
        for method in ("initialize", "tools/list", "tools/call"):
            params = {"name": "device_status", "arguments": {"query": "tv"}} if method == "tools/call" else {"protocolVersion": LATEST}
            c.request("POST", "/api/mcp", json.dumps(dict(jsonrpc="2.0", id=1, method=method, params=params)), headers)
            response = c.getresponse()
            self.assertEqual(response.status, 200)
            result = json.load(response)["result"]
        self.assertEqual(result["structuredContent"]["matches"][0]["name"], "Living-room-TV")
        c.close()

    def test_discovery(self):
        ns = "io.modelcontextprotocol/"
        meta = {ns+"protocolVersion": "2026-07-28", ns+"clientInfo": dict(name="test", version="1"), ns+"clientCapabilities": {}}
        with client(self.url + "/api/mcp", LOOKOUT_TOKEN=TOKEN) as request:
            result = request("server/discover", {"_meta": meta})["result"]
            self.assertEqual(result["supportedVersions"][0], "2026-07-28")
            result = request("tools/call", {"_meta": meta, "name": "network_status"})["result"]
            self.assertEqual(result["resultType"], "complete")

    def test_invalid_utf8(self):
        with client(self.url + "/invalid", LOOKOUT_TOKEN=TOKEN) as request:
            self.assertEqual(tool(request)["structuredContent"]["isp"], "bad\ufffd")

    def test_views(self):
        for empty in (False, True):
            mock.configure(["--empty"] if empty else ["--sites"])
            with self.subTest(empty=empty), client(self.url, LOOKOUT_TOKEN=TOKEN) as request:
                def data(name, **args):
                    result = tool(request, name, **args)
                    self.assertFalse(result.get("isError"), result)
                    self.assertIn("instructions", result["content"][0]["text"])
                    return result["structuredContent"]
                for name in ("network_activity","network_events","wifi_status","access_status","blocking_status"):
                    self.assertTrue(data(name))
                status = data("network_status")
                self.assertEqual(bool(status["online"]), not empty)
                self.assertEqual(status["version"], (SERVER.parents[1] / "packaging/VERSION").read_text().strip())
                rows = data("list_devices", online_only=True, limit=1)["devices"]
                self.assertEqual(len(rows), int(not empty))
                for q in ([rows[0][k] for k in ("name", "ip", "mac")] if rows else ["unknown"]):
                    self.assertEqual(bool(data("device_status", query=q)["count"]), not empty)
                for period in ("today", "7d"):
                    ranking = data("bandwidth_usage", period=period, limit=1)
                    self.assertEqual(len(ranking["top"]), int(not empty))
                self.assertEqual(data("network_insights")["history_available"], not empty)
                count = Handler.calls
                data("network_status")
                self.assertEqual(Handler.calls, count + 1)

    def test_errors(self):
        for flags, url, token, hint in [
                ([], self.url, "", "LOOKOUT_TOKEN"), ([], "", TOKEN, "LOOKOUT_URL"),
                ([], self.url, "1" * 32, "wrong"), (["--mcp-off"], self.url, TOKEN, "enable"),
                (["--setup", "jio"], self.url, TOKEN, "setup"),
                ([], "http://127.0.0.1:1", TOKEN, "Cannot read"),
                ([], self.url + "/redirect", TOKEN, "Redirect refused")]:
            mock.configure(flags)
            Handler.calls = 0
            with self.subTest(hint=hint), client(url, LOOKOUT_TOKEN=token) as request:
                result = tool(request)
                self.assertTrue(result["isError"])
                self.assertIn(hint, result["content"][0]["text"])
                self.assertLessEqual(Handler.calls, 1)

    def test_token_file(self):
        with tempfile.NamedTemporaryFile(mode="w") as f:
            print(TOKEN, file=f, flush=True)
            with client(self.url, LOOKOUT_TOKEN_FILE=f.name) as request:
                self.assertIn("structuredContent", tool(request))
                f.seek(0)
                print("1" * 32, file=f, flush=True)
                self.assertTrue(tool(request)["isError"])


if __name__ == "__main__":
    unittest.main()
