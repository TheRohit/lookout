// lookout history: GET /lt/hello  -> { n, first, last, router, routers }   (is the cloud copy reachable, how far back)
//                  GET /lt/days?from=YYYY-MM-DD -> { days: { "YYYY-MM-DD": <day> }, out: [outages] }
// The router uploads one row per finished day to Turso (collector.lua, insx.cloud). Cloudflare
// Access guards the whole hostname; the Worker checks the Access token again before reading.
// Table layout (plan 17.5): layout 2 (meta.layout = 2) has a router column; every query is then
// filtered to one router: ?router=<id>, else LOOKOUT_ROUTER, else the router with the newest day.
// Layout 1 (no meta table) has one router's rows only and is read as before.
interface Env { TURSO_URL: string; TURSO_TOKEN: string; ACCESS_TEAM: string; ACCESS_AUD: string; LOOKOUT_ROUTER?: string }
type Cell = { type: string; value?: string };

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), {
  status, headers: { "content-type": "application/json", "cache-control": "private, max-age=300" } });

/* ---------- Access token (RS256 JWT signed by the team's keys) ---------- */
let certs: { at: number; keys: Record<string, CryptoKey> } | null = null;
const b64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
async function keys(team: string) {
  if (certs && Date.now() - certs.at < 3600e3) return certs.keys;
  const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
  const j = await r.json() as { keys: (JsonWebKey & { kid: string })[] };
  const out: Record<string, CryptoKey> = {};
  for (const k of j.keys) out[k.kid] = await crypto.subtle.importKey("jwk", k, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  certs = { at: Date.now(), keys: out };
  return out;
}
async function accessOk(req: Request, env: Env) {
  const tok = req.headers.get("cf-access-jwt-assertion") || (req.headers.get("cookie") || "").match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
  if (!tok) return false;
  const [h, p, s] = tok.split(".");
  if (!h || !p || !s) return false;
  try {
    const hd = JSON.parse(new TextDecoder().decode(b64u(h))), pl = JSON.parse(new TextDecoder().decode(b64u(p)));
    if (hd.alg !== "RS256") return false;
    let k = (await keys(env.ACCESS_TEAM))[hd.kid];
    if (!k) { certs = null; k = (await keys(env.ACCESS_TEAM))[hd.kid]; }   // keys rotated
    if (!k || !await crypto.subtle.verify("RSASSA-PKCS1-v1_5", k, b64u(s), new TextEncoder().encode(`${h}.${p}`))) return false;
    const aud = Array.isArray(pl.aud) ? pl.aud : [pl.aud], now = Date.now() / 1000;
    return aud.includes(env.ACCESS_AUD) && pl.iss === `https://${env.ACCESS_TEAM}` && pl.exp > now && (!pl.nbf || pl.nbf <= now + 60);
  } catch { return false; }
}

/* ---------- Turso over HTTP ---------- */
async function query(env: Env, sql: string, args: string[] = []) {
  const r = await fetch(`${env.TURSO_URL.replace(/^libsql:/, "https:")}/v2/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.TURSO_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ requests: [{ type: "execute", stmt: { sql, args: args.map(value => ({ type: "text", value })) } }, { type: "close" }] }),
  });
  if (!r.ok) throw new Error(`turso ${r.status}`);
  const res = (await r.json() as { results: { type: string; error?: { message: string }; response?: { result: { rows: Cell[][] } } }[] }).results[0];
  if (res.type === "error") {
    if (/no such table/i.test(res.error?.message || "")) return [];   // nothing uploaded yet
    throw new Error(res.error?.message || "turso error");
  }
  return res.response!.result.rows.map(row => row.map(c => c.value ?? null));
}

/* ---------- layout and router ---------- */
let layoutAt = 0, layoutV = 1;
async function layout(env: Env) {
  if (Date.now() - layoutAt < 300e3) return layoutV;
  try {
    const [r] = await query(env, "SELECT v FROM meta WHERE k = 'layout'");
    layoutV = Number(r?.[0] || 1) >= 2 ? 2 : 1;
  } catch { layoutV = 1; }   // no meta table: layout 1
  layoutAt = Date.now();
  return layoutV;
}
const ROUTER_ID = /^[\w.-]{1,64}$/;
async function routers(env: Env) {
  return (await query(env, "SELECT router, max(day) AS last FROM days GROUP BY router ORDER BY last DESC")).map(r => String(r[0]));
}
async function pick(env: Env, u: URL, all?: string[]) {
  const want = u.searchParams.get("router") || env.LOOKOUT_ROUTER || "";
  if (want) return ROUTER_ID.test(want) ? want : null;
  return (all || await routers(env))[0] || "";
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (req.method !== "GET") return json({ error: "method" }, 405);
    if (!await accessOk(req, env)) return json({ error: "forbidden" }, 403);
    try {
      const v2 = await layout(env) === 2;
      if (u.pathname === "/lt/hello") {
        if (!v2) {
          const [r] = await query(env, "SELECT count(*), min(day), max(day) FROM days");
          return json({ n: Number(r?.[0] || 0), first: r?.[1] || null, last: r?.[2] || null });
        }
        const all = await routers(env), rid = await pick(env, u, all);
        if (rid === null) return json({ error: "router" }, 400);
        const [r] = await query(env, "SELECT count(*), min(day), max(day) FROM days WHERE router = ?", [rid]);
        return json({ n: Number(r?.[0] || 0), first: r?.[1] || null, last: r?.[2] || null, router: rid || null, routers: all });
      }
      if (u.pathname === "/lt/days") {
        const from = u.searchParams.get("from") || "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return json({ error: "from=YYYY-MM-DD" }, 400);
        const days: Record<string, unknown> = {}, out: unknown[] = [];
        let rows: (string | null)[][];
        if (v2) {
          const rid = await pick(env, u);
          if (rid === null) return json({ error: "router" }, 400);
          rows = await query(env, "SELECT day, j FROM days WHERE router = ? AND day >= ? ORDER BY day LIMIT 400", [rid, from]);
        } else rows = await query(env, "SELECT day, j FROM days WHERE day >= ? ORDER BY day LIMIT 400", [from]);
        for (const [day, j] of rows) {
          try { const d = JSON.parse(j as string); if (Array.isArray(d.out)) out.push(...d.out); delete d.out; days[day as string] = d; } catch { /* skip a bad row */ }
        }
        return json({ days, out });
      }
      return json({ error: "not found" }, 404);
    } catch (e) { return json({ error: (e as Error).message }, 502); }
  },
};
