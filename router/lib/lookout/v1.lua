-- v1: the state document the dashboard reads today (<run>/state.json, "v": 1).
-- Phase 3 seam: normalize.lua will build schema v2 from probe output, and api.lua will
-- serve v1 for one release built from v2 (plan section 12, phase 3). Until then this is
-- the only place that knows the v1 layout.
--
-- The constructor below is copied verbatim from the pre-split collector. Keep the keys, their
-- order and the nil-valued ones exactly as they are: Lua 5.1 lays out a table by insertion
-- order (a nil field in a constructor still claims a slot), and that decides the order of
-- keys in the JSON, which tests/golden compares byte for byte.
--
-- Public: build(L, x) -> state table
--   L  the collector's shared state (cfg, P, rsys, rad, isp_peer, lat, live)
--   x  this cycle: t, up_s, cpu_pct, mt, ma, down_bps, up_bps, devs, offline, apps,
--      retryhist, sync_state
local U = require "lookout.util"
local H = require "lookout.analytics.history"
local Days = require "lookout.analytics.days"
local US = require "lookout.analytics.using"
local AB = require "lookout.analytics.adblock"
local SP = require "lookout.probes.system_proc"
local NP = require "lookout.probes.net_proc"
local DL = require "lookout.probes.dns_dnsmasq"
local r1 = U.r1

local M = {}

function M.build(L, x)
  local cfg, P, rsys, live, ct = L.cfg, L.P, L.rsys, L.live, US.ct
  local WAN = cfg.wan or "wan"
  local t, up_s, cpu_pct, mt, ma = x.t, x.up_s, x.cpu_pct, x.mt, x.ma
  local retryhist = x.retryhist
  local state = {
    v = 1, ts = math.floor(t),
    router = { model = cfg.board.model, fw = rsys.ssh and rsys.ssh.sw or cfg.board.fw, ssh = rsys.ssh, soc = cfg.board.soc, uptime = math.floor(up_s),
               cpu = r1(cpu_pct), mem_total = mt, mem_avail = ma, load = SP.loadavg(),
               conntrack = ct.count, conntrack_max = ct.max, lan_ip = cfg.lan_ip,
               cpu_hist = rsys.cpuh, mem_hist = rsys.memh, flash = rsys.flash, ramdisk = rsys.ramdisk,
               nd = { collector_kb = rsys.self_kb, httpd_kb = rsys.httpd_kb, data_kb = rsys.data_kb, tmp_kb = rsys.tmp_kb } },
    wan = { ifname = WAN, ip = NP.addr(WAN), peer = L.isp_peer,
            down = math.floor(x.down_bps), up = math.floor(x.up_bps), today_rx = P.today.rx, today_tx = P.today.tx,
            spark = live.spark, lat = L.lat },
    radios = L.rad,
    hist = { h1 = P.h1, d1 = P.d1, w1 = P.w1, m1 = P.m1, tot = H.totals(t) },
    devices = x.devs, offline = x.offline,
    retry = { ["5"] = retryhist[5], ["2.4"] = retryhist[2.4] },
    dns = { today = P.today.dns, cached = P.today.cached, fwd = P.today.fwd, fail = P.today.fail, apps = x.apps,
            logging = DL.logging() },
    feed = ct.feed,
    sync = x.sync_state,
    adblock = AB.ab,
    days = Days.list(),
    events = P.events,
  }
  return state
end

return M
