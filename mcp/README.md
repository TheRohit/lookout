# MCP server

Open **Settings → Access & security → MCP server → Set up** on the main router. Review all eight groups, including sites and apps. Paste the URL and MCP token into your assistant's settings. For a headers field use `Authorization: Bearer <token>`. Never give an assistant the dashboard key. Use plain HTTP only on a trusted network and secure remote access elsewhere.

`lookout mcp enable` selects everything. Run `lookout mcp allow status,devices` to limit reads to those groups. Your assistant and its provider may keep answers. The generic tarball under uhttpd requires the older initialize handshake because uhttpd drops MCP headers before CGI.

## Local command only

For clients that only support stdio, run `python3 /absolute/path/lookout-mcp.py` on the assistant's computer. Python 3.8 or later needs no extra packages. Set `LOOKOUT_URL` to the printed endpoint or dashboard address. Set `LOOKOUT_TOKEN_FILE` to a private file containing just the token, or set `LOOKOUT_TOKEN` directly.

The helper forwards each line to the router. It refuses redirects and proxies, waits up to eight seconds for a response and reads at most 128 KiB. Trust your certificate locally. Setting `LOOKOUT_INSECURE_TLS=1` disables certificate verification and could expose the token.

Run `lookout mcp disable` to revoke access. See the [setup guide](../docs-site/content/docs/mcp.mdx) for what the assistant can read.
