#!/usr/bin/env python3
"""Lookout MCP stdio to HTTP proxy. Python 3.8+, one JSON-RPC message per line."""
import http.client
import json
import os
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request

class ToolError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def configuration():
    url = os.getenv("LOOKOUT_URL", "").rstrip("/")
    try:
        parsed = urllib.parse.urlsplit(url)
        if (parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username is not None
                or parsed.query or parsed.fragment or parsed.port == 0 or any(c.isspace() for c in url)):
            raise ValueError
    except ValueError:
        raise ToolError("Set LOOKOUT_URL to the router's dashboard address.")
    token = os.getenv("LOOKOUT_TOKEN", "").strip()
    if not token and os.getenv("LOOKOUT_TOKEN_FILE"):
        try:
            with open(os.environ["LOOKOUT_TOKEN_FILE"], encoding="ascii") as f:
                token = f.read(1024).strip()
        except (OSError, UnicodeError):
            raise ToolError("Cannot read LOOKOUT_TOKEN_FILE.")
    if not token or not token.isascii() or not token.isalnum():
        raise ToolError("Set LOOKOUT_TOKEN or LOOKOUT_TOKEN_FILE to the MCP token.")
    return url, token


MAX_REPLY = 131072


def read(response):
    raw = response.read(MAX_REPLY + 1)
    if len(raw) > MAX_REPLY:
        raise ToolError("The router's answer is too large.")
    data = json.loads(raw.decode("utf-8", errors="replace"))
    if not isinstance(data, dict) or data.get("jsonrpc") != "2.0":
        raise ValueError
    return data


def forward(message, negotiated):
    url, token = configuration()
    if not url.endswith("/api/mcp"):
        url += "/api/mcp"
    try:
        context = ssl.create_default_context()
        if os.getenv("LOOKOUT_INSECURE_TLS") == "1":
            context.check_hostname = False
            context.verify_mode = ssl.CERT_NONE
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect(),
                                             urllib.request.HTTPSHandler(context=context))
        method = message.get("method")
        params = message.get("params") or {}
        meta = params.get("_meta") or {}
        version = meta.get("io.modelcontextprotocol/protocolVersion", negotiated)
        headers = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        if method != "initialize":
            headers["MCP-Protocol-Version"] = version
        if version == "2026-07-28":
            headers["Mcp-Method"] = method
            if method in ("tools/call", "prompts/get", "resources/read"):
                value = params.get("uri" if method == "resources/read" else "name", "")
                if not value.isascii() or not value.isprintable() or value.startswith("=?") or value != value.strip():
                    import base64
                    value = "=?base64?" + base64.b64encode(value.encode()).decode() + "?="
                headers["Mcp-Name"] = value
        request = urllib.request.Request(url, json.dumps(message).encode(), headers)
        request.add_unredirected_header("Authorization", "Bearer " + token)
        try:
            with opener.open(request, timeout=8) as response:
                return None if response.status == 202 else read(response)
        except urllib.error.HTTPError as e:
            with e:
                if 300 <= e.code < 400:
                    raise ToolError("Redirect refused. Set LOOKOUT_URL to the final dashboard address.")
                if e.code == 403 and b"feeder" in e.read(1024):
                    raise ToolError("Use the main router's address.")
                if e.code in (400, 404, 413, 415):
                    try:
                        return read(e)
                    except ValueError:
                        pass
                raise ToolError({
                    401: "The MCP token is wrong or disabled. Check lookout mcp status.",
                    403: "Finish Lookout setup on the router first.",
                    404: "The MCP server is off. Run lookout mcp enable on the router.",
                    503: "The router has no usable snapshot yet. Try again shortly.",
                }.get(e.code, "The router could not answer this request."))
    except (OSError, ValueError, http.client.HTTPException, RecursionError, TypeError, AttributeError):
        raise ToolError("Cannot read Lookout. Check the router address, connection and TLS certificate.")


def main():
    version = "2025-11-25"
    for line in sys.stdin.buffer:
        try:
            msg = json.loads(line)
        except (ValueError, RecursionError):
            print('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}', flush=True)
            continue
        if not isinstance(msg, dict):
            print('{"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Invalid request"}}', flush=True)
            continue
        try:
            reply = forward(msg, version)
            if reply and msg.get("method") == "initialize" and "result" in reply:
                version = reply["result"]["protocolVersion"]
        except ToolError as exc:
            print(str(exc), file=sys.stderr)
            reply = dict(jsonrpc="2.0", id=msg.get("id"))
            if msg.get("method") == "tools/call":
                reply["result"] = dict(isError=True, content=[dict(type="text", text=str(exc))])
            else:
                reply["error"] = dict(code=-32000, message=str(exc))
        if reply and "id" in msg and "method" in msg:
            print(json.dumps(reply, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    main()
