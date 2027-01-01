/* lookout Performance: exclusive Processor vs Memory vs Network Diagnostics views,
   3-card system overview, and 30s zero-flash-write diagnostics capture
   (api op=perf, lib/lookout/analytics/perf.lua). */
(() => {
const L = window.LK; if (!L) return;
const { $, esc, arr, obj, plural, SI } = window.LOOKOUT_KIT, { call, say } = window.LOOKOUT_CALL;
const CAP_REDACT_KEY = 'lookout_capture_redact';
const loadCapRedact = () => {
  try {
    const v = localStorage.getItem(CAP_REDACT_KEY);
    return v === null ? true : v !== '0' && v !== 'false';
  } catch { return true; }
};
const saveCapRedact = on => {
  try { localStorage.setItem(CAP_REDACT_KEY, on ? '1' : '0'); } catch {}
};
const P = { epoch: 0, data: null, at: 0, rev: null, busy: false, err: '', range: 'h', sort: 'cpu', open: null, hi: null, capRedact: loadCapRedact(), lastRawCaptureJson: null };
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
async function poll(force) {
  if (P.busy && !force) return;
  P.busy = true;
  const epoch = P.epoch;
  try {
    const req = call('x', 'perf', null, null, { rev: P.data && !force ? P.rev : null, onRev: r => { if (epoch === P.epoch) P.rev = r; } });
    const j = await Promise.race([req, new Promise((_, rej) => setTimeout(() => rej(new Error('Request timed out after 8s')), 8000))]);
    if (epoch !== P.epoch) return;
    if (j !== null) {
      if (j.disabled) { P.data = null; P.err = 'Performance Monitoring is off. Enable it in System → Storage & Features.'; }
      else { P.data = j; P.err = ''; }
    } else {
      P.err = '';
    }
  }
  catch (f) { if (epoch !== P.epoch) return; if (f.kind !== 'auth') P.err = f.message || say(f); }
  P.busy = false; P.at = P.data || P.err ? Date.now() : 0; paint(true);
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
const card = (cls, inner, wk) => `<div class="card2 ${cls}"${wk ? ` data-widget-key="${wk}"` : ''}>${inner}</div>`;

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
    : `<div class="v2-empty-mid"><div style="padding:10px 14px;border-radius:10px;background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.22);font-size:12px;color:#15803d;text-align:center;">${okMsg}</div></div>`;

  const renderIncList = (items, emptyMsg) => items.length
    ? items.slice(0, 10).map(e => {
        const dt = e.ts ? new Date(e.ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
        return `<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid rgba(128,128,128,.14);font-size:11.5px;">` +
          `<div style="min-width:0;"><b>${esc(e.title)}</b><div class="dim small">${esc(e.detail)}</div></div>` +
          `<span class="dim small nowrap">${esc(dt)}</span></div>`;
      }).join('')
    : `<div class="v2-empty-mid"><p class="dim small" style="margin:0;text-align:center;">${emptyMsg}</p></div>`;

  const subCard = (wid, title, countTxt, bodyHtml) =>
    `<div class="card2 v2-diag-pair" data-wid="${wid}" data-widget-key="${wid}" style="margin:0;padding:14px 16px;min-width:0;display:flex;flex-direction:column;">` +
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;flex:none;">` +
    `<b style="font-size:13px;">${title}</b><span class="dim small">${countTxt}</span></div>` +
    `<div class="v2-diag-list">${bodyHtml}</div></div>`;

  const netHdr = `<div class="card2" data-wid="diag_health_ov" data-widget-key="diag_health_ov" style="margin:0;padding:14px 16px;">` +
    `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">` +
    `<div><b style="font-size:14px;">Network Health &amp; Latency Diagnostics</b>` +
    `<div class="dim small" style="margin-top:2px;">${pingInfo}${staInfo}</div></div>` +
    `<span style="padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:${badgeBg};color:${badgeCol};">${badgeTxt}</span>` +
    `</div></div>`;

  return `${netHdr}` +
    subCard('diag_lat_alerts', 'Active Latency &amp; Bufferbloat Alerts', `${latAlerts.length} active`, renderAlertList(latAlerts, 'No active WAN bufferbloat or hop-latency spikes.')) +
    subCard('diag_link_alerts', 'Active Wi-Fi Link &amp; Retry Alerts', `${linkAlerts.length} active`, renderAlertList(linkAlerts, 'All Wi-Fi PHY link rates and retry ratios are normal.')) +
    subCard('diag_lat_inc', 'Recent Latency Incidents', `${latEvs.length} logged`, renderIncList(latEvs, 'No recent ping or device latency spikes logged.')) +
    subCard('diag_link_inc', 'Recent Link &amp; Retry Incidents', `${linkEvs.length} logged`, renderIncList(linkEvs, 'No recent Wi-Fi rate drops or retry bursts logged.'));
}

function paint(force) {
  const d = doc();
  const mode = P.sort === 'mem' ? 'mem' : (P.sort === 'net' ? 'net' : 'cpu'), isMem = mode === 'mem';
  if (mode === 'net') {
    const capPct = P.capturing ? Math.min(100, Math.max(4, Math.round(((30 - (P.capLeft || 0)) / 30) * 100))) : (P.capDone ? 100 : 0);
    const capBanner = (P.capturing || P.capDone)
      ? `<div class="card2" id="pfCapBanner" style="margin:0;padding:12px 14px;border:1px solid ${P.capturing ? 'rgba(37,99,235,.35)' : 'rgba(22,163,74,.35)'};background:${P.capturing ? 'rgba(37,99,235,.07)' : 'rgba(22,163,74,.08)'};">` +
        `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:8px;">` +
        `<b style="font-size:13px;color:${P.capturing ? '#1d4ed8' : '#15803d'};">${P.capturing ? `Capturing complete router diagnostics for 30 seconds — ${P.capLeft}s remaining` : `Diagnostic capture complete (${P.capSamples || 11} samples) — Report downloaded`}</b>` +
        `<span class="dim small">${P.capturing ? 'Sampling WAN latency, Wi-Fi links, CPU &amp; memory every 3s...' : 'Click "Download Diagnostics Again" to save another copy'}</span>` +
        `</div><div class="pfbar"><i style="width:${capPct}%;background:${P.capturing ? '#2563eb' : '#16a34a'};transition:width .4s ease;"></i></div></div>`
      : '';
    // Strictly Network Diagnostics: NO Memory warning, NO Processor Overview, NO Memory Overview!
    const pfNetEl = $('pfBody');
    if (pfNetEl) pfNetEl.style.visibility = 'hidden';
    put('pfBody', `<div class="v2-bento-zone" data-bento-page="diagnostics">${netOverviewCard()}${diagPanel()}</div>${capBanner}${capToolbar()}`);
    if (window.V2 && window.V2.applyPageLayout) { try { window.V2.applyPageLayout('diagnostics'); } catch (e) {} }
    if (pfNetEl) pfNetEl.style.visibility = '';
    return;
  }
  if (!P.data) return P.err
    ? wait(`Could not read the ${L.box()}'s performance`, `${esc(P.err)}<div style="margin-top:10px;"><button type="button" class="btn pri" id="pfRetryBtn">Retry</button></div>`)
    : wait('Reading the processor and memory', 'The first numbers arrive in a few seconds.');
  if (d.pending) return wait('Reading the processor and memory', 'The first numbers arrive in a few seconds.<div style="margin-top:10px;"><button type="button" class="btn" id="pfRetryBtn">Refresh Now</button></div>');
  const h = hist();
  P.shown = new Set(h.t.length >= 2 ? shown(h) : ORDER);
  const was = $('pfBody').__h;
  const ae = document.activeElement;
  if (!force && ae && ae.id === 'pfRangeSel' && $('pfBody').contains(ae)) return;
  const html = notice(d)
    + `<div class="v2-bento-zone" data-bento-page="processes" data-pf-grid="top">${cpuMemOverview(d, h)}${isMem ? memKpis(d) : cpuKpis(d)}</div>`
    + histHeader(isMem)
    + `<div class="v2-bento-zone" data-bento-page="processes" data-pf-grid="hist">${isMem ? memChartCard(d, h) : cpuChartCard(d, h)}${peaks(h, isMem)}${isMem ? `<div class="pfrow">${servicesMem(d)}<div class="pfside">${memory(d)}</div></div>` : servicesCpu(d, h)}</div>`;
  const pfEl = $('pfBody');
  if (pfEl) pfEl.style.visibility = 'hidden';
  put('pfBody', html);
  if (window.V2 && window.V2.applyPageLayout) { try { window.V2.applyPageLayout('processes'); } catch (e) {} }
  else if (window.V2 && window.V2.reapplyLayoutIfIdle) { try { window.V2.reapplyLayoutIfIdle('processes'); } catch (e) {} }
  if (pfEl) pfEl.style.visibility = '';
  const key = `${mode}|${P.at}|${P.range}|${doc().t || 0}|${innerWidth}`;
  if (force || $('pfBody').__h !== was || key !== P.drawn) { P.drawn = key; charts(h, isMem); }
}

function netOverviewCard() {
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
  return card('pfkpi', `<div class="kph"><b>Network Diagnostics Overview</b><small>${netWarn ? `${issueCnt} issue${issueCnt === 1 ? '' : 's'} active` : 'Healthy'}</small></div>
    <div class="kpv"><span class="xbig">${wanMs == null ? '—' : wanMs}</span>${wanMs == null ? '' : '<span class="u">ms</span>'}<span class="n">${baseMs != null ? `Baseline ~${baseMs} ms` : 'WAN ping'}</span></div>
    <div class="pfbar"><i class="${netWarn ? 'warn' : ''}" style="width:${healthPct}%"></i></div>
    <div class="pfkv2"><div><span>Active Alerts</span><b>${issueCnt} active</b></div><div><span>Logged Incidents</span><b>${evs.length} logged</b></div></div>`, 'diag_net_ov');
}

function capToolbar() {
  const capBusy = !!P.capturing;
  const capLabel = capBusy ? `Capturing (${P.capLeft || 30}s)...` : (P.capDone ? 'Download Diagnostics Again' : 'Capture Router Diagnostics (30s)');
  return `<div class="pftoolbar pf-mxv-bar" data-wid="diag_cap_bar"><div class="pf-mxv-cap">
    ${P.capNote ? `<span class="dim small">${esc(P.capNote)}</span>` : ''}
    <label class="pf-mxv-redact" for="pfRedactChk"><input type="checkbox" id="pfRedactChk"${P.capRedact ? ' checked' : ''}><span>Redact personal/LAN identifiers</span></label>
    <button type="button" class="btn2 ghost" id="pfCaptureBtn" ${capBusy ? 'disabled' : ''}>${esc(capLabel)}</button>
  </div></div>`;
}

function cpuMemOverview(d, h) {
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
    <div class="pfkv2"><div><span>1m / 5m / 15m Load</span><b>${ld.length ? ld.map(x => (+x).toFixed(2)).join(' / ') : (num(rs.load1) ? rs.load1.toFixed(2) : '—')}</b></div><div><span>Cores</span><b>${plural(cores, 'core')}</b></div></div>`, 'proc_cpu_ov');

  const c2 = card('pfkpi', `<div class="kph"><b>Memory Overview</b><small>${total ? `${Math.round(usedPct)}% used` : '—'}</small></div>
    <div class="kpv"><span class="xbig">${total ? mbn(used) : '—'}</span>${total ? `<span class="u">${mbu(used)}</span><span class="n">of ${mb(total)}</span>` : ''}</div>
    <div class="pfbar mem"><i class="${usedPct >= 90 ? 'crit' : usedPct >= 75 ? 'warn' : ''}" style="width:${Math.min(100, usedPct)}%"></i></div>
    <div class="pfkv2"><div><span>Available (MemAvailable)</span><b>${total ? mb(avail) : '—'}</b></div><div><span>Slab · Swap</span><b>${m.slab ? mb(m.slab) : '—'} · ${swapTot ? `${mb(swapUsed)}/${mb(swapTot)}` : 'None'}</b></div></div>
    <div class="dim small" style="margin-top:4px;">Free ${total ? mb(free) : '—'} · Cache/Recl ${total ? mb(recl) : '—'}</div>`, 'proc_mem_ov');

  return `<div class="pfoverview" style="grid-template-columns:repeat(2,minmax(0,1fr));">${c1}${c2}</div>`;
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
      <label class="pf-mxv-redact" for="pfRedactChk"><input type="checkbox" id="pfRedactChk"${P.capRedact ? ' checked' : ''}><span>Redact personal/LAN identifiers</span></label>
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
  return `<div class="inset xr act pfwarn" data-pf-banner="1" role="status">${SI.slow}<div><b><span class="sr">Problem: </span>Memory is nearly full: ${mb(m.avail)} left</b><small>The ${L.box()} may stop a program to free memory, which can drop Wi-Fi or the internet for a moment.${big ? ` ${esc(name(big.id))} uses the most, ${mb(big.mem_bytes)}.` : ''}</small></div>
    <button class="btn2 ghost" data-pfs="mem" data-pfgo>See what uses it</button></div>`;
}

/* ---------- CPU KPI strip + chart ---------- */
function cpuKpis(d) {
  const cores = +d.cores || arr(d.cpu_cores).length || 4;
  const coreList = arr(d.cpu_cores).length ? arr(d.cpu_cores) : Array.from({ length: cores }, () => null);
  const sp = obj(d.cpu_split);
  const uPct = num(sp.user) ? sp.user : 0, sPct = num(sp.sys) ? sp.sys : 0, iPct = num(sp.irq) ? sp.irq : 0, idPct = num(sp.idle) ? sp.idle : Math.max(0, 100 - uPct - sPct - iPct);
  const up = num(d.uptime_s) ? d.uptime_s : rState().uptime_s;

  const k1 = card('pfkpi', `<div class="kph"><b>Per-Core Load</b><small>Core 0–${coreList.length - 1}</small></div>
    <div class="pfcores">${coreList.slice(0, 4).map((v, i) => `<div class="pfcore"><span>Core ${i}</span><i class="tr"><b style="width:${num(v) ? Math.min(100, Math.max(v > 0 ? 3 : 0, v)) : 0}%"></b></i><span>${num(v) ? pct(v) : '—'}</span></div>`).join('')}</div>`, 'proc_cores');

  const k2 = card('pfkpi', `<div class="kph"><b>CPU Time Split</b><small>User / Sys / IRQ</small></div>
    <div class="pfsplitbar" role="img" aria-label="CPU time split"><i style="flex:${Math.max(uPct, .5)};background:#3B82F6"></i><i style="flex:${Math.max(sPct, .5)};background:#F59E0B"></i><i style="flex:${Math.max(iPct, .5)};background:#EC4899"></i><i style="flex:${Math.max(idPct, 1)};background:var(--track)"></i></div>
    <div class="pfsleg">
      <span><i style="background:#3B82F6"></i>User<b>${num(sp.user) ? pct(uPct) : '—'}</b></span>
      <span><i style="background:#F59E0B"></i>System<b>${num(sp.sys) ? pct(sPct) : '—'}</b></span>
      <span><i style="background:#EC4899"></i>SoftIRQ/Wi-Fi<b>${num(sp.irq) ? pct(iPct) : '—'}</b></span>
      <span><i style="background:var(--t3);opacity:.4"></i>Idle<b>${num(sp.idle) ? pct(idPct) : '—'}</b></span>
    </div>`, 'proc_split');

  const tempC = num(d.temp_c) ? d.temp_c : (num(rState().temp_c) ? rState().temp_c : null);
  const k3 = card('pfkpi', `<div class="kph"><b>Interrupts &amp; Thermal</b><small>${tempC != null ? 'Hardware sensor' : 'No sensor'}</small></div>
    <div class="kpv"><span class="xbig">${tempC != null ? Math.round(tempC) : (num(d.intr_s) ? d.intr_s.toLocaleString() : '—')}</span><span class="u">${tempC != null ? '°C' : (num(d.intr_s) ? '/sec' : '')}</span></div>
    <div class="pfkv2"><div><span>Hardware + SoftIRQ</span><b>${tempC != null ? (num(d.intr_s) ? `${d.intr_s.toLocaleString()} /sec` : 'Sampling…') : (num(d.intr_s) ? 'Active' : '—')}</b></div><div><span>Thermal state</span><b>${tempC == null ? '—' : tempC >= 80 ? 'Hot' : tempC >= 65 ? 'Warm' : 'Nominal'}</b></div></div>`, 'proc_intr');

  return `<div class="pfkpis">${k1}${k2}${k3}</div>`;
}

function cpuChartCard(d, h) {
  const ids = shown(h), oth = others(h).length || arr(d.groups).some(g => !SLOT[g.id]);
  const legend = ids.map(id => `<span>${sw(id)}${esc(name(id))}</span>`).join('') + (oth ? `<span>${sw('sys')}Other services</span>` : '');
  return card('pftop', `<div class="th"><h2>Processor history</h2><span class="note">share of all cores ${RANGE[P.range]}</span><div class="pflg">${legend}</div></div>
    ${h.t.length >= 2 ? `<div class="pfplot" id="pfCpu"></div>` : `<div class="inset pfnone">${SI.off}<div>The chart fills in as the ${L.box()} keeps readings: the first points within ${P.range === 'h' ? 'two minutes' : 'ten minutes'}.</div></div>`}`, 'proc_hist');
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
  const v2s = (window.V2 && window.V2.storage) || null;
  const v2Mounts = v2s && Array.isArray(v2s.mounts) ? v2s.mounts : [];
  const v2Ov = v2s && ((v2s.partitions && v2s.partitions.overlay) || v2Mounts.find(x => x && (x.mount === '/overlay' || x.mount === '/rom/overlay')));
  const v2Usb = v2s && ((v2s.partitions && v2s.partitions.lookout) || v2Mounts.find(x => x && (x.mount === '/srv/lookout' || x.mount === '/mnt/sda1')));
  let ov = st.overlay, usb = st.data;
  if (!ov && Array.isArray(rs.storage)) ov = rs.storage.find(s => s.tier === 'flash' || s.path === '/overlay');
  if (!usb && Array.isArray(rs.storage)) usb = rs.storage.find(s => s.tier === 'usb' || s.role === 'data');
  const ovFree = ov ? (num(ov.free) ? ov.free : ov.free_bytes) : (v2Ov && v2Ov.avail_kb != null ? Number(v2Ov.avail_kb) * 1024 : null);
  const ovTot = ov ? (num(ov.total) ? ov.total : ov.total_bytes) : (v2Ov && v2Ov.total_kb != null ? Number(v2Ov.total_kb) * 1024 : null);
  const usbFree = usb ? (num(usb.free) ? usb.free : usb.free_bytes) : (v2Usb && v2Usb.avail_kb != null ? Number(v2Usb.avail_kb) * 1024 : null);
  const swapTot = num(m.swap_total) ? m.swap_total : 0, swapUsed = Math.max(0, swapTot - (m.swap_free || 0));

  const k1 = card('pfkpi', `<div class="kph"><b>Available Memory</b><small>Free + Cache</small></div>
    <div class="kpv"><span class="xbig">${total ? mbn(avail) : '—'}</span>${total ? `<span class="u">${mbu(avail)}</span>` : ''}</div>
    <div class="pfkv2"><div><span>Free pages</span><b>${mb(free)}</b></div><div><span>Reclaimable Cache / Buffers</span><b>${mb(reclCache)}</b></div></div>`, 'proc_mem_avail');

  const k2 = card('pfkpi', `<div class="kph"><b>Kernel Slab &amp; Conntrack</b>${ctPct != null ? `<small>${ctPct}% table</small>` : ''}</div>
    <div class="kpv"><span class="xbig">${slab ? mbn(slab) : '—'}</span>${slab ? `<span class="u">${mbu(slab)} Slab</span>` : ''}</div>
    <div class="pfkv2"><div><span>SRecl / SUnrecl</span><b>${slab ? `${mb(m.sreclaim || 0)} / ${mb(m.sunreclaim || 0)}` : '—'}</b></div><div><span>nf_conntrack</span><b>${ctCount != null ? `${ctCount.toLocaleString()} / ${ctMax ? ctMax.toLocaleString() : '—'}` : '—'}</b></div></div>`, 'proc_slab');

  const k3 = card('pfkpi', `<div class="kph"><b>USB Storage &amp; /overlay</b><small>/srv/lookout</small></div>
    <div class="kpv"><span class="xbig">${ovFree != null ? mbn(ovFree) : '—'}</span>${ovFree != null ? `<span class="u">${mbu(ovFree)} flash free</span>` : ''}</div>
    <div class="pfkv2"><div><span>USB / Swap</span><b>${usbFree != null ? mb(usbFree) + ' free' : '—'} · ${swapTot ? `${mb(swapUsed)}/${mb(swapTot)}` : 'No swap'}</b></div><div><span>/overlay total</span><b>${ovTot ? mb(ovTot) : '—'}</b></div></div>`, 'proc_usb');

  return `<div class="pfkpis">${k1}${k2}${k3}</div>`;
}

function memChartCard(d, h) {
  const m = obj(d.mem), maxMem = h.mem.length ? Math.max(...h.mem) : null;
  return card('pftop', `<div class="th"><h2>Memory history</h2><span class="note">dashed line: all ${mb(m.total || 0)} · ${RANGE[P.range]}${maxMem != null ? ` · peak ${kb(maxMem)}` : ''}</span></div>
    ${h.t.length >= 2 ? `<div class="pfplot" id="pfMem"></div>` : `<div class="inset pfnone">${SI.off}<div>The chart fills in as the ${L.box()} keeps readings: the first points within ${P.range === 'h' ? 'two minutes' : 'ten minutes'}.</div></div>`}`, 'proc_hist');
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
    <ul aria-label="Services by processor">${rows.map(row).join('')}</ul></div>`, 'proc_svcs');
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
    <div class="pftab mode-mem v2-tbl-scroll" id="pfSvc"><div class="pfh" aria-hidden="true"><span>Service / PID</span><span class="c2h">RSS Memory</span><span class="c3">% of RAM</span><span class="c4">Attribution</span><span></span></div>
    <ul aria-label="Services by memory">${rows.map(row).join('')}</ul></div>`, 'proc_svcs');
}

function procsMem(g, total) {
  const desc = `<p class="pfd">${esc(what(g.id))}.</p>`;
  if (g.id === 'net') return `<div class="pfp">${desc}<p>Packet routing runs inside kernel threads and slab buffers (counted under Core system &amp; Kernel Slab).</p></div>`;
  const l = arr(g.top);
  return `<div class="pfp">${desc}${l.length ? `<div class="v2-tbl-scroll"><table><thead><tr><th>PID</th><th>Program</th><th class="r">RSS Memory</th><th class="r">% RAM</th><th class="r">Attribution</th></tr></thead><tbody>
    ${l.map(p => { const r = num(p.rss_bytes) ? p.rss_bytes : p.mem_bytes;
      const isK = !num(r) || KTHREAD_RE.test(p.name || '');
      return `<tr><td><code>${p.pid || '—'}</code></td><td><code>${esc(p.name)}</code></td><td class="r">${isK ? '<span class="dim">Kernel</span>' : mb(r)}</td><td class="r">${isK ? '—' : pct(r / total * 100)}</td><td class="r dim">${attrLabel(g, p)}</td></tr>`; }).join('')}</tbody></table></div>` : ''}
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
      <div><i class="psw av" aria-hidden="true"><i class="hat"></i><i class="fr"></i></i><span>Available<small>${mb(free)} free + ${mb(cache)} reclaimable cache/buffers</small></span><em>${mb(avail)}</em></div></div>`, 'proc_mem_map');
}

function peaks(h, isMem) {
  const n = h.t.length; if (n < 2) return card('pfpk', `<div class="th"><h2>Busiest moments</h2><span class="note">${RANGE[P.range]}</span></div><div class="v2-empty-mid"><p class="note pfq">Waiting for enough history points.</p></div>`, 'proc_peaks');
  if (isMem) {
    const mTot = obj(doc().mem).total / 1024 || 1;
    const sorted = h.mem.map((v, i) => i).sort((a, b) => h.mem[b] - h.mem[a]);
    const med = h.mem.slice().sort((a, b) => a - b)[Math.floor(n / 2)];
    const pick = [];
    for (const i of sorted) { if (pick.every(j => Math.abs(j - i) > 3)) pick.push(i); if (pick.length === 3) break; }
    return card('pfpk', `<div class="th"><h2>Busiest moments</h2><span class="note">${RANGE[P.range]}</span></div>
      ${pick.length ? `<ul class="pfpl">${pick.map(i => `<li><button data-pfi="${i}" aria-label="${esc(`${clock(h.t[i])}: ${kb(h.mem[i])} used. Show in chart`)}"><span class="t">${clock(h.t[i])}</span><span class="w"><i class="psw" style="background:var(--pm1)" aria-hidden="true"></i><span>Peak RAM<small>${Math.round(h.mem[i] / mTot * 100)}% of total · median ${kb(med)}</small></span></span><em>${kb(h.mem[i])}</em>${CHEV}</button></li>`).join('')}</ul>`
      : `<div class="v2-empty-mid"><p class="note pfq">Memory stayed steady near ${kb(med)} ${RANGE[P.range]}.</p></div>`}`, 'proc_peaks');
  }
  const sorted = h.cpu.map((v, i) => i).sort((a, b) => h.cpu[b] - h.cpu[a]), med = h.cpu.slice().sort((a, b) => a - b)[Math.floor(n / 2)];
  const pick = [];
  for (const i of sorted) { if (h.cpu[i] < Math.max(10, med * 1.5 + 3)) break; if (pick.every(j => Math.abs(j - i) > 3)) pick.push(i); if (pick.length === 3) break; }
  const topId = i => Object.keys(h.g).reduce((a, id) => gv(h, id, i) > gv(h, a, i) ? id : a, Object.keys(h.g)[0] || 'sys');
  return card('pfpk', `<div class="th"><h2>Busiest moments</h2><span class="note">${RANGE[P.range]}</span></div>
    ${pick.length ? `<ul class="pfpl">${pick.map(i => { const id = topId(i);
      return `<li><button data-pfi="${i}" aria-label="${esc(`${clock(h.t[i])}: ${pct(h.cpu[i])} busy, ${name(id)} used ${pct(gv(h, id, i))}. Show in the chart`)}"><span class="t">${clock(h.t[i])}</span><span class="w">${sw(id)}<span>${esc(name(id))}<small>${pct(gv(h, id, i))} of the processor</small></span></span><em>${pct(h.cpu[i])}</em>${CHEV}</button></li>`; }).join('')}</ul>`
    : `<div class="v2-empty-mid"><p class="note pfq">No spikes: the processor stayed near ${pct(med)} ${RANGE[P.range]}.</p></div>`}`, 'proc_peaks');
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
const outlinePts = (f, h, run, y) => [f.x(h.t[run[0]]), ...run.map(i => f.x(h.t[i] + h.sec / 2)), f.x(h.t[run[run.length - 1]] + h.sec)]
  .map((x, j) => [x, y(Math.max(0, Math.min(run.length - 1, j - 1)))]);
function revCurve(d) {
  const m = /^M([-\d.]+)\s+([-\d.]+)([\s\S]*)$/.exec(d || '');
  if (!m) return '';
  let cur = [m[1], m[2]];
  const segs = [], re = /([LC])([-\d.]+)\s+([-\d.]+)(?:,([-\d.]+)\s+([-\d.]+),([-\d.]+)\s+([-\d.]+))?/g;
  let k;
  while ((k = re.exec(m[3]))) {
    if (k[1] === 'L') { segs.push({ t: 'L', to: cur }); cur = [k[2], k[3]]; }
    else { segs.push({ t: 'C', c1: [k[4], k[5]], c2: [k[2], k[3]], to: cur }); cur = [k[6], k[7]]; }
  }
  let out = `L${cur[0]} ${cur[1]}`;
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i];
    out += s.t === 'L' ? `L${s.to[0]} ${s.to[1]}` : `C${s.c1[0]} ${s.c1[1]},${s.c2[0]} ${s.c2[1]},${s.to[0]} ${s.to[1]}`;
  }
  return out;
}

function charts(h, isMem) {
  const ce = $('pfCpu'), me = $('pfMem'), lkc = window.LK_CHARTS;
  const small = innerWidth < 760;
  const span = P.range === 'h' ? 'the last hour' : 'the last 24 hours';

  if (!isMem && ce) {
    const fc = frame(h, ce, small ? 165 : 205);
    const maxCpu = Math.max(...h.cpu, 1), ymax = maxCpu <= 20 ? 25 : maxCpu <= 45 ? 50 : 100;
    const yc = v => PAD.t + fc.ih - Math.min(v, ymax) / ymax * fc.ih;
    const bounds = { minY: PAD.t, maxY: PAD.t + fc.ih };
    let s = '';
    for (let v = 0, step = ymax === 25 ? 5 : ymax === 50 ? 10 : 25; v <= ymax; v += step) {
      s += `<line class="gl"${v === 0 ? '' : ' stroke-dasharray="2 4" stroke-opacity="0.14"'} x1="${PAD.l}" x2="${PAD.l + fc.iw}" y1="${yc(v)}" y2="${yc(v)}"/><text class="tk" x="${fc.w - 4}" y="${yc(v) + 4}" text-anchor="end">${v}%</text>`;
    }
    s += shade(fc, h);
    const series = [...shown(h).map(id => ({ id, at: i => gv(h, id, i) })), { id: 'sys', at: i => otherAt(h, i) }];
    for (const run of runs(h)) {
      const acc = run.map(() => 0);
      for (const se of series) {
        const lo = acc.slice(); run.forEach((i, k) => acc[k] += se.at(i));
        if (acc.every((v, k) => v === lo[k])) continue;
        const hi = acc.slice();
        if (lkc) {
          const dHi = lkc.monotonePath(outlinePts(fc, h, run, k => yc(hi[k])), bounds);
          const dLo = lkc.monotonePath(outlinePts(fc, h, run, k => yc(lo[k])), bounds);
          s += `<path class="band" fill="${col(se.id)}" fill-opacity="0.88" d="${dHi}${revCurve(dLo)}Z"/>`;
        } else {
          s += `<path class="band" fill="${col(se.id)}" d="M${outline(fc, h, run, k => yc(hi[k])).join('L')}L${outline(fc, h, run, k => yc(lo[k])).reverse().join('L')}Z"/>`;
        }
      }
    }
    if (h.cpu.length) {
      const pi = h.cpu.indexOf(Math.max(...h.cpu)), px = fc.x(h.t[pi] + h.sec / 2), py = yc(h.cpu[pi]);
      s += `<circle class="pk" cx="${px}" cy="${py}" r="3.5"/><text class="pkl" x="${Math.min(PAD.l + fc.iw - 22, Math.max(PAD.l + 22, px))}" y="${Math.max(12, py - 7)}" text-anchor="middle">${pct(h.cpu[pi])}</text>`;
      const li = h.cpu.length - 1;
      if (lkc && li !== pi) s += lkc.liveDot(fc.x(h.t[li] + h.sec / 2), yc(h.cpu[li]), 'var(--v2-accent,#3b82f6)', 3.2);
    }
    ce.innerHTML = `<svg viewBox="0 0 ${fc.w} ${fc.ht}" width="${fc.w}" height="${fc.ht}" role="img" aria-label="Processor use by service over ${span}, peak ${pct(maxCpu)}.">${s}${gaps(fc, h)}${xticks(fc)}<line class="xh" y1="${PAD.t}" y2="${PAD.t + fc.ih}" visibility="hidden"/></svg><div class="pftip" hidden></div>`;
    bindChart(ce, fc, h);
  }

  if (isMem && me) {
    const fm = frame(h, me, small ? 165 : 205);
    const maxMem = h.mem.length ? Math.max(...h.mem) : 0;
    const total = obj(doc().mem).total / 1024 || Math.max(maxMem * 1.2, 1), ym = v => PAD.t + fm.ih - v / total * fm.ih;
    const bounds = { minY: PAD.t, maxY: PAD.t + fm.ih };
    const memCol = 'var(--v2-accent,#3b82f6)';
    let m = lkc ? `<defs>${lkc.gradDef('pfMemG', memCol, 0.28, 0)}</defs>` : '';
    const mt = total >= 4e5 ? 2e5 : total >= 2e5 ? 1e5 : 5e4, last = Math.floor((total - 1) / mt) * mt;
    for (let v = 0; v < total; v += mt) m += `<line class="gl"${v === 0 ? '' : ' stroke-dasharray="2 4" stroke-opacity="0.14"'} x1="${PAD.l}" x2="${PAD.l + fm.iw}" y1="${ym(v)}" y2="${ym(v)}"/><text class="tk" x="${fm.w - 4}" y="${ym(v) + 4}" text-anchor="end">${Math.round(v / 1000)}${v === last && v ? ' MB' : ''}</text>`;
    m += `<line class="cap" x1="${PAD.l}" x2="${PAD.l + fm.iw}" y1="${ym(total)}" y2="${ym(total)}"/>`;
    m += shade(fm, h);
    for (const run of runs(h)) {
      if (lkc) {
        const pts = outlinePts(fm, h, run, k => ym(h.mem[run[k]]));
        m += `<path class="mf" style="fill:url(#pfMemG)" d="${lkc.areaPath(pts, ym(0), bounds)}"/><path class="ml" style="stroke:${memCol};stroke-width:2;stroke-linecap:round;stroke-linejoin:round" d="${lkc.monotonePath(pts, bounds)}"/>`;
      } else {
        const pts = outline(fm, h, run, k => ym(h.mem[run[k]]));
        m += `<path class="mf" d="M${pts.join('L')}L${fm.x(h.t[run[run.length - 1]] + h.sec)},${ym(0)}L${fm.x(h.t[run[0]])},${ym(0)}Z"/><path class="ml" d="M${pts.join('L')}"/>`;
      }
    }
    if (h.mem.length) {
      const pi = h.mem.indexOf(maxMem), px = fm.x(h.t[pi] + h.sec / 2), py = ym(h.mem[pi]);
      m += `<circle class="pk" cx="${px}" cy="${py}" r="3.5"/><text class="pkl" x="${Math.min(PAD.l + fm.iw - 28, Math.max(PAD.l + 28, px))}" y="${Math.max(12, py - 7)}" text-anchor="middle">${kb(h.mem[pi])}</text>`;
      const li = h.mem.length - 1;
      if (lkc && li !== pi) m += lkc.liveDot(fm.x(h.t[li] + h.sec / 2), ym(h.mem[li]), memCol, 3.2);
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

/* ---------- diagnostics export & pure in-memory redaction ---------- */
const CAP_KEEP_V4 = new Set(['1.1.1.1', '1.0.0.1', '8.8.8.8', '8.8.4.4', '9.9.9.9', '149.112.112.112', '208.67.222.222', '208.67.220.220', '94.140.14.14']);
const CAP_GENERIC = new Set(['openwrt', 'localhost', 'lan', 'wan', 'guest', 'router', 'device', 'client', 'wifi', 'home', 'default', 'unknown', 'none', '(none)', 'active traffic', 'self', '*']);
const CAP_TLDS = new Set([
  'com', 'net', 'org', 'io', 'dev', 'app', 'co', 'uk', 'in', 'de', 'fr', 'nl', 'eu', 'info', 'biz', 'me', 'tv', 'cloud',
  'xyz', 'site', 'online', 'tech', 'us', 'ca', 'au', 'jp', 'cn', 'ru', 'br', 'es', 'it', 'ch', 'se', 'no', 'fi', 'dk',
  'pl', 'be', 'at', 'nz', 'za', 'sg', 'hk', 'kr', 'tw', 'my', 'ph', 'th', 'vn', 'pk', 'bd', 'lk', 'np', 'ae', 'sa', 'ir',
  'il', 'tr', 'gr', 'pt', 'cz', 'sk', 'hu', 'ro', 'bg', 'ua', 'kz', 'ie', 'mx', 'ar', 'cl', 'pe', 'ai', 'gg', 'cc', 'to',
  'ly', 'page', 'link', 'live', 'blog', 'shop', 'store', 'top', 'club', 'work', 'space', 'website', 'email', 'family',
  'edu', 'gov', 'mil', 'id', 'goog', 'youtube', 'apple', 'microsoft', 'amazon', 'aws', 'azure', 'cdn', 'network', 'media',
  'social', 'video', 'news', 'music', 'games', 'gaming', 'streaming', 'services', 'systems', 'solutions', 'global', 'world',
  'pro', 'one', 'digital', 'mobi', 'name', 'tel', 'travel', 'aero', 'coop', 'museum', 'int', 'onion', 'invalid', 'test'
]);
const CAP_PRESERVE_KEYS = new Set([
  'firmware', 'openwrt', 'target', 'kernel', 'soc', 'model', 'vendor', 'os_version', 'release', 'standard',
  'ifname', 'l3_ifname', 'phys_ifname', 'proto', 'band', 'role', 'code', 'severity', 'scope', 'kind', 'status',
  'state', 'type', 'ts', 'startedAt', 'completedAt', 'uptime_s', 'id', 'svc', 'radio', 'port', 'channel',
  'freq', 'freq_mhz', 'width_mhz', 'widths_mhz', 'txpower_dbm', 'noise_dbm', 'signal_dbm', 'retry_pct',
  'latency_ms', 'isp_ping_ms', 'baseline_ping_ms', 'version', 'category', 'maker', 'tx_mbps', 'rx_mbps',
  'tx_rate_bps', 'rx_rate_bps', 'inactive_ms', 'connected_s', 'speed_mbps', 'busy_pct', 'cpu_pct', 'temp_c'
]);
const CAP_MAC_RE = /\b[0-9a-f]{2}(?::[0-9a-f]{2}){5}\b/gi;
const CAP_MAC_DASH_RE = /\b[0-9a-f]{2}(?:-[0-9a-f]{2}){5}\b/gi;
const CAP_V4_RE = /(?<![\w.])((?:\d{1,3}\.){3}\d{1,3})(\/\d{1,2})?(?![\w.])/g;
const CAP_V6_RE = /(?<![\w:.])((?:[0-9a-f]{0,4}:){2,7}(?:(?:\d{1,3}\.){3}\d{1,3}|[0-9a-f]{0,4}))(?:%[\w.-]+)?(?:\/\d{1,3})?(?![\w:])/gi;
const CAP_DOM_RE = /(?<![\w./@-])([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+)(?![\w-])/gi;
const capReEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const capIsMac = s => typeof s === 'string' && /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$|^(?:[0-9a-f]{2}-){5}[0-9a-f]{2}$/i.test(s.trim());
const capIsV4 = s => {
  if (typeof s !== 'string') return false;
  const m = s.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/);
  if (!m) return false;
  return +m[1] <= 255 && +m[2] <= 255 && +m[3] <= 255 && +m[4] <= 255 && (!m[5] || +m[5] <= 32);
};
const capV6Ok = s => {
  let a = String(s).replace(/\/\d+$/, '').replace(/%.*$/, '');
  if (/(?:\d{1,3}\.){3}\d{1,3}$/.test(a)) a = a.replace(/(?:\d{1,3}\.){3}\d{1,3}$/, '0:0');
  const halves = a.split('::');
  if (halves.length > 2) return false;
  const groups = halves.flatMap(h => h ? h.split(':') : []);
  if (!groups.length || !groups.every(g => /^[0-9a-f]{1,4}$/i.test(g))) return false;
  if (halves.length === 2 ? groups.length > 7 : groups.length !== 8) return false;
  const expanded = halves.length === 2
    ? [...(halves[0] ? halves[0].split(':') : []), ...Array(8 - groups.length).fill('0'), ...(halves[1] ? halves[1].split(':') : [])]
    : groups;
  const full = expanded.map(g => g.toLowerCase().padStart(4, '0')).join(':');
  return full !== '0000:0000:0000:0000:0000:0000:0000:0000' && full !== '0000:0000:0000:0000:0000:0000:0000:0001';
};
const capIsV6 = s => typeof s === 'string' && s.includes(':') && !capIsMac(s) && capV6Ok(s.trim());
const capLooksDomain = s => {
  if (typeof s !== 'string') return false;
  const v = s.trim().toLowerCase();
  if (!v || v.startsWith('_') || v.endsWith('.redacted') || v.endsWith('.example') || capIsV4(v) || capIsV6(v) || capIsMac(v)) return false;
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(v);
};

function createDiagRedactor() {
  const ssidMap = new Map();
  const macMap = new Map();
  const ip4Map = new Map();
  const domMap = new Map();
  const devByMac = new Map();
  const litMap = new Map(); // lower literal -> { orig, repl }
  let nSsid = 0, nMac = 0, nLan4 = 0, nPub4 = 0, nDom = 0, nDev = 0;
  let routerHost = null;
  let litRx = null;
  let litDirty = true;

  const setLit = (orig, repl) => {
    if (typeof orig !== 'string') return;
    const t = orig.trim();
    if (!t || t.length < 2 || capIsV4(t) || capIsV6(t) || capIsMac(t)) return;
    const k = t.toLowerCase();
    if (k === repl.toLowerCase()) return;
    if (!litMap.has(k)) { litMap.set(k, { orig: t, repl }); litDirty = true; }
  };

  const mapSSID = s => {
    if (typeof s !== 'string') return s;
    const t = s.trim();
    if (!t || /^WiFi-\d+$/.test(t)) return s;
    const k = t.toLowerCase();
    if (!ssidMap.has(k)) {
      const repl = `WiFi-${++nSsid}`;
      ssidMap.set(k, repl);
      if (t.length >= 2 && !CAP_GENERIC.has(k)) setLit(t, repl);
    }
    return ssidMap.get(k);
  };

  const mapMAC = m => {
    if (typeof m !== 'string') return m;
    const norm = m.trim().toLowerCase().replace(/-/g, ':');
    if (norm === '00:00:00:00:00:00' || norm === 'ff:ff:ff:ff:ff:ff' || /^xx:xx:xx:xx:xx:/i.test(norm)) return m;
    if (!macMap.has(norm)) {
      const n = ++nMac;
      macMap.set(norm, `xx:xx:xx:xx:xx:${String(n).padStart(2, '0')}`);
    }
    return macMap.get(norm);
  };

  const mapIPv4 = (ip, cidr = '') => {
    if (typeof ip !== 'string') return ip;
    const m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return ip;
    const a = +m[1], b = +m[2], c = +m[3], d = +m[4];
    if (a > 255 || b > 255 || c > 255 || d > 255) return ip;
    const norm = `${a}.${b}.${c}.${d}`;
    // Preserve loopback, unspecified, multicast, well-known public DNS, and RFC 5737 doc ranges (idempotent)
    if (a === 127 || a === 0 || a >= 224 || CAP_KEEP_V4.has(norm)
      || (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) {
      return norm + cidr;
    }
    if (!ip4Map.has(norm)) {
      const isPrivate = (a === 192 && b === 168) || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
      if (isPrivate) {
        const n = ++nLan4;
        ip4Map.set(norm, n <= 254 ? `192.0.2.${n}` : (n <= 508 ? `198.51.100.${n - 254}` : `LAN-IP-${n}`));
      } else {
        const n = ++nPub4;
        ip4Map.set(norm, n <= 254 ? `203.0.113.${n}` : `WAN-IP-${n}`);
      }
    }
    return ip4Map.get(norm) + cidr;
  };

  const mapDomain = d => {
    if (typeof d !== 'string') return d;
    const t = d.trim();
    if (!t || capIsV4(t) || capIsV6(t) || capIsMac(t)) return d;
    const k = t.toLowerCase();
    if (/^domain-\d+\.redacted$/.test(k) || k.endsWith('.redacted') || k.endsWith('.example') || k.startsWith('_')) return d;
    if (!domMap.has(k)) domMap.set(k, `domain-${++nDom}.redacted`);
    return domMap.get(k);
  };

  const mapAddrOrDomain = s => {
    if (typeof s !== 'string') return s;
    const t = s.trim();
    if (!t) return s;
    if (capIsMac(t)) return mapMAC(t);
    if (capIsV4(t)) {
      const idx = t.indexOf('/');
      return idx > 0 ? mapIPv4(t.slice(0, idx), t.slice(idx)) : mapIPv4(t);
    }
    if (capIsV6(t)) return '[redacted-ip6]';
    const hostPort = t.match(/^(\[[^\]]+\]|[^:\s]+):(\d+)$/);
    if (hostPort) {
      const host = hostPort[1], p = hostPort[2];
      if (host.startsWith('[')) return `[redacted-ip6]:${p}`;
      if (capIsV4(host)) return `${mapIPv4(host)}:${p}`;
      if (capLooksDomain(host)) return `${mapDomain(host)}:${p}`;
    }
    if (capLooksDomain(t)) return mapDomain(t);
    return s;
  };

  const registerRouterHost = h => {
    if (typeof h !== 'string') return;
    const t = h.trim();
    if (!t || t === 'router-redacted') return;
    if (!routerHost) routerHost = t;
    const k = t.toLowerCase();
    if (t.length >= 3 && !CAP_GENERIC.has(k)) setLit(t, 'router-redacted');
  };

  const getDeviceLabel = (mac, rawName) => {
    const mk = typeof mac === 'string' && capIsMac(mac) ? mac.trim().toLowerCase().replace(/-/g, ':') : null;
    if (mk && devByMac.has(mk)) return devByMac.get(mk);
    if (typeof rawName === 'string') {
      const lk = rawName.trim().toLowerCase();
      if (litMap.has(lk) && /^Device-\d+$/.test(litMap.get(lk).repl)) {
        const existing = litMap.get(lk).repl;
        if (mk) devByMac.set(mk, existing);
        return existing;
      }
    }
    const label = `Device-${++nDev}`;
    if (mk) devByMac.set(mk, label);
    return label;
  };

  const registerDeviceName = (name, label) => {
    if (typeof name !== 'string') return;
    const t = name.trim();
    if (!t || capIsV4(t) || capIsV6(t) || capIsMac(t) || /^Device-\d+$/.test(t) || t === 'router-redacted') return;
    const k = t.toLowerCase();
    if (routerHost && k === routerHost.toLowerCase()) return;
    if (CAP_GENERIC.has(k)) return;
    if (t.length >= 2) setLit(t, label);
    if (k.endsWith('.local') && t.length > 8) {
      const base = t.slice(0, -6);
      if (base.length >= 3 && !CAP_GENERIC.has(base.toLowerCase())) setLit(base, label);
    }
  };

  const mapDeviceName = (val, mac) => {
    if (typeof val !== 'string') return val;
    const t = val.trim();
    if (!t || /^Device-\d+$/.test(t) || t === 'router-redacted') return val;
    const k = t.toLowerCase();
    if (routerHost && k === routerHost.toLowerCase()) return 'router-redacted';
    if (capIsMac(t)) return mapMAC(t);
    if (capIsV4(t)) return mapIPv4(t);
    if (capIsV6(t)) return '[redacted-ip6]';
    if (CAP_GENERIC.has(k)) return val;
    if (litMap.has(k)) return litMap.get(k).repl;
    const label = getDeviceLabel(mac, t);
    registerDeviceName(t, label);
    return litMap.get(k)?.repl || label;
  };

  const mapUrl = u => {
    if (typeof u !== 'string') return u;
    return u.replace(/^(https?:\/\/)(\[[^\]]+\]|[^/:?#]+)(:\d+)?/i, (_, sch, host, p = '') => {
      if (host.startsWith('[')) return `${sch}[redacted-ip6]${p}`;
      if (capIsV4(host)) return `${sch}${mapIPv4(host)}${p}`;
      if (capLooksDomain(host)) return `${sch}${mapDomain(host)}${p}`;
      return `${sch}${host}${p}`;
    });
  };

  const learnDevice = d => {
    if (!d || typeof d !== 'object') return;
    if (d.mac) mapMAC(d.mac);
    if (d.ip4) mapIPv4(d.ip4);
    if (d.link && d.link.ssid) mapSSID(d.link.ssid);
    if (d.link && d.link.bssid) mapMAC(d.link.bssid);
    const mdName = d.mdns && typeof d.mdns === 'object' ? d.mdns.name : null;
    const candidates = [d.name, d.host, mdName].filter(v => typeof v === 'string' && v.trim() && !capIsV4(v) && !capIsV6(v) && !capIsMac(v) && !CAP_GENERIC.has(v.trim().toLowerCase()));
    if (candidates.length) {
      const label = getDeviceLabel(d.mac, candidates[0]);
      for (const c of candidates) registerDeviceName(c, label);
    }
    if (d.dns && Array.isArray(d.dns.domains)) {
      for (const row of d.dns.domains) if (Array.isArray(row) && typeof row[0] === 'string') mapAddrOrDomain(row[0]);
    }
    if (Array.isArray(d.flows)) {
      for (const row of d.flows) if (Array.isArray(row) && typeof row[0] === 'string') mapAddrOrDomain(row[0]);
    }
    if (d.using && typeof d.using === 'object') {
      if (Array.isArray(d.using.sites)) for (const row of d.using.sites) if (Array.isArray(row) && typeof row[0] === 'string') mapAddrOrDomain(row[0]);
      if (Array.isArray(d.using.ips)) for (const row of d.using.ips) if (Array.isArray(row) && typeof row[0] === 'string') mapAddrOrDomain(row[0]);
    }
  };

  const learnDiagEvents = list => {
    if (!Array.isArray(list)) return;
    for (const ev of list) {
      if (!ev || typeof ev !== 'object') continue;
      if (ev.mac) mapMAC(ev.mac);
      if (typeof ev.device === 'string' && ev.device.trim() && !capIsMac(ev.device) && !capIsV4(ev.device) && !capIsV6(ev.device)) {
        const label = getDeviceLabel(ev.mac, ev.device);
        registerDeviceName(ev.device, label);
      }
    }
  };

  const learnState = st => {
    if (!st || typeof st !== 'object') return;
    if (st.router && st.router.hostname) registerRouterHost(st.router.hostname);
    if (st.you && st.you.mac) mapMAC(st.you.mac);
    if (st.you && st.you.ip) mapIPv4(st.you.ip);
    if (Array.isArray(st.radios)) {
      for (const r of st.radios) {
        if (!r || !Array.isArray(r.bss)) continue;
        for (const b of r.bss) {
          if (!b) continue;
          if (b.ssid) mapSSID(b.ssid);
          if (b.bssid) mapMAC(b.bssid);
        }
      }
    }
    if (Array.isArray(st.devices)) for (const d of st.devices) learnDevice(d);
    if (Array.isArray(st.offline)) for (const d of st.offline) learnDevice(d);
    if (Array.isArray(st.nodes)) {
      for (const n of st.nodes) {
        if (!n) continue;
        if (n.mac) mapMAC(n.mac);
        if (n.ip4) mapIPv4(n.ip4);
        if (n.id === 'self') { if (n.name) registerRouterHost(n.name); }
        else if (n.name) registerDeviceName(n.name, getDeviceLabel(n.mac, n.name));
      }
    }
    for (const k of ['lookouts', 'lookouts_unlisted', 'lookouts_missing']) {
      if (!Array.isArray(st[k])) continue;
      for (const lk of st[k]) {
        if (!lk) continue;
        if (lk.mac) mapMAC(lk.mac);
        if (lk.ip4) mapIPv4(lk.ip4);
        if (lk.name) registerDeviceName(lk.name, getDeviceLabel(lk.mac, lk.name));
      }
    }
    if (st.diagnostics && Array.isArray(st.diagnostics.events)) learnDiagEvents(st.diagnostics.events);
    if (Array.isArray(st.feed)) {
      for (const row of st.feed) {
        if (!Array.isArray(row)) continue;
        if (typeof row[1] === 'string') mapAddrOrDomain(row[1]);
        if (typeof row[2] === 'string') mapAddrOrDomain(row[2]);
      }
    }
    if (st.adblock && typeof st.adblock === 'object') {
      if (Array.isArray(st.adblock.allow)) for (const d of st.adblock.allow) if (typeof d === 'string') mapDomain(d);
      if (Array.isArray(st.adblock.deny)) for (const d of st.adblock.deny) if (typeof d === 'string') mapDomain(d);
      if (Array.isArray(st.adblock.top)) for (const row of st.adblock.top) if (Array.isArray(row) && typeof row[0] === 'string') mapDomain(row[0]);
    }
    if (st.vpn && Array.isArray(st.vpn.conns)) {
      for (const c of st.vpn.conns) {
        if (!c) continue;
        if (typeof c.server === 'string') mapAddrOrDomain(c.server);
        if (typeof c.endpoint === 'string') mapAddrOrDomain(c.endpoint);
      }
    }
  };

  const buildLitRx = () => {
    if (!litDirty) return litRx;
    litDirty = false;
    const keys = [...litMap.keys()].filter(k => k.length >= 3 && !CAP_GENERIC.has(k)).sort((a, b) => b.length - a.length);
    litRx = keys.length
      ? new RegExp(`(?<![\\p{L}\\p{N}_])(?:${keys.map(k => capReEsc(litMap.get(k).orig)).join('|')})(?![\\p{L}\\p{N}_])`, 'giu')
      : null;
    return litRx;
  };

  const redactText = s => {
    if (typeof s !== 'string' || !s) return s;
    let out = s;
    // Single-pass literal replacement for learned SSIDs, router hostname, and device/mDNS names
    const rx = buildLitRx();
    if (rx) out = out.replace(rx, m => litMap.get(m.toLowerCase())?.repl || m);
    // MAC addresses (colon and dash formats)
    out = out.replace(CAP_MAC_RE, m => mapMAC(m));
    out = out.replace(CAP_MAC_DASH_RE, m => mapMAC(m));
    // IPv4 addresses (preserving optional CIDR prefix)
    out = out.replace(CAP_V4_RE, (_, ip, cidr = '') => mapIPv4(ip, cidr));
    // IPv6 addresses
    out = out.replace(CAP_V6_RE, m => capV6Ok(m) ? '[redacted-ip6]' : m);
    // Domains (preserve file extensions, known-redacted placeholders, and app/code identifiers)
    out = out.replace(CAP_DOM_RE, m => {
      const l = m.toLowerCase();
      if (l.endsWith('.redacted') || l.endsWith('.example') || l.endsWith('.local')) return m;
      const parts = l.split('.');
      const tld = parts[parts.length - 1];
      if (!CAP_TLDS.has(tld) && !domMap.has(l)) return m;
      return mapDomain(m);
    });
    return out;
  };

  const redactObj = (v, key = '', ctx = '') => {
    if (v == null || typeof v === 'number' || typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      if (ctx === 'perf') return v;
      if (CAP_PRESERVE_KEYS.has(key)) return v;
      if (key === 'ssid' || key === 'mesh_id') return mapSSID(v);
      if (key === 'bssid' || key === 'mac' || key === 'gateway_mac') return capIsMac(v) ? mapMAC(v) : redactText(v);
      if (key === 'hostname') return ctx === 'router' ? 'router-redacted' : mapDeviceName(v);
      if (key === 'host' || key === 'device') return mapDeviceName(v);
      if (key === 'name') {
        if (ctx === 'self_node') return 'router-redacted';
        if (ctx === 'device' || ctx === 'mdns' || ctx === 'node' || ctx === 'lookout') return mapDeviceName(v);
        return redactText(v);
      }
      if (key === 'ip' || key === 'ip4' || key === 'peer' || key === 'gateway' || key === 'gateway_ip4' || key === 'cidr4' || key === 'confirmed_addr') return mapAddrOrDomain(v);
      if (key === 'ip6' || key === 'prefix6') return capIsV6(v) ? '[redacted-ip6]' : redactText(v);
      if (key === 'url' || key === 'link') return mapUrl(v);
      if (key === 'server' || key === 'endpoint') return mapAddrOrDomain(v);
      return redactText(v);
    }
    if (Array.isArray(v)) {
      if (ctx === 'perf') return v.map(x => redactObj(x, '', 'perf'));
      if (key === 'ip6' || key === 'prefixes6') return v.map(x => typeof x === 'string' && x.includes(':') ? '[redacted-ip6]' : redactObj(x, key, ctx));
      if (key === 'dns' || key === 'dns4') return v.map(x => typeof x === 'string' ? mapAddrOrDomain(x) : redactObj(x, key, ctx));
      if (key === 'domains' && ctx === 'dns') return v.map(row => Array.isArray(row) ? [mapAddrOrDomain(row[0]), ...row.slice(1)] : redactObj(row, key, ctx));
      if (key === 'flows') return v.map(row => Array.isArray(row) ? [mapAddrOrDomain(row[0]), ...row.slice(1)] : redactObj(row, key, ctx));
      if (key === 'feed') return v.map(row => Array.isArray(row) ? [row[0], mapAddrOrDomain(row[1]), mapAddrOrDomain(row[2]), ...row.slice(3)] : redactObj(row, key, ctx));
      if (key === 'events' && ctx === 'state') {
        return v.map(row => Array.isArray(row) && row.length >= 4
          ? [row[0], capIsMac(row[1]) ? mapMAC(row[1]) : redactText(row[1]), row[2], redactText(row[3])]
          : redactObj(row, key, ctx));
      }
      if ((key === 'allow' || key === 'deny') && ctx === 'adblock') return v.map(d => typeof d === 'string' ? mapDomain(d) : d);
      if (key === 'top' && ctx === 'adblock') return v.map(row => Array.isArray(row) ? [mapDomain(row[0]), ...row.slice(1)] : redactObj(row, key, ctx));
      if (key === 'sites' && ctx === 'using') return v.map(row => Array.isArray(row) ? [mapAddrOrDomain(row[0]), ...row.slice(1)] : redactObj(row, key, ctx));
      if (key === 'ips' && ctx === 'using') return v.map(row => Array.isArray(row) ? [mapAddrOrDomain(row[0]), ...row.slice(1)] : redactObj(row, key, ctx));
      if ((key === 'fresh' || key === 'rates') && ctx === 'using') {
        return v.map(row => Array.isArray(row)
          ? [row[1] === 'site' || capLooksDomain(row[0]) || capIsV4(row[0]) || capIsV6(row[0]) ? mapAddrOrDomain(row[0]) : row[0], ...row.slice(1)]
          : redactObj(row, key, ctx));
      }
      if (key === 'services' && ctx === 'mdns') return v.map(s => typeof s === 'string' && s.startsWith('_') ? s : redactObj(s, '', ctx));
      if (key === 'devices' || key === 'offline') return v.map(d => redactObj(d, '', 'device'));
      if (key === 'nodes') return v.map(n => redactObj(n, '', n && n.id === 'self' ? 'self_node' : 'node'));
      if (key === 'lookouts' || key === 'lookouts_unlisted' || key === 'lookouts_missing') return v.map(lk => redactObj(lk, '', 'lookout'));
      if (key === 'samples') return v.map(s => redactObj(s, '', 'sample'));
      return v.map(x => redactObj(x, '', ctx));
    }
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      if (ctx === 'sample' && k === 'perf') { out[k] = redactObj(val, k, 'perf'); continue; }
      if (ctx === 'sample' && k === 'state') { out[k] = redactObj(val, k, 'state'); continue; }
      if (ctx === 'perf') { out[k] = redactObj(val, k, 'perf'); continue; }
      let nextCtx = ctx;
      if (k === 'router') nextCtx = 'router';
      else if (k === 'mdns') nextCtx = 'mdns';
      else if (k === 'dns' && ctx === 'device') nextCtx = 'dns';
      else if (k === 'using' && ctx === 'device') nextCtx = 'using';
      else if (k === 'adblock') nextCtx = 'adblock';
      else if (k === 'diagnostics') nextCtx = 'diagnostics';
      out[k] = redactObj(val, k, nextCtx);
    }
    return out;
  };

  return {
    learnReport(raw) {
      if (!raw || typeof raw !== 'object') return;
      if (raw.dg && Array.isArray(raw.dg.events)) learnDiagEvents(raw.dg.events);
      if (Array.isArray(raw.samples)) {
        for (const s of raw.samples) if (s && s.state) learnState(s.state);
      }
      buildLitRx();
    },
    redactReport(raw) {
      const active = redactObj(raw.dg?.active || [], 'active', 'diagnostics');
      const events = redactObj(raw.dg?.events || [], 'events', 'diagnostics');
      const samples = redactObj(raw.samples || [], 'samples', 'samples');
      return { active, events, samples };
    },
    redactText
  };
}

function buildDiagReport(raw, redactOn) {
  const dg = obj(raw.dg);
  let active = dg.active || [];
  let events = dg.events || [];
  let samples = raw.samples || [];
  let headerLines = [
    '====================================================================',
    'LOOKOUT MXV COMPLETE ROUTER DIAGNOSTICS REPORT (30-SECOND CAPTURE)',
    '====================================================================',
    `Started At:      ${raw.startedAt}`,
    `Completed At:    ${raw.completedAt}`,
    `Samples Taken:   ${samples.length} (3s interval over 30s)`,
  ];
  if (redactOn) {
    const R = createDiagRedactor();
    R.learnReport(raw);
    const red = R.redactReport(raw);
    active = red.active;
    events = red.events;
    samples = red.samples;
    headerLines.push('Redacted:        yes');
  }
  headerLines.push(
    `Router WAN Ping: ${dg.isp_ping_ms != null ? dg.isp_ping_ms + ' ms (baseline ~' + (dg.baseline_ping_ms || '?') + ' ms)' : 'N/A'}`,
    `Diag Status:     ${dg.status || 'unknown'} (affected devices: ${dg.affected_devices || 0})`,
  );
  const text = [
    ...headerLines,
    '',
    '--- ACTIVE DIAGNOSTIC ALERTS ---',
    JSON.stringify(active, null, 2),
    '',
    '--- RECENT DIAGNOSTIC INCIDENTS ---',
    JSON.stringify(events, null, 2),
    '',
    '--- TIMESTAMPED 30s TELEMETRY SAMPLES (PERF + STATE) ---',
    JSON.stringify(samples, null, 2),
    ''
  ].join('\n');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `lookout-mxv-router-diagnostics-${stamp}${redactOn ? '-redacted' : ''}.txt`;
  return { text, filename };
}

function downloadDiagFile(text, filename) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------- wiring ---------- */
const sb = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
function draw() { if (Date.now() - P.at >= 10000) poll(); paint(); }
document.addEventListener('click', e => {
  const t = e.target; if (!t.closest || (!t.closest('#v-perf') && !t.closest('#v2ToolsBody'))) return;
  if (t.closest('#pfRetryBtn')) { P.err = ''; poll(true); return paint(true); }
  const r = t.closest('[data-pfr]'); if (r) { P.range = r.dataset.pfr; P.hi = null; P.drawn = null; return paint(true); }
  const capBtn = t.closest('#pfCaptureBtn');
  if (capBtn) {
    if (P.capturing) return;
    if (P.capDone && P.lastRawCaptureJson) {
      const { text, filename } = buildDiagReport(JSON.parse(P.lastRawCaptureJson), !!P.capRedact);
      downloadDiagFile(text, filename);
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
          P.lastRawCaptureJson = JSON.stringify({ startedAt, completedAt, dg, samples });
          const { text, filename } = buildDiagReport(JSON.parse(P.lastRawCaptureJson), !!P.capRedact);
          P.lastReportText = text;
          P.capturing = false;
          P.capDone = true;
          P.capSamples = samples.length;
          P.capNote = `Saved ${samples.length} samples`;
          paint(true);
          downloadDiagFile(text, filename);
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
  if (t && t.id === 'pfRedactChk') { P.capRedact = !!t.checked; saveCapRedact(P.capRedact); return; }
  if (t && t.id === 'pfRangeSel') { P.range = t.value; P.hi = null; P.drawn = null; t.blur(); paint(true); if (window.V2 && window.V2.applyPageLayout) { try { window.V2.applyPageLayout('processes'); } catch (e) {} } }
});
addEventListener('resize', () => { if (P.data && (document.querySelector('#v-perf.on') || document.querySelector('#v2ToolsBody #pfBody'))) { const el = $('pfBody'); if (el) { el.__h = null; P.drawn = null; paint(true); } } });
function clear() {
  if (P.busy || P.data || P.at) {
    P.epoch++;
    P.busy = false; P.data = P.rev = P.open = P.hi = null;
    P.at = 0; P.err = '';
    put('pfBody', '');
  }
}
function ensureContainer(target) {
  let pf = $('pfBody');
  if (!pf) {
    pf = document.createElement('div');
    pf.id = 'pfBody';
    if (target) target.appendChild(pf);
    else {
      const host = document.querySelector('#v-perf .fw') || document.body;
      host.appendChild(pf);
    }
  } else if (target && pf.parentElement !== target) {
    target.appendChild(pf);
  }
  return pf;
}
function setMode(m) {
  P.sort = m === 'mem' ? 'mem' : (m === 'net' ? 'net' : 'cpu');
  P.open = null; P.hi = null; P.drawn = null;
  if (P.data) paint(true);
  if (!P.data || Date.now() - P.at >= 5000) poll(true);
}
window.LK_PERF = { draw, clear, setMode, poll: () => poll(true), ensureContainer, paint: () => paint(true), data: () => P.data };
})();
