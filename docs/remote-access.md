# Reaching lookout from outside your home

lookout listens on your LAN only, and nothing in it opens a port to the internet. To see the
dashboard from elsewhere, put one of these in front of it. Both are set up on the router by hand
in this release; lookout's Settings page then shows whether each one is installed, running and
connected (**Settings → Remote access**, status only). Guided set-up from the dashboard is planned
for a later release.

| | Tailscale | Cloudflare Tunnel + Access |
|---|---|---|
| Who can open the dashboard | your own devices, signed in to your tailnet | anyone you allow by email, from any browser |
| Address | `http://192.168.1.1:8080/` (the LAN address, through the tailnet) | `https://dash.example.com/` (a hostname you own) |
| Needs | the `tailscale` package (`kmod-tun`, `ca-bundle`) | the `cloudflared` package, a domain on Cloudflare |
| Memory on the router | tens of MB (not yet measured on OpenWrt) | about 34 MB, measured |
| Long-term history Worker | no | yes ([worker/README.md](../worker/README.md)) |

Rules that hold for both:

- **The lookout access key is still required.** Remote access is a second lock, not a
  replacement. Requests that arrive through either tool look like local ones to the router;
  lookout gives them no extra trust.
- **Never forward port 8080 on your WAN**, and do not use Cloudflare "quick tunnels"
  (`trycloudflare.com`): they have no login in front and a public address.
- After a **sysupgrade** OpenWrt removes added packages. lookout's settings survive
  (`/etc/config/lookout`, `/etc/lookout/`), but Tailscale or cloudflared must be installed again.
  Attended sysupgrade, which reinstalls packages, avoids this.
- Run the commands below over SSH on the router. Replace `192.168.1.1` and `8080` with what
  `lookout url` prints.

## Tailscale

Tailscale connects the router to your own devices over WireGuard. The setup below makes the router
a *subnet router* for your LAN, so from any device signed in to your tailnet the dashboard is at
its usual address.

1. Install and start it:

   ```sh
   apk update && apk add tailscale                 # OpenWrt 25.12
   opkg update && opkg install tailscale           # OpenWrt 24.10
   /etc/init.d/tailscale enable
   /etc/init.d/tailscale start
   ```

2. Sign in and advertise the LAN (use your LAN's range; `ip -4 addr show br-lan` shows it). Keep
   `--accept-dns=false` so Tailscale never changes the router's DNS:

   ```sh
   tailscale up --accept-dns=false --advertise-routes=192.168.1.0/24
   ```

   It prints a sign-in link. Open it, sign in, then in the Tailscale admin console open the
   router's machine → **Edit route settings** and approve the route.

3. Let traffic from the tailnet in. This adds an interface and a firewall zone for `tailscale0`
   and reloads the firewall (existing connections continue):

   ```sh
   uci set network.tailscale=interface
   uci set network.tailscale.proto=none
   uci set network.tailscale.device=tailscale0
   uci commit network
   uci add firewall zone
   uci set firewall.@zone[-1].name=tailscale
   uci set firewall.@zone[-1].input=ACCEPT
   uci set firewall.@zone[-1].output=ACCEPT
   uci set firewall.@zone[-1].forward=ACCEPT
   uci add_list firewall.@zone[-1].network=tailscale
   uci add firewall forwarding
   uci set firewall.@forwarding[-1].src=tailscale
   uci set firewall.@forwarding[-1].dest=lan
   uci commit firewall
   /etc/init.d/network reload && /etc/init.d/firewall reload
   ```

4. On a phone or laptop signed in to the same tailnet, with mobile data instead of your Wi-Fi,
   open `http://192.168.1.1:8080/`. lookout asks for its key as usual.

Settings → Remote access then shows **Tailscale: Connected**, with the router's tailnet name and
address in the tooltip. "Needs sign-in" means step 2 is not finished; run `tailscale up` again.

To undo: `tailscale down`, `/etc/init.d/tailscale disable`, delete the `tailscale` zone,
forwarding and interface, then `apk del tailscale` (or `opkg remove tailscale`).

## Cloudflare Tunnel with Cloudflare Access

The router keeps an outbound connection to Cloudflare; Cloudflare publishes the dashboard on a
hostname you own and asks every visitor to sign in with Cloudflare Access first. You need a
domain whose DNS is on Cloudflare (a free plan is enough) and a Cloudflare Zero Trust account
(free for up to 50 users).

1. **Create the tunnel.** In the Zero Trust dashboard: **Networks → Tunnels → Create a tunnel**,
   type *Cloudflared*, any name. Copy the token from the install command it shows (the long string
   after `--token`). Keep it private: it lets anyone run your tunnel.

2. **Publish the dashboard.** In the tunnel's **Public hostname** (or *Published application*)
   tab, add `dash.example.com` (your own hostname) with service **HTTP** and URL
   `192.168.1.1:8080`.

3. **Put Access in front.** **Access → Applications → Add an application → Self-hosted**, the same
   hostname, and a policy *Allow* with *Emails* set to your own address (and anyone else who should
   see the dashboard). Then, in the tunnel's hostname settings, turn on **Protect with Access**
   if your dashboard offers it, so the tunnel itself refuses requests without an Access sign-in.

4. **Run cloudflared on the router.**

   ```sh
   apk update && apk add cloudflared               # OpenWrt 25.12
   opkg update && opkg install cloudflared         # OpenWrt 24.10
   uci set cloudflared.config.token='<the token>'
   uci set cloudflared.config.metrics='127.0.0.1:20241'
   uci set cloudflared.config.enabled=1
   uci commit cloudflared
   /etc/init.d/cloudflared enable
   /etc/init.d/cloudflared restart
   ```

   The metrics address lets lookout's Settings card count the open links to Cloudflare (normally
   4). The packaged service passes the token on cloudflared's command line, so any user on the
   router can read it with `ps`; lookout never reads or shows command lines. If memory is tight,
   setting `GOMEMLIMIT=32MiB` in cloudflared's environment keeps it near 34 MB.

5. **Check that Access is in front.** In a private browser window open
   `https://dash.example.com/`. You must land on a Cloudflare Access sign-in page. If you see
   lookout's key prompt straight away, Access is **not** protecting the hostname and anyone on the
   internet can reach the login page: fix step 3 before going further.

After signing in to Access, lookout asks for its key as usual. Settings → Remote access shows
**Cloudflare Tunnel: Connected (4 links)**.

**Longer history.** With a tunnel and Access in place you can deploy the history Worker on the
same hostname, so Insights and Map offer 3 and 12 months: [worker/README.md](../worker/README.md).

To undo: `/etc/init.d/cloudflared disable && /etc/init.d/cloudflared stop`, remove the package,
then delete the tunnel and the Access application in the Zero Trust dashboard.

## Vendor firmware without packages

Routers that run lookout from the tarball (no package manager, such as the Airtel AOT5222ZY) cannot
install either package. A static cloudflared binary can work there; [docs/airtel.md](airtel.md)
describes the setup used on that router.
