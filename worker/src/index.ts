// lookout history: GET /lt/hello  -> { n, first, last }   (is the cloud copy reachable, how far back)
//                  GET /lt/days?from=YYYY-MM-DD -> { days: { "YYYY-MM-DD": <day> }, out: [outages] }
// The router uploads one row per finished day to Turso (collector.lua, insx.cloud). Cloudflare
// Access guards the whole hostname; the Worker checks the Access token again before reading.
interface Env { TURSO_URL: string; TURSO_TOKEN: string; ACCESS_TEAM: string; ACCESS_AUD: string }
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

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (req.method !== "GET") return json({ error: "method" }, 405);
    if (!await accessOk(req, env)) return json({ error: "forbidden" }, 403);
    try {
      if (u.pathname === "/lt/hello") {
        const [r] = await query(env, "SELECT count(*), min(day), max(day) FROM days");
        return json({ n: Number(r?.[0] || 0), first: r?.[1] || null, last: r?.[2] || null });
      }
      if (u.pathname === "/lt/days") {
        const from = u.searchParams.get("from") || "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return json({ error: "from=YYYY-MM-DD" }, 400);
        const days: Record<string, unknown> = {}, out: unknown[] = [];
        for (const [day, j] of await query(env, "SELECT day, j FROM days WHERE day >= ? ORDER BY day LIMIT 400", [from])) {
          try { const d = JSON.parse(j as string); if (Array.isArray(d.out)) out.push(...d.out); delete d.out; days[day as string] = d; } catch { /* skip a bad row */ }
        }
        return json({ days, out });
      }
      return json({ error: "not found" }, 404);
    } catch (e) { return json({ error: (e as Error).message }, 502); }
  },
};
