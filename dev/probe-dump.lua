#!/usr/bin/lua
-- Print what probe selection chooses and what every phase 5 probe returns, as JSON.
--   lua dev/probe-dump.lua                    on this machine (a router, or a lab container)
--   lua dev/probe-dump.lua <fixture dir>      against a replay fixture (tests/fixtures/...)
-- Read-only: only detect() and the read methods are called (no sync/block/kick/setup).
local here = debug.getinfo(1, "S").source:match("^@(.*)/dev/probe%-dump%.lua$") or "."
package.path = here .. "/router/lib/?.lua;" .. package.path
local sys = require "lookout.sys"
local fix = arg[1]
local tmp = os.tmpname(); os.remove(tmp); os.execute("mkdir -p " .. tmp)
sys.setup({ replay = fix, own = { RUN = tmp } })
local S = require "lookout.probes.select"
local ctx = { cfg = { run_dir = tmp, profile = "generic" }, sys = sys }
local probes, report = S.choose(ctx)
local out = { report = report, data = {} }
local function try(name, p, method, ...)
  if p and p[method] then
    local ok, a, b = pcall(p[method], p, ...)
    out.data[name] = ok and (a or { error = b }) or { error = tostring(a) }
  end
end
try("board", probes.system, "board"); try("sample", probes.system, "sample"); try("storage", probes.system, "storage", { "/tmp" })
try("topology", probes.net, "topology"); try("counters", probes.net, "counters")
try("radios", probes.wifi, "radios"); try("stations", probes.wifi, "stations")
try("leases", probes.leases, "leases"); try("ports", probes.ports, "ports")
try("fw_list", probes.fw, "list"); try("offload", probes.fw, "offload"); try("fw_status", probes.fw, "status")
try("dns_status", probes.dns_setup, "status"); try("dns_plan", probes.dns_setup, "setup", true)
try("last_crash", probes.crash, "last_crash"); try("candidates", probes.storage, "candidates")
os.execute("rm -rf " .. tmp)
print(sys.json.stringify(out, true))
