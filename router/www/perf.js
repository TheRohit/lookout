/* lookout Performance: exclusive Processor vs Memory vs Network Diagnostics views,
   3-card system overview, 30s zero-flash-write diagnostics capture, and expandable details
   (api op=perf, lib/lookout/analytics/perf.lua). */
(() => {
const L = window.LK; if (!L) return;
const { $, esc, arr, obj, plural, SI } = window.LOOKOUT_KIT, { call, say } = window.LOOKOUT_CALL;
const P = { epoch: 0, data: null, at: 0, rev: null, busy: false, err: '', range: 'h', sort: 'cpu', open: null, hi: null, readings: null };
const put = (id, h) => { const el = $(id); if (el && el.__h !== h) { el.innerHTML = h; el.__h = h; } };
const num = v => typeof v === 'number' && isFinite(v);
// memory the way Home counts it (kB / 1000), so the two pages agree
const kb = k => { const v = k / 1000; return v >= 1000 ? (v / 1000).toFixed(1) + ' GB' : v >= 100 ? Math.round(v) + ' MB' : v >= 1 ? v.toFixed(1) + ' MB' : Math.round(k) + ' KB'; };
const mb = b => kb(b / 1024);
const mbn = b => mb(b).replace(/ (MB|GB|KB)$/, '');
const mbu = b => mb(b).split(' ')[1] || '';
const pct = v => num(v) ? (v < 10 && v > 0 ? v.toFixed(1) : String(Math.round(v))) + '%' : '—';
const dur = s => {
  if (!num(s) || s < 0) return '—';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h ${m}m` : h ? `${h}h ${m}m` : `${Math.max(1, m)}m`;
};
const clock = (t, short) => { const d = new Date(t * 1000), h = d.getHours(), m = d.getMinutes();
  return `${h % 12 || 12}${short && !m ? '' : ':' + String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const CHEV = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6 6-6"/></svg>';

/* ---------- groups: names, colours ---------- */
const NAMES = {
  net: ['Network traffic', 'Moving packets between the internet and your devices'],
  wifi: ['Wi-Fi', 'The radios, devices joining and moving between access points'],
  ads: ['Ad blocker', 'Checks every name your devices look up against its lists'],
  lookout: ['lookout', 'Counts traffic and keeps the history you see here'],
  dns: ['Addresses and names', 'Gives devices their addresses and answers name lookups'],
  sys: ['Router system', 'Network setup, logs, the router\'s settings page and short tasks'],
  // services the router may run that have no group of their own (svc:<procd name>)
  'svc:nlbwmon': ['Data counter', 'Counts data per device for the router\'s settings page'],
  'svc:miniupnpd': ['Port opening', 'Opens ports when a game or app on your network asks'],
  'svc:sqm': ['Traffic shaping', 'Keeps the connection responsive while it is busy'],
  'svc:qos': ['Traffic shaping', 'Keeps the connection responsive while it is busy'],
  'svc:ddns': ['Dynamic address', 'Keeps a name pointing at your internet address'],
  'svc:openvpn': ['VPN', 'Encrypted connections to or from another network'],
  'svc:tailscale': ['VPN', 'Encrypted connections to or from another network'],
  'svc:zerotier': ['VPN', 'Encrypted connections to or from another network'],
  'svc:samba4': ['File sharing', 'Shares a USB drive with the devices on your network'],
  'svc:ksmbd': ['File sharing', 'Shares a USB drive with the devices on your network'],
  'svc:mwan3': ['Several internet lines', 'Balances traffic and switches lines when one fails'],
  'svc:collectd': ['Statistics', 'Records graphs for the router\'s settings page'],
  'svc:ttyd': ['Web terminal', 'A command line in the browser'],
  'svc:mosquitto': ['Smart home messages', 'Passes messages between smart home devices'] };
const SLOT = { net: 1, wifi: 2, ads: 3, lookout: 4, dns: 5 };
const ORDER = ['net', 'wifi', 'ads', 'lookout', 'dns'];
const KTHREAD_RE = /^(kworker|rcu_|ksoftirqd|migration|kthreadd|cpuhp|kswapd|napi\/|irq\/|mt76|mt79|cfg80211|idle_inject|oom_reaper|watchdog|khugepaged|kblockd)/i;
const name = id => NAMES[id] ? NAMES[id][0] : id.replace(/^svc:/, '');
const what = id => NAMES[id] ? NAMES[id][1] : 'A service the router runs';
// a service keeps its colour only where the chart draws it in that colour; one folded into Other services is grey everywhere
const col = id => `var(--pc${P.shown && P.shown.has(id) ? SLOT[id] : 0})`;
const sw = id => `<i class="psw" style="background:${col(id)}" aria-hidden="true"></i>`;

/* ---------- data ---------- */
async function poll() {
  if (P.busy) return; P.busy = true;
  const epoch = P.epoch;
  try {
    const j = await call('x', 'perf', null, null, { rev: P.data ? P.rev : null, onRev: r => { if (epoch === P.epoch) P.rev = r; } });
    if (epoch !== P.epoch) return;
    if (j !== null) P.data = j.disabled ? null : j;
    P.err = '';
  }
  catch (f) { if (epoch !== P.epoch) return; if (f.kind !== 'auth') P.err = say(f); }
  P.busy = false; P.at = P.data || P.err ? Date.now() : 0; paint();
}
const doc = () => obj(P.data);
const rState = () => obj(L.D && L.D() && L.D().router);
// the history's shares come in tenths of a percent (123 is 12.3%)
const tenths = a => arr(a).map(v => (+v || 0) / 10);
// the history covers the range up to the router's last reading: readings older than that (kept from
// before lookout stopped for a while) drop out, so the axis always spans one hour or one day
const SPAN = { h: 3600, d: 86400 };
const hist = () => { const h = obj(obj(doc().hist)[P.range]), g = {}, sec = +h.sec || (P.range === 'h' ? 60 : 300), t = arr(h.t);
  const end = Math.max(+doc().t || 0, t.length ? +t[t.length - 1] + sec : 0), t0 = end - SPAN[P.range];
  const keep = a => arr(a).filter((v, i) => +t[i] + sec > t0);
  for (const [id, a] of Object.entries(obj(h.g))) g[id] = tenths(keep(a));
  return { sec, t0, t1: end, t: keep(t), cpu: tenths(keep(h.cpu)), mem: keep(h.mem), g }; };
// a group's value in one bucket (0 when it had none)
const gv = (h, id, i) => +(arr(h.g[id])[i]) || 0;
// the named services drawn in their own colour: a service that stayed under 0.5% the whole range joins Other services
const shown = h => ORDER.filter(id => arr(h.g[id]).some(v => +v >= 0.5));
const others = h => { const s = shown(h); return Object.keys(h.g).filter(id => !s.includes(id)); };
const otherAt = (h, i) => others(h).reduce((a, id) => a + gv(h, id, i), 0);
const RANGE = { h: 'in the last hour', d: 'in the last 24 hours' };

/* ---------- the page ---------- */
const wait = (b, s) => put('pfBody', `<div class="wait"><div class="xbig xstate">${b}</div><div class="sub">${s}</div></div>`);
const card = (cls, inner) => `<div class="card2 ${cls}">${inner}</div>`;

function diagPanel() {
  const st = (L.D && L.D()) || {};
  const dg = obj(st.diagnostics);
  const devs = arr(st.devices);
  const active = arr(dg.active);
  const evs = arr(dg.events);
  const warnDevs = devs.filter(d => d && d.diag && d.diag.status === 'warn');

  const isLatCode = c => c === 'bufferbloat' || c === 'isp_jitter' || c === 'dev_latency' || c === 'cpu_sat';
  const allActive = [
    ...active.map(a => ({ code: a.code, title: `Router: ${a.title}`, detail: a.detail })),
    ...warnDevs.flatMap(d => arr(d.diag && d.diag.issues).map(iss => ({
      code: iss.code,
      title: `${d._c ? d._c.label : (d.name || d.host || d.ip || d.mac)}: ${iss.title}`,
      detail: iss.detail
    })))
  ];
  const latAlerts = allActive.filter(x => isLatCode(x.code));
  const linkAlerts = allActive.filter(x => !isLatCode(x.code));
  const latEvs = evs.filter(e => isLatCode(e.code));
  const linkEvs = evs.filter(e => !isLatCode(e.code));

  const issueCnt = Math.max(allActive.length, Number(dg.affected_devices) || 0);
  const isWarn = dg.status === 'warn' || issueCnt > 0;
  const badgeCol = isWarn ? '#d97706' : '#16a34a';
  const badgeBg = isWarn ? 'rgba(245,158,11,.14)' : 'rgba(34,197,94,.14)';
  const badgeTxt = isWarn ? `${issueCnt} Issue${issueCnt === 1 ? '' : 's'} Detected` : 'Healthy — No Spikes';
  const pingInfo = dg.isp_ping_ms != null ? `WAN Ping: <b>${dg.isp_ping_ms} ms</b>${dg.baseline_ping_ms ? ` (baseline ~${dg.baseline_ping_ms} ms)` : ''}` : 'WAN Ping: monitoring';
  const staInfo = dg.wan_sta && dg.wan_sta.connected ? ` · Uplink <code>${esc(dg.wan_sta.ifname)}</code>: <b>${dg.wan_sta.tx_mbps || '?'} Mbps</b> (${dg.wan_sta.signal_dbm ?? '?'} dBm)` : '';

  const renderAlertList = (items, okMsg) => items.length
    ? items.map(a => `<div style="padding:8px 10px;border-radius:9px;background:rgba(245,158,11,.10);border:1px solid rgba(245,158,11,.26);">` +
        `<div style="font-weight:600;font-size:12px;color:#b45309;">${esc(a.title)}</div>` +
        `<div class="dim small" style="margin-top:2px;">${esc(a.detail)}</div></div>`).join('')
    : `<div style="padding:9px 11px;border-radius:9px;background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.22);font-size:12px;color:#15803d;">${okMsg}</div>`;

  const renderIncList = (items, emptyMsg) => items.length
    ? items.slice(0, 10).map(e => {
        const dt = e.ts ? new Date(e.ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
        return `<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid rgba(128,128,128,.14);font-size:11.5px;">` +
          `<div style="min-width:0;"><b>${esc(e.title)}</b><div class="dim small">${esc(e.detail)}</div></div>` +
          `<span class="dim small nowrap">${esc(dt)}</span></div>`;
      }).join('')
    : `<p class="dim small" style="margin:6px 0 0;">${emptyMsg}</p>`;

  const subCard = (title, countTxt, bodyHtml) =>
    `<div class="card2" style="margin:0;padding:12px 14px;min-width:0;display:flex;flex-direction:column;">` +
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">` +
    `<b style="font-size:12.5px;">${title}</b><span class="dim small">${countTxt}</span></div>` +
    `<div style="max-height:205px;overflow-y:auto;padding-right:4px;display:flex;flex-direction:column;gap:6px;">${bodyHtml}</div></div>`;

  return `<div class="card2" style="margin-top:14px;padding:14px 16px;">` +
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px;">` +
    `<div><b style="font-size:14px;">Network Health &amp; Latency Diagnostics</b>` +
    `<div class="dim small" style="margin-top:2px;">${pingInfo}${staInfo}</div></div>` +
    `<span style="padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:${badgeBg};color:${badgeCol};">${badgeTxt}</span>` +
    `</div>` +
    `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;align-items:stretch;">` +
    subCard('Active Latency &amp; Bufferbloat Alerts', `${latAlerts.length} active`, renderAlertList(latAlerts, 'No active WAN bufferbloat or hop-latency spikes.')) +
    subCard('Active Wi-Fi Link &amp; Retry Alerts', `${linkAlerts.length} active`, renderAlertList(linkAlerts, 'All Wi-Fi PHY link rates and retry ratios are normal.')) +
    subCard('Recent Latency Incidents', `${latEvs.length} logged`, renderIncList(latEvs, 'No recent ping or device latency spikes logged.')) +
    subCard('Recent Link &amp; Retry Incidents', `${linkEvs.length} logged`, renderIncList(linkEvs, 'No recent Wi-Fi rate drops or retry bursts logged.')) +
    `</div></div>`;
}

function paint(force) {
  const d = doc();
  if (!P.data) return P.err ? wait(`Could not read the ${L.box()}'s performance`, esc(P.err)) : wait('Reading the processor and memory', 'The first numbers arrive in a few seconds.');
  if (d.pending) return wait('Reading the processor and memory', 'The first numbers arrive in a few seconds.');
  const h = hist(), mode = P.sort === 'mem' ? 'mem' : (P.sort === 'net' ? 'net' : 'cpu'), isMem = mode === 'mem';
  P.shown = new Set(h.t.length >= 2 ? shown(h) : ORDER);
  const was = $('pfBody').__h;
  const ae = document.activeElement;
  if (!force && ae && ae.id === 'pfRangeSel' && $('pfBody').contains(ae)) return;
  const bodySection = mode === 'net'
    ? diagPanel()
    : ((isMem ? memKpis(d) : cpuKpis(d))
      + readings(d)
      + histHeader(isMem)
      + `<div class="pfhist-grid">${isMem ? memChartCard(d, h) : cpuChartCard(d, h)}${peaks(h, isMem)}</div>`
      + (isMem ? `<div class="pfrow">${servicesMem(d)}<div class="pfside">${memory(d)}</div></div>` : servicesCpu(d, h)));
  const capPct = P.capturing ? Math.min(100, Math.max(4, Math.round(((30 - (P.capLeft || 0)) / 30) * 100))) : (P.capDone ? 100 : 0);
  const capBanner = (P.capturing || P.capDone)
    ? `<div class="card2" id="pfCapBanner" style="margin:10px 0 12px;padding:12px 14px;border:1px solid ${P.capturing ? 'rgba(37,99,235,.35)' : 'rgba(22,163,74,.35)'};background:${P.capturing ? 'rgba(37,99,235,.07)' : 'rgba(22,163,74,.08)'};">` +
      `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">` +
      `<b style="font-size:13px;color:${P.capturing ? '#1d4ed8' : '#15803d'};">${P.capturing ? `Capturing complete router diagnostics for 30 seconds — ${P.capLeft}s remaining` : `Diagnostic capture complete (${P.capSamples || 11} samples) — Report downloaded`}</b>` +
      `<span class="dim small">${P.capturing ? 'Sampling WAN latency, Wi-Fi links, CPU &amp; memory every 3s...' : 'Click "Download Diagnostics Again" to save another copy'}</span>` +
      `</div>` +
      `<div class="pfbar"><i style="width:${capPct}%;background:${P.capturing ? '#2563eb' : '#16a34a'};transition:width .4s ease;"></i></div>` +
      `</div>`
    : '';
  const html = notice(d)
    + systemOverview(d, h)
    + toolbar(mode)
    + capBanner
    + bodySection;
  put('pfBody', html);
  const key = `${mode}|${P.at}|${P.range}|${doc().t || 0}|${innerWidth}`;
  if (mode !== 'net' && (force || $('pfBody').__h !== was || key !== P.drawn)) { P.drawn = key; charts(h, isMem); }
}

function systemOverview(d, h) {
  const rs = rState(), ld = arr(d.load), cores = +d.cores || arr(d.cpu_cores).length || 4;
  const cpuNow = num(d.cpu_pct) ? Math.round(d.cpu_pct) : (num(rs.cpu_pct) ? Math.round(rs.cpu_pct) : null);
  const peak = h.cpu.length ? Math.max(...h.cpu) : null;
  const up = num(d.uptime_s) ? d.uptime_s : rs.uptime_s;
  const tempC = num(d.temp_c) ? d.temp_c : (num(rs.temp_c) ? rs.temp_c : null);

  const m = obj(d.mem);
  const total = m.total || rs.mem_total_bytes || 0;
  const avail = num(m.avail) ? m.avail : (num(rs.mem_avail_bytes) ? rs.mem_avail_bytes : 0);
  const used = total ? Math.max(0, total - avail) : 0;
  const usedPct = total ? used / total * 100 : 0;
  const free = Math.max(0, m.free || 0);
  const recl = num(m.buffers) || num(m.cached) ? Math.max(0, (m.buffers || 0) + (m.cached || 0) + (m.sreclaim || 0) - (m.files || 0)) : Math.max(0, m.cache || 0);
  const swapTot = num(m.swap_total) ? m.swap_total : 0, swapUsed = Math.max(0, swapTot - (m.swap_free || 0));

  const c1 = card('pfkpi', `<div class="kph"><b>Processor Overview</b><small>${plural(cores, 'core')}${num(peak) ? ` · peak ${pct(peak)}` : ''}</small></div>
    <div class="kpv"><span class="xbig">${cpuNow == null ? '—' : cpuNow}</span>${cpuNow == null ? '' : '<span class="u">%</span>'}<span class="n">Uptime ${dur(up)}</span></div>
    <div class="pfbar"><i class="${cpuNow >= 90 ? 'crit' : cpuNow >= 75 ? 'warn' : ''}" style="width:${Math.min(100, cpuNow || 0)}%"></i></div>
    <div class="pfkv2"><div><span>1m / 5m / 15m Load</span><b>${ld.length ? ld.map(x => (+x).toFixed(2)).join(' / ') : (num(rs.load1) ? rs.load1.toFixed(2) : '—')}</b></div><div><span>Temperature</span><b>${tempC != null ? `${Math.round(tempC)} °C` : 'No hardware sensor'}</b></div></div>`);

  const c2 = card('pfkpi', `<div class="kph"><b>Memory Overview</b><small>${total ? `${Math.round(usedPct)}% used` : '—'}</small></div>
    <div class="kpv"><span class="xbig">${total ? mbn(used) : '—'}</span>${total ? `<span class="u">${mbu(used)}</span><span class="n">of ${mb(total)}</span>` : ''}</div>
    <div class="pfbar mem"><i class="${usedPct >= 90 ? 'crit' : usedPct >= 75 ? 'warn' : ''}" style="width:${Math.min(100, usedPct)}%"></i></div>
    <div class="pfkv2"><div><span>Available (Free + Recl)</span><b>${total ? `${mb(avail)} (${mb(free)} + ${mb(recl)})` : '—'}</b></div><div><span>Slab · Swap</span><b>${m.slab ? mb(m.slab) : '—'} · ${swapTot ? `${mb(swapUsed)}/${mb(swapTot)}` : 'None'}</b></div></div>`);

  const st = (L.D && L.D()) || {};
  const dg = obj(st.diagnostics);
  const devs = arr(st.devices);
  const active = arr(dg.active);
  const evs = arr(dg.events);
  const warnDevs = devs.filter(x => x && x.diag && x.diag.status === 'warn');
  const issueCnt = Math.max(active.length + warnDevs.reduce((n, x) => n + arr(x.diag && x.diag.issues).length, 0), Number(dg.affected_devices) || 0);
  const netWarn = dg.status === 'warn' || issueCnt > 0;
  const wanMs = dg.isp_ping_ms != null ? Math.round(dg.isp_ping_ms) : null;
  const baseMs = dg.baseline_ping_ms != null ? Math.round(dg.baseline_ping_ms) : null;
  const healthPct = netWarn ? Math.min(100, 45 + issueCnt * 18) : (wanMs != null ? Math.min(60, Math.max(12, Math.round(wanMs * 1.5))) : 15);
  const c3 = card('pfkpi', `<div class="kph"><b>Network Diagnostics Overview</b><small>${netWarn ? `${issueCnt} issue${issueCnt === 1 ? '' : 's'} active` : 'Healthy'}</small></div>
    <div class="kpv"><span class="xbig">${wanMs == null ? '—' : wanMs}</span>${wanMs == null ? '' : '<span class="u">ms</span>'}<span class="n">${baseMs != null ? `Baseline ~${baseMs} ms` : 'WAN ping'}</span></div>
    <div class="pfbar"><i class="${netWarn ? 'warn' : ''}" style="width:${healthPct}%"></i></div>
    <div class="pfkv2"><div><span>Active Alerts</span><b>${issueCnt} active</b></div><div><span>Logged Incidents</span><b>${evs.length} logged</b></div></div>`);

  return `<div class="pfoverview pfoverview-3">${c1}${c2}${c3}</div>`;
}

function toolbar(mode) {
  const capBusy = !!P.capturing;
  const capLabel = capBusy ? `Capturing (${P.capLeft || 30}s)...` : (P.capDone ? 'Download Diagnostics Again' : 'Capture Router Diagnostics (30s)');
  return `<div class="pftoolbar pf-mxv-bar">
    <div class="pfmode" role="group" aria-label="Focus mode">
      <button type="button" class="${mode === 'cpu' ? 'on' : ''}" data-pfs="cpu" aria-pressed="${mode === 'cpu'}">Processor</button>
      <button type="button" class="${mode === 'mem' ? 'on' : ''}" data-pfs="mem" aria-pressed="${mode === 'mem'}">Memory</button>
      <button type="button" class="${mode === 'net' ? 'on' : ''}" data-pfs="net" aria-pressed="${mode === 'net'}">Network Diagnostics</button>
    </div>
    <div class="pf-mxv-cap">
      ${P.capNote ? `<span class="dim small">${esc(P.capNote)}</span>` : ''}
      <button type="button" class="btn2 ghost" id="pfCaptureBtn" ${capBusy ? 'disabled' : ''}>${esc(capLabel)}</button>
    </div>
  </div>`;
}

function histHeader(isMem) {
  return `<div class="pfhist-hd">
    <h2>${isMem ? 'Memory Analytics &amp; History' : 'Processor Analytics &amp; History'}</h2>
    <select class="field pfrsel" id="pfRangeSel" aria-label="Time window">
      <option value="h"${P.range === 'h' ? ' selected' : ''}>Last hour</option>
      <option value="d"${P.range === 'd' ? ' selected' : ''}>Last 24 hours</option>
    </select>
  </div>`;
}

// the one warning this page gives: memory nearly gone, and where to look
function notice(d) {
  const m = obj(d.mem); if (!num(m.total) || !num(m.avail)) return '';
  if (m.avail > Math.max(32 * 1048576, m.total * 0.08)) return '';
  const big = arr(d.groups).filter(g => num(g.mem_bytes)).sort((a, b) => b.mem_bytes - a.mem_bytes)[0];
  return `<div class="inset xr act pfwarn" role="status">${SI.slow}<div><b><span class="sr">Problem: </span>Memory is nearly full: ${mb(m.avail)} left</b><small>The ${L.box()} may stop a program to free memory, which can drop Wi-Fi or the internet for a moment.${big ? ` ${esc(name(big.id))} uses the most, ${mb(big.mem_bytes)}.` : ''}</small></div>
    <button class="btn2 ghost" data-pfs="mem" data-pfgo>See what uses it</button></div>`;
}

function readings(d) {
  const m = obj(d.mem), s = obj(d.cpu_split);
  const cpu = [...arr(d.cpu_cores).map((value, i) => [`Core ${i + 1}`, value]),
    ['Programs', s.user], ['System', s.sys], ['Interrupts', s.irq], ['Idle', s.idle], ['Interrupts per second', d.intr_s, n => n.toLocaleString()]];
  const mem = [['Available', m.avail], ['Free', m.free], ['Buffers', m.buffers], ['Cached', m.cached],
    ['Kernel objects', m.slab], ['Reclaimable', m.sreclaim], ['Non-reclaimable', m.sunreclaim]];
  if (m.swap_total > 0 && num(m.swap_free)) mem.push(['Swap used', m.swap_total - m.swap_free]);
  const items = [], buttons = [];
  for (const [key, title, rows, format] of [['cpu', 'Processor details', cpu, pct], ['mem', 'Memory details', mem, mb]]) {
    const cells = rows.filter(([, value]) => num(value)).map(([label, value, fmt]) =>
      `<div><dt>${label}</dt><dd>${(fmt || format)(value)}</dd></div>`);
    if (!cells.length) continue;
    if (P.readings === key) items.push(...cells);
    buttons.push(`<button class="btn2 ghost" data-pfd="${key}" aria-expanded="${P.readings === key}" aria-controls="pfReadings">${title}<svg class="li" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`);
  }
  return buttons.length ? `<div class="pfdetails">${buttons.join('')}<dl id="pfReadings"${items.length ? '' : ' hidden'}>${items.join('')}</dl></div>` : '';
}

/* ---------- CPU KPI strip + chart ---------- */
function cpuKpis(d) {
  const cores = +d.cores || arr(d.cpu_cores).length || 4;
  const coreList = arr(d.cpu_cores).length ? arr(d.cpu_cores) : Array.from({ length: cores }, () => null);
  const sp = obj(d.cpu_split);
  const uPct = num(sp.user) ? sp.user : 0, sPct = num(sp.sys) ? sp.sys : 0, iPct = num(sp.irq) ? sp.irq : 0, idPct = num(sp.idle) ? sp.idle : Math.max(0, 100 - uPct - sPct - iPct);
  const up = num(d.uptime_s) ? d.uptime_s : rState().uptime_s;

  const k1 = card('pfkpi', `<div class="kph"><b>Per-Core Load</b><small>Core 0–${coreList.length - 1}</small></div>
    <div class="pfcores">${coreList.slice(0, 4).map((v, i) => `<div class="pfcore"><span>Core ${i}</span><i class="tr"><b style="width:${num(v) ? Math.min(100, Math.max(v > 0 ? 3 : 0, v)) : 0}%"></b></i><span>${num(v) ? pct(v) : '—'}</span></div>`).join('')}</div>`);

  const k2 = card('pfkpi', `<div class="kph"><b>CPU Time Split</b><small>User / Sys / IRQ</small></div>
    <div class="pfsplitbar" role="img" aria-label="CPU time split"><i style="flex:${Math.max(uPct, .5)};background:#3B82F6"></i><i style="flex:${Math.max(sPct, .5)};background:#F59E0B"></i><i style="flex:${Math.max(iPct, .5)};background:#EC4899"></i><i style="flex:${Math.max(idPct, 1)};background:var(--track)"></i></div>
    <div class="pfsleg">
      <span><i style="background:#3B82F6"></i>User<b>${num(sp.user) ? pct(uPct) : '—'}</b></span>
      <span><i style="background:#F59E0B"></i>System<b>${num(sp.sys) ? pct(sPct) : '—'}</b></span>
      <span><i style="background:#EC4899"></i>SoftIRQ/Wi-Fi<b>${num(sp.irq) ? pct(iPct) : '—'}</b></span>
      <span><i style="background:var(--t3);opacity:.4"></i>Idle<b>${num(sp.idle) ? pct(idPct) : '—'}</b></span>
    </div>`);

  const tempC = num(d.temp_c) ? d.temp_c : (num(rState().temp_c) ? rState().temp_c : null);
  const k3 = card('pfkpi', `<div class="kph"><b>Interrupts &amp; Thermal</b><small>${tempC != null ? 'Hardware sensor' : 'No sensor'}</small></div>
    <div class="kpv"><span class="xbig">${tempC != null ? Math.round(tempC) : (num(d.intr_s) ? d.intr_s.toLocaleString() : '—')}</span><span class="u">${tempC != null ? '°C' : (num(d.intr_s) ? '/sec' : '')}</span>${tempC != null && num(d.intr_s) ? `<span class="n">${d.intr_s.toLocaleString()} IRQ/s</span>` : ''}</div>
    <div class="pfkv2"><div><span>Hardware + SoftIRQ</span><b>${num(d.intr_s) ? `${d.intr_s.toLocaleString()} /sec` : 'Sampling…'}</b></div><div><span>Router uptime</span><b>${dur(up)}</b></div></div>`);

  return `<div class="pfkpis">${k1}${k2}${k3}</div>`;
}

function cpuChartCard(d, h) {
  const ids = shown(h), oth = others(h).length || arr(d.groups).some(g => !SLOT[g.id]);
  const legend = ids.map(id => `<span>${sw(id)}${esc(name(id))}</span>`).join('') + (oth ? `<span>${sw('sys')}Other services</span>` : '');
  return card('pftop', `<div class="th"><h2>Processor history</h2><span class="note">share of all cores ${RANGE[P.range]}</span><div class="pflg">${legend}</div></div>
    ${h.t.length >= 2 ? `<div class="pfplot" id="pfCpu"></div>` : `<div class="inset pfnone">${SI.off}<div>The chart fills in as the ${L.box()} keeps readings: the first points within ${P.range === 'h' ? 'two minutes' : 'ten minutes'}.</div></div>`}`);
}

/* ---------- Memory KPI strip + chart ---------- */
function memKpis(d) {
  const m = obj(d.mem), rs = rState();
  const total = m.total || rs.mem_total_bytes || 0;
  const avail = num(m.avail) ? m.avail : (num(rs.mem_avail_bytes) ? rs.mem_avail_bytes : 0);
  const free = Math.max(0, m.free || 0);
  const reclCache = num(m.buffers) || num(m.cached) ? Math.max(0, (m.buffers || 0) + (m.cached || 0) + (m.sreclaim || 0) - (m.files || 0)) : Math.max(0, m.cache || 0);

  const ct = d.conntrack || rs.conntrack || {};
  const slab = m.slab || 0, ctCount = num(ct.count) ? ct.count : null, ctMax = num(ct.max) ? ct.max : null;
  const ctPct = ctCount != null && ctMax ? Math.round(ctCount / ctMax * 100) : null;

  const st = obj(d.storage);
  let ov = st.overlay, usb = st.data;
  if (!ov && Array.isArray(rs.storage)) ov = rs.storage.find(s => s.tier === 'flash' || s.path === '/overlay');
  if (!usb && Array.isArray(rs.storage)) usb = rs.storage.find(s => s.tier === 'usb' || s.role === 'data');
  const ovFree = ov ? (num(ov.free) ? ov.free : ov.free_bytes) : null;
  const ovTot = ov ? (num(ov.total) ? ov.total : ov.total_bytes) : null;
  const usbFree = usb ? (num(usb.free) ? usb.free : usb.free_bytes) : null;
  const swapTot = num(m.swap_total) ? m.swap_total : 0, swapUsed = Math.max(0, swapTot - (m.swap_free || 0));

  const k1 = card('pfkpi', `<div class="kph"><b>Available Memory</b><small>Free + Cache</small></div>
    <div class="kpv"><span class="xbig">${total ? mbn(avail) : '—'}</span>${total ? `<span class="u">${mbu(avail)}</span>` : ''}</div>
    <div class="pfkv2"><div><span>Free pages</span><b>${mb(free)}</b></div><div><span>Reclaimable Cache / Buffers</span><b>${mb(reclCache)}</b></div></div>`);

  const k2 = card('pfkpi', `<div class="kph"><b>Kernel Slab &amp; Conntrack</b>${ctPct != null ? `<small>${ctPct}% table</small>` : ''}</div>
    <div class="kpv"><span class="xbig">${slab ? mbn(slab) : '—'}</span>${slab ? `<span class="u">${mbu(slab)} Slab</span>` : ''}</div>
    <div class="pfkv2"><div><span>SRecl / SUnrecl</span><b>${slab ? `${mb(m.sreclaim || 0)} / ${mb(m.sunreclaim || 0)}` : '—'}</b></div><div><span>nf_conntrack</span><b>${ctCount != null ? `${ctCount.toLocaleString()} / ${ctMax ? ctMax.toLocaleString() : '—'}` : '—'}</b></div></div>`);

  const k3 = card('pfkpi', `<div class="kph"><b>USB Storage &amp; /overlay</b><small>/srv/lookout</small></div>
    <div class="kpv"><span class="xbig">${ovFree != null ? mbn(ovFree) : '—'}</span>${ovFree != null ? `<span class="u">${mbu(ovFree)} flash free</span>` : ''}</div>
    <div class="pfkv2"><div><span>USB / Swap</span><b>${usbFree != null ? mb(usbFree) + ' free' : '—'} · ${swapTot ? `${mb(swapUsed)}/${mb(swapTot)}` : 'No swap'}</b></div><div><span>/overlay total</span><b>${ovTot ? mb(ovTot) : '—'}</b></div></div>`);

  return `<div class="pfkpis">${k1}${k2}${k3}</div>`;
}

function memChartCard(d, h) {
  const m = obj(d.mem), maxMem = h.mem.length ? Math.max(...h.mem) : null;
  return card('pftop', `<div class="th"><h2>Memory history</h2><span class="note">dashed line: all ${mb(m.total || 0)} · ${RANGE[P.range]}${maxMem != null ? ` · peak ${kb(maxMem)}` : ''}</span></div>
    ${h.t.length >= 2 ? `<div class="pfplot" id="pfMem"></div>` : `<div class="inset pfnone">${SI.off}<div>The chart fills in as the ${L.box()} keeps readings: the first points within ${P.range === 'h' ? 'two minutes' : 'ten minutes'}.</div></div>`}`);
}

/* ---------- Exclusive Services Tables ---------- */
const bar = (v, of) => `<span class="pfm" aria-hidden="true"><i style="width:${of > 0 ? Math.min(100, Math.max(v > 0 ? 2 : 0, v / of * 100)) : 0}%"></i></span>`;
const pidLabel = g => { const p0 = arr(g.top)[0]; return p0 && p0.pid ? `<span class="pidtag">PID ${p0.pid}${+g.n > 1 ? ` +${+g.n - 1}` : ''}</span>` : ''; };

function servicesCpu(d, h) {
  const n = h.t.length, wLbl = P.range === 'h' ? '1h' : '24h';
  const avgP = id => n ? arr(h.g[id]).reduce((a, v) => a + (+v || 0), 0) / n : null;
  const peakP = (id, nowV) => {
    const vals = arr(h.g[id]).map(v => +v || 0);
    if (num(nowV)) vals.push(nowV);
    return vals.length ? Math.max(...vals) : null;
  };
  const rows = arr(d.groups).slice().sort((a, b) => (b.cpu_pct || 0) - (a.cpu_pct || 0) || (b.mem_bytes || 0) - (a.mem_bytes || 0));
  const row = g => {
    const on = P.open === g.id, a = avgP(g.id), pk = peakP(g.id, g.cpu_pct), pid = `pfp-${g.id.replace(/[^a-z0-9]/gi, '_')}`;
    return `<li class="pfr${on ? ' open' : ''}"><button class="pfb" data-pfo="${esc(g.id)}" aria-expanded="${on}" aria-controls="${pid}">
      <span class="c1">${sw(g.id)}<span class="nm"><b>${esc(name(g.id))}${pidLabel(g)}</b><small>${esc(what(g.id))}</small></span></span>
      <span class="c2">${bar(g.cpu_pct || 0, 100)}<span class="nv2">${pct(g.cpu_pct)}</span></span>
      <span class="c3"><span class="nv2 dim">${a == null ? '—' : pct(a)}</span></span>
      <span class="c4"><span class="nv2">${pk == null ? '—' : pct(pk)}</span></span>
      ${CHEV}</button>
      <div id="${pid}"${on ? '' : ' hidden'}>${on ? procsCpu(g) : ''}</div></li>`;
  };
  return card('pfsvc', `<div class="th"><h2>Services · Processor</h2><span class="note">live CPU, ${wLbl} average &amp; peak spike</span></div>
    <div class="pftab mode-cpu" id="pfSvc"><div class="pfh" aria-hidden="true"><span>Service / PID</span><span class="c2h">Live CPU %</span><span class="c3">${wLbl} Avg CPU %</span><span class="c4">Peak Spike %</span><span></span></div>
    <ul aria-label="Services by processor">${rows.map(row).join('')}</ul></div>`);
}

function procsCpu(g) {
  const desc = `<p class="pfd">${esc(what(g.id))}.</p>`;
  if (g.id === 'net') return `<div class="pfp">${desc}<p>The ${L.box()} processes incoming/outgoing packets directly inside kernel softirq &amp; NAPI threads.</p></div>`;
  const l = arr(g.top);
  return `<div class="pfp">${desc}${l.length ? `<table><thead><tr><th>PID</th><th>Program</th><th class="r">Live CPU %</th></tr></thead><tbody>
    ${l.map(p => `<tr><td><code>${p.pid || '—'}</code></td><td><code>${esc(p.name)}</code></td><td class="r">${pct(p.cpu_pct)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${+g.n > l.length ? `<p>${plural(+g.n, 'program')} in all; the busiest ${l.length} are listed.</p>` : ''}</div>`;
}

function groupRss(g) {
  const l = arr(g.top);
  const sumRss = l.reduce((s, p) => s + (num(p.rss_bytes) ? p.rss_bytes : (num(p.mem_bytes) ? p.mem_bytes : 0)), 0);
  return sumRss > 0 ? Math.max(sumRss, g.mem_bytes || 0) : (num(g.mem_bytes) ? g.mem_bytes : 0);
}
const attrLabel = (g, p) => {
  if (g.id === 'net' || (p && KTHREAD_RE.test(p.name || ''))) return 'Kernel / Slab';
  if (g.id === 'sys') return 'Core / Services';
  return 'Service RSS';
};

function servicesMem(d) {
  const total = obj(d.mem).total || 1;
  const rows = arr(d.groups).slice().sort((a, b) => groupRss(b) - groupRss(a) || (b.cpu_pct || 0) - (a.cpu_pct || 0));
  const row = g => {
    const on = P.open === g.id, rss = groupRss(g), pid = `pfp-${g.id.replace(/[^a-z0-9]/gi, '_')}`;
    const ramPct = rss > 0 ? (rss / total * 100) : null;
    const isKernel = g.id === 'net' || !rss;
    return `<li class="pfr${on ? ' open' : ''}"><button class="pfb" data-pfo="${esc(g.id)}" aria-expanded="${on}" aria-controls="${pid}">
      <span class="c1">${sw(g.id)}<span class="nm"><b>${esc(name(g.id))}${pidLabel(g)}</b><small>${esc(what(g.id))}</small></span></span>
      <span class="c2">${isKernel ? '<span class="nv2 dim">Kernel</span>' : `${bar(rss, total)}<span class="nv2">${mb(rss)}</span>`}</span>
      <span class="c3"><span class="nv2">${ramPct == null ? '—' : pct(ramPct)}</span></span>
      <span class="c4"><span class="nv2 dim">${attrLabel(g)}</span></span>
      ${CHEV}</button>
      <div id="${pid}"${on ? '' : ' hidden'}>${on ? procsMem(g, total) : ''}</div></li>`;
  };
  return card('pfsvc', `<div class="th"><h2>Services · Memory</h2><span class="note">resident memory &amp; kernel/slab attribution</span></div>
    <div class="pftab mode-mem" id="pfSvc"><div class="pfh" aria-hidden="true"><span>Service / PID</span><span class="c2h">RSS Memory</span><span class="c3">% of RAM</span><span class="c4">Attribution</span><span></span></div>
    <ul aria-label="Services by memory">${rows.map(row).join('')}</ul></div>`);
}

function procsMem(g, total) {
  const desc = `<p class="pfd">${esc(what(g.id))}.</p>`;
  if (g.id === 'net') return `<div class="pfp">${desc}<p>Packet routing runs inside kernel threads and slab buffers (counted under Core system &amp; Kernel Slab).</p></div>`;
  const l = arr(g.top);
  return `<div class="pfp">${desc}${l.length ? `<table><thead><tr><th>PID</th><th>Program</th><th class="r">RSS Memory</th><th class="r">% RAM</th><th class="r">Attribution</th></tr></thead><tbody>
    ${l.map(p => { const r = num(p.rss_bytes) ? p.rss_bytes : p.mem_bytes;
      const isK = !num(r) || KTHREAD_RE.test(p.name || '');
      return `<tr><td><code>${p.pid || '—'}</code></td><td><code>${esc(p.name)}</code></td><td class="r">${isK ? '<span class="dim">Kernel</span>' : mb(r)}</td><td class="r">${isK ? '—' : pct(r / total * 100)}</td><td class="r dim">${attrLabel(g, p)}</td></tr>`; }).join('')}</tbody></table>` : ''}
    ${+g.n > l.length ? `<p>${plural(+g.n, 'program')} in all; the largest ${l.length} are listed.</p>` : ''}</div>`;
}

// where memory goes breakdown card
function memory(d) {
  const m = obj(d.mem); if (!num(m.total)) return '';
  const free = Math.max(0, m.free || 0), cache = Math.max(0, m.cache || 0), avail = num(m.avail) ? m.avail : free + cache;
  const used = [['services', 'Services', 'The services listed on this page', 'var(--pm1)'], ['files', 'Files in memory', 'Temporary files (/tmp), kept until a restart', 'var(--pm2)'],
    ['core', 'Core system / Slab', 'Kernel slab, Wi-Fi rings and nf_conntrack state', 'var(--pm3)']]
    .map(([k, l, s, c]) => ({ k, l, s, c, v: Math.max(0, +m[k] || 0) }));
  const seg = [...used.map(p => `<i style="flex:${p.v};background:${p.c}"></i>`), cache > 0 ? `<i class="hat" style="flex:${cache}"></i>` : '', free > 0 ? `<i class="fr" style="flex:${free}"></i>` : ''];
  return card('pfmem', `<div class="th"><h2>Where memory goes</h2></div>
    <div class="pfsplit" role="img" aria-label="${esc(used.map(p => `${p.l} ${mb(p.v)}`).join(', ') + `, available ${mb(avail)}`)}">${seg.join('')}</div>
    <div class="pfmr">${used.map(p => `<div><i class="psw" style="background:${p.c}" aria-hidden="true"></i><span>${p.l}<small>${p.s}</small></span><em>${mb(p.v)}</em></div>`).join('')}
      <div><i class="psw av" aria-hidden="true"><i class="hat"></i><i class="fr"></i></i><span>Available<small>${mb(free)} free + ${mb(cache)} reclaimable cache/buffers</small></span><em>${mb(avail)}</em></div></div>`);
}

function peaks(h, isMem) {
  const n = h.t.length; if (n < 2) return card('pfpk', `<div class="th"><h2>Busiest moments</h2><span class="note">${RANGE[P.range]}</span></div><p class="note pfq">Waiting for enough history points.</p>`);
  if (isMem) {
    const mTot = obj(doc().mem).total / 1024 || 1;
    const sorted = h.mem.map((v, i) => i).sort((a, b) => h.mem[b] - h.mem[a]);
    const med = h.mem.slice().sort((a, b) => a - b)[Math.floor(n / 2)];
    const pick = [];
    for (const i of sorted) { if (pick.every(j => Math.abs(j - i) > 3)) pick.push(i); if (pick.length === 3) break; }
    return card('pfpk', `<div class="th"><h2>Busiest moments</h2><span class="note">${RANGE[P.range]}</span></div>
      ${pick.length ? `<ul class="pfpl">${pick.map(i => `<li><button data-pfi="${i}" aria-label="${esc(`${clock(h.t[i])}: ${kb(h.mem[i])} used. Show in chart`)}"><span class="t">${clock(h.t[i])}</span><span class="w"><i class="psw" style="background:var(--pm1)" aria-hidden="true"></i><span>Peak RAM<small>${Math.round(h.mem[i] / mTot * 100)}% of total · median ${kb(med)}</small></span></span><em>${kb(h.mem[i])}</em>${CHEV}</button></li>`).join('')}</ul>`
      : `<p class="note pfq">Memory stayed steady near ${kb(med)} ${RANGE[P.range]}.</p>`}`);
  }
  const sorted = h.cpu.map((v, i) => i).sort((a, b) => h.cpu[b] - h.cpu[a]), med = h.cpu.slice().sort((a, b) => a - b)[Math.floor(n / 2)];
  const pick = [];
  for (const i of sorted) { if (h.cpu[i] < Math.max(10, med * 1.5 + 3)) break; if (pick.every(j => Math.abs(j - i) > 3)) pick.push(i); if (pick.length === 3) break; }
  const topId = i => Object.keys(h.g).reduce((a, id) => gv(h, id, i) > gv(h, a, i) ? id : a, Object.keys(h.g)[0] || 'sys');
  return card('pfpk', `<div class="th"><h2>Busiest moments</h2><span class="note">${RANGE[P.range]}</span></div>
    ${pick.length ? `<ul class="pfpl">${pick.map(i => { const id = topId(i);
      return `<li><button data-pfi="${i}" aria-label="${esc(`${clock(h.t[i])}: ${pct(h.cpu[i])} busy, ${name(id)} used ${pct(gv(h, id, i))}. Show in the chart`)}"><span class="t">${clock(h.t[i])}</span><span class="w">${sw(id)}<span>${esc(name(id))}<small>${pct(gv(h, id, i))} of the processor</small></span></span><em>${pct(h.cpu[i])}</em>${CHEV}</button></li>`; }).join('')}</ul>`
    : `<p class="note pfq">No spikes: the processor stayed near ${pct(med)} ${RANGE[P.range]}.</p>`}`);
}

/* ---------- charts (drawn exclusively for active mode) ---------- */
const PAD = { l: 6, r: 54, t: 18, b: 24 };
function frame(h, el, ht) {
  const w = Math.max(240, el.clientWidth || 600), iw = w - PAD.l - PAD.r, ih = ht - PAD.t - PAD.b, sec = h.sec;
  const { t0, t1 } = h, x = t => PAD.l + (t - t0) / Math.max(1, t1 - t0) * iw;
  return { w, ht, iw, ih, sec, t0, t1, x };
}
function runs(h) { const out = []; let cur = [];
  h.t.forEach((t, i) => { if (cur.length && t - h.t[cur[cur.length - 1]] > h.sec * 1.5) { out.push(cur); cur = []; } cur.push(i); }); if (cur.length) out.push(cur); return out; }
function xticks(f) {
  const step = P.range === 'h' ? (f.iw < 420 ? 1800 : 900) : (f.iw < 640 ? 6 : 3) * 3600, off = new Date().getTimezoneOffset() * 60;
  let out = '', last = -1e9;
  for (let t = Math.ceil((f.t0 - off) / step) * step + off; t <= f.t1; t += step) {
    const x = f.x(t); if (x < PAD.l + 28 || x > PAD.l + f.iw - 28 || x - last < 72) continue;
    last = x; out += `<text class="tk" x="${x.toFixed(1)}" y="${f.ht - 6}" text-anchor="middle">${clock(t, true)}</text>`;
  }
  return out;
}
function holes(h) {
  const rs = runs(h), out = [];
  if (h.t.length && h.t[0] - h.t0 > h.sec * 1.5) out.push([h.t0, h.t[0]]);
  for (let k = 1; k < rs.length; k++) out.push([h.t[rs[k - 1][rs[k - 1].length - 1]] + h.sec, h.t[rs[k][0]]]);
  return out;
}
function shade(f, h) {
  return holes(h).map(([p, q]) => `<rect class="hole" x="${f.x(p).toFixed(1)}" y="${PAD.t}" width="${Math.max(1, f.x(q) - f.x(p)).toFixed(1)}" height="${f.ih}"/>`).join('');
}
function gaps(f, h) {
  let out = '';
  for (const [a, b] of holes(h).map(([p, q]) => [f.x(p), f.x(q)]))
    if (b - a >= 76) out += `<text class="gap" x="${((a + b) / 2).toFixed(1)}" y="${(PAD.t + f.ih / 2 + 4).toFixed(1)}" text-anchor="middle">No readings</text>`;
  return out;
}
const outline = (f, h, run, y) => [f.x(h.t[run[0]]), ...run.map(i => f.x(h.t[i] + h.sec / 2)), f.x(h.t[run[run.length - 1]] + h.sec)]
  .map((x, j) => `${x.toFixed(1)},${y(Math.max(0, Math.min(run.length - 1, j - 1))).toFixed(1)}`);

function charts(h, isMem) {
  const ce = $('pfCpu'), me = $('pfMem');
  const small = innerWidth < 760;
  const span = P.range === 'h' ? 'the last hour' : 'the last 24 hours';

  if (!isMem && ce) {
    const fc = frame(h, ce, small ? 165 : 205);
    const maxCpu = Math.max(...h.cpu, 1), ymax = maxCpu <= 20 ? 25 : maxCpu <= 45 ? 50 : 100;
    const yc = v => PAD.t + fc.ih - Math.min(v, ymax) / ymax * fc.ih;
    let s = '';
    for (let v = 0, step = ymax === 25 ? 5 : ymax === 50 ? 10 : 25; v <= ymax; v += step) {
      s += `<line class="gl" x1="${PAD.l}" x2="${PAD.l + fc.iw}" y1="${yc(v)}" y2="${yc(v)}"/><text class="tk" x="${fc.w - 4}" y="${yc(v) + 4}" text-anchor="end">${v}%</text>`;
    }
    s += shade(fc, h);
    const series = [...shown(h).map(id => ({ id, at: i => gv(h, id, i) })), { id: 'sys', at: i => otherAt(h, i) }];
    for (const run of runs(h)) {
      const acc = run.map(() => 0);
      for (const se of series) {
        const lo = acc.slice(); run.forEach((i, k) => acc[k] += se.at(i));
        if (acc.every((v, k) => v === lo[k])) continue;
        const hi = acc.slice();
        s += `<path class="band" fill="${col(se.id)}" d="M${outline(fc, h, run, k => yc(hi[k])).join('L')}L${outline(fc, h, run, k => yc(lo[k])).reverse().join('L')}Z"/>`;
      }
    }
    if (h.cpu.length) {
      const pi = h.cpu.indexOf(Math.max(...h.cpu)), px = fc.x(h.t[pi] + h.sec / 2), py = yc(h.cpu[pi]);
      s += `<circle class="pk" cx="${px}" cy="${py}" r="3.5"/><text class="pkl" x="${Math.min(PAD.l + fc.iw - 22, Math.max(PAD.l + 22, px))}" y="${Math.max(12, py - 7)}" text-anchor="middle">${pct(h.cpu[pi])}</text>`;
    }
    ce.innerHTML = `<svg viewBox="0 0 ${fc.w} ${fc.ht}" width="${fc.w}" height="${fc.ht}" role="img" aria-label="Processor use by service over ${span}, peak ${pct(maxCpu)}.">${s}${gaps(fc, h)}${xticks(fc)}<line class="xh" y1="${PAD.t}" y2="${PAD.t + fc.ih}" visibility="hidden"/></svg><div class="pftip" hidden></div>`;
    bindChart(ce, fc, h);
  }

  if (isMem && me) {
    const fm = frame(h, me, small ? 165 : 205);
    const maxMem = h.mem.length ? Math.max(...h.mem) : 0;
    const total = obj(doc().mem).total / 1024 || Math.max(maxMem * 1.2, 1), ym = v => PAD.t + fm.ih - v / total * fm.ih;
    let m = '';
    const mt = total >= 4e5 ? 2e5 : total >= 2e5 ? 1e5 : 5e4, last = Math.floor((total - 1) / mt) * mt;
    for (let v = 0; v < total; v += mt) m += `<line class="gl" x1="${PAD.l}" x2="${PAD.l + fm.iw}" y1="${ym(v)}" y2="${ym(v)}"/><text class="tk" x="${fm.w - 4}" y="${ym(v) + 4}" text-anchor="end">${Math.round(v / 1000)}${v === last && v ? ' MB' : ''}</text>`;
    m += `<line class="cap" x1="${PAD.l}" x2="${PAD.l + fm.iw}" y1="${ym(total)}" y2="${ym(total)}"/>`;
    m += shade(fm, h);
    for (const run of runs(h)) {
      const pts = outline(fm, h, run, k => ym(h.mem[run[k]]));
      m += `<path class="mf" d="M${pts.join('L')}L${fm.x(h.t[run[run.length - 1]] + h.sec)},${ym(0)}L${fm.x(h.t[run[0]])},${ym(0)}Z"/><path class="ml" d="M${pts.join('L')}"/>`;
    }
    if (h.mem.length) {
      const pi = h.mem.indexOf(maxMem), px = fm.x(h.t[pi] + h.sec / 2), py = ym(h.mem[pi]);
      m += `<circle class="pk" cx="${px}" cy="${py}" r="3.5"/><text class="pkl" x="${Math.min(PAD.l + fm.iw - 28, Math.max(PAD.l + 28, px))}" y="${Math.max(12, py - 7)}" text-anchor="middle">${kb(h.mem[pi])}</text>`;
    }
    me.innerHTML = `<svg viewBox="0 0 ${fm.w} ${fm.ht}" width="${fm.w}" height="${fm.ht}" role="img" aria-label="Memory used over ${span}, in MB">${m}${gaps(fm, h)}${xticks(fm)}<line class="xh" y1="${PAD.t}" y2="${PAD.t + fm.ih}" visibility="hidden"/></svg><div class="pftip" hidden></div>`;
    bindChart(me, fm, h);
  }

  const target = isMem ? me : ce;
  if (target && P.hi != null && P.hi < h.t.length) show(h, P.hi, target);
}

function bindChart(el, f, h) {
  el.onpointermove = e => {
    const r = el.getBoundingClientRect(), t = f.t0 + (e.clientX - r.left - PAD.l) / f.iw * (f.t1 - f.t0);
    const hole = holes(h).find(([a, b]) => t >= a && t < b);
    if (hole) { P.hi = null; show(h, null); return showHole(el, f, hole, e.clientX - r.left); }
    let i = 0; h.t.forEach((x, j) => { if (Math.abs(x + h.sec / 2 - t) < Math.abs(h.t[i] + h.sec / 2 - t)) i = j; });
    show(h, i, el);
  };
  el.onpointerleave = () => { P.hi = null; show(h, null); };
}

function showHole(el, f, [a, b], x) {
  const tip = el.querySelector('.pftip'); if (!tip) return;
  tip.innerHTML = `<div class="h"><span>No readings</span></div><div class="rw"><span>${clock(a)} to ${clock(b)}</span></div>`;
  tip.hidden = false;
  const tw = tip.offsetWidth; tip.style.left = Math.max(4, Math.min(f.iw + PAD.l - tw - 4, x + 14 + tw > f.iw + PAD.l ? x - tw - 14 : x + 14)) + 'px';
}

function show(h, i, on) {
  P.hi = i;
  for (const [id, f] of [['pfCpu', 0], ['pfMem', 1]]) {
    const el = $(id); if (!el) continue;
    const xh = el.querySelector('.xh'), tip = el.querySelector('.pftip');
    if (i == null) { xh.setAttribute('visibility', 'hidden'); tip.hidden = true; continue; }
    const iw = el.clientWidth - PAD.l - PAD.r, x = PAD.l + (h.t[i] + h.sec / 2 - h.t0) / Math.max(1, h.t1 - h.t0) * iw;
    xh.setAttribute('x1', x); xh.setAttribute('x2', x); xh.setAttribute('visibility', 'visible');
    if (el !== on) { tip.hidden = true; continue; }
    if (f === 0) {
      const named = shown(h).filter(k => gv(h, k, i) >= 0.05).sort((a, b) => gv(h, b, i) - gv(h, a, i));
      const sub = others(h).filter(k => gv(h, k, i) >= 0.05).sort((a, b) => gv(h, b, i) - gv(h, a, i)).slice(0, 3);
      tip.innerHTML = `<div class="h"><span>${clock(h.t[i])}</span><span>${pct(h.cpu[i])}</span></div>`
        + named.map(k => `<div class="rw">${sw(k)}<span>${esc(name(k))}</span><em>${pct(gv(h, k, i))}</em></div>`).join('')
        + (otherAt(h, i) >= 0.05 ? `<div class="rw">${sw('sys')}<span>Other services</span><em>${pct(otherAt(h, i))}</em></div>` + sub.map(k => `<div class="rw sub"><span>${esc(name(k))}</span><em>${pct(gv(h, k, i))}</em></div>`).join('') : '');
    } else {
      const tot = obj(doc().mem).total;
      tip.innerHTML = `<div class="h"><span>${clock(h.t[i])}</span><span>${kb(h.mem[i])}</span></div>${tot ? `<div class="rw"><span>of ${mb(tot)}</span><em>${Math.round(h.mem[i] * 1024 / tot * 100)}%</em></div>` : ''}`;
    }
    tip.hidden = false;
    const tw = tip.offsetWidth; tip.style.left = Math.max(4, Math.min(iw + PAD.l - tw - 4, x + 14 + tw > iw + PAD.l ? x - tw - 14 : x + 14)) + 'px';
  }
}

/* ---------- wiring ---------- */
const sb = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
function draw() { if (Date.now() - P.at >= 10000) poll(); paint(); }
document.addEventListener('click', e => {
  const t = e.target; if (!t.closest || !t.closest('#v-perf')) return;
  const details = t.closest('[data-pfd]');
  if (details) {
    const key = details.dataset.pfd;
    P.readings = P.readings === key ? null : key;
    paint(true);
    document.querySelector(`[data-pfd="${key}"]`)?.focus({ preventScroll: true });
    return;
  }
  const r = t.closest('[data-pfr]'); if (r) { P.range = r.dataset.pfr; P.hi = null; P.drawn = null; return paint(true); }
  const capBtn = t.closest('#pfCaptureBtn');
  if (capBtn) {
    if (P.capturing) return;
    if (P.capDone && P.lastReportText) {
      const blob = new Blob([P.lastReportText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lookout-mxv-router-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return;
    }

    P.capturing = true;
    P.capDone = false;
    P.capLeft = 30;
    P.capSamples = 0;
    P.capNote = '30s capture running...';
    paint(true);

    const startedAt = new Date().toISOString();
    const samples = [];

    const sampleOnce = async () => {
      const ts = new Date().toISOString();
      let stateSnap = null;
      try {
        const r = await fetch('api/x?op=state&fast=1', { cache: 'no-store', credentials: 'same-origin' });
        stateSnap = r.ok ? await r.json() : { httpStatus: r.status };
      } catch (err) {
        stateSnap = { error: String(err) };
      }
      samples.push({ ts, perf: P.data || null, state: stateSnap });
      P.capSamples = samples.length;
    };

    sampleOnce();

    const secTimer = setInterval(() => {
      if (!P.capturing) { clearInterval(secTimer); return; }
      P.capLeft = Math.max(0, (P.capLeft || 30) - 1);
      if (P.capLeft > 0 && P.capLeft % 3 === 0) sampleOnce();
      if (P.capLeft > 0) {
        paint(true);
      } else {
        clearInterval(secTimer);
        sampleOnce().then(() => {
          const completedAt = new Date().toISOString();
          const st = (L.D && L.D()) || {};
          const dg = obj(st.diagnostics);
          const lines = [
            '====================================================================',
            'LOOKOUT MXV COMPLETE ROUTER DIAGNOSTICS REPORT (30-SECOND CAPTURE)',
            '====================================================================',
            `Started At:      ${startedAt}`,
            `Completed At:    ${completedAt}`,
            `Samples Taken:   ${samples.length} (3s interval over 30s)`,
            `Router WAN Ping: ${dg.isp_ping_ms != null ? dg.isp_ping_ms + ' ms (baseline ~' + (dg.baseline_ping_ms || '?') + ' ms)' : 'N/A'}`,
            `Diag Status:     ${dg.status || 'unknown'} (affected devices: ${dg.affected_devices || 0})`,
            '',
            '--- ACTIVE DIAGNOSTIC ALERTS ---',
            JSON.stringify(dg.active || [], null, 2),
            '',
            '--- RECENT DIAGNOSTIC INCIDENTS ---',
            JSON.stringify(dg.events || [], null, 2),
            '',
            '--- TIMESTAMPED 30s TELEMETRY SAMPLES (PERF + STATE) ---',
            JSON.stringify(samples, null, 2),
            ''
          ];
          P.lastReportText = lines.join('\n');
          P.capturing = false;
          P.capDone = true;
          P.capSamples = samples.length;
          P.capNote = `Saved ${samples.length} samples`;
          paint(true);

          const blob = new Blob([P.lastReportText], { type: 'text/plain;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `lookout-mxv-router-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 2000);
        });
      }
    }, 1000);
    return;
  }
  const s = t.closest('[data-pfs]'); if (s) { P.sort = s.dataset.pfs; P.open = null; P.hi = null; P.drawn = null; paint(true); if (s.hasAttribute('data-pfgo')) $('pfSvc')?.scrollIntoView({ block: 'start', behavior: sb() }); return; }
  const o = t.closest('[data-pfo]'); if (o) { P.open = P.open === o.dataset.pfo ? null : o.dataset.pfo; return paint(true); }
  const k = t.closest('[data-pfi]'); if (k) { const el = $(P.sort === 'mem' ? 'pfMem' : 'pfCpu'); if (el) { el.scrollIntoView({ block: 'nearest', behavior: sb() }); show(hist(), +k.dataset.pfi, el); } }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t && t.id === 'pfRangeSel') { P.range = t.value; P.hi = null; P.drawn = null; t.blur(); paint(true); }
});
addEventListener('resize', () => { if (P.data && document.querySelector('#v-perf.on')) { $('pfBody').__h = null; P.drawn = null; paint(true); } });
function clear() {
  if (P.busy || P.data || P.at) {
    P.epoch++;
    P.busy = false; P.data = P.rev = P.open = P.hi = P.readings = null;
    P.at = 0; P.err = '';
    put('pfBody', '');
  }
}
window.LK_PERF = { draw, clear, data: () => P.data };
})();
