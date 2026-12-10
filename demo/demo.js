/* The static demo (demo/snapshot.py puts this first in every page's <head>): answers the page's
   API calls from demo-data.json, one snapshot of dev/mock.py, so the demo needs no server.
   - The page's clock starts at the snapshot's time and runs on from there, so the snapshot always
     reads as "now" (the last 24 hours end now, events are minutes old).
   - op=state cycles through a few snapshots, so live numbers move.
   - Writes answer { ok: true } and change nothing; each reload starts over. */
(() => {
const SNAP = __SNAPSHOT_MS__;
const RealDate = Date, realFetch = window.fetch.bind(window);
const off = SNAP - RealDate.now();
class DemoDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + off); }
  static now() { return RealDate.now() + off; }
}
window.Date = DemoDate;

let data = null, n = 0;
const load = () => data || (data = realFetch('demo-data.json', { credentials: 'same-origin' }).then(r => r.json()));
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

window.fetch = async (input, init) => {
  const u = new URL(typeof input === 'string' ? input : input.url, location.href);
  if (u.origin !== location.origin || !/^\/(api|lt)\//.test(u.pathname)) return realFetch(input, init);
  const d = await load(), op = u.searchParams.get('op');
  if ((init && init.method || 'GET').toUpperCase() === 'POST') return reply(200, { ok: true });
  if (u.pathname === '/api/x' && (op || 'state') === 'state') return reply(200, d.s[n++ % d.s.length]);
  // the exact address, else the same path and op with other parameters (another day, another from=)
  const hit = d.a[u.pathname + u.search] || Object.entries(d.a).find(([k]) => {
    const v = new URL(k, location.origin); return v.pathname === u.pathname && v.searchParams.get('op') === op;
  })?.[1];
  return hit ? reply(hit[0], hit[1]) : reply(404, { error: 'not in the demo' });
};
})();
