-- Schema v2 golden helpers (phase 3). A native run now produces v2 (stdout.json in one-shot
-- mode, run/state.json in loop mode). split() takes the v2 documents out of a snapshot,
-- replaces each with the v1 document api.lua would serve for it (lib/lookout/v1.lua), so the
-- rest of the snapshot is compared with the v1 golden files as before, and returns the v2
-- documents with the run's temp dirs written as $BASE / $RUN for the v2 golden files.
local M = {}
local T = require "t"
local json = require "luci.jsonc"

M.V2FILES = { "stdout.json", "run/state.json" }
M.DIR = "tests/golden/airtel-v2"

-- Only adjust the legacy expectations. The v2 snapshots are checked verbatim.
-- The old WAN sparkline started at zero. In the synthetic loop ppp111 also
-- vanishes at frame 7. Frame 8 starts a new series with fresh baselines.
M.legacy = {
  { "NETDASH_BLOCK", "LOOKOUT_BLOCK" },   -- rename-shim
  { "exec %$BASE/([%w%-]+)%.sh", "exec LOOKOUT_RUN=$RUN $BASE/%1.sh" },
  { '"spark":%[0,([^%]]+)%],"today_tx"', '"spark":[%1],"today_tx"' },
}
-- Adjust only the original loop's WAN fields. Keep the frozen recording intact.
local loop = json.parse(T.readf(T.ROOT .. "/tests/golden/airtel/loop/run/state.json"))
local function correct(field, n, baseline)
  local key = '"' .. field .. '":'
  M.legacy[#M.legacy + 1] = { key .. n .. '(%D)', key .. (n - baseline) .. '%1' }
end
for direction, baseline in pairs({rx = 28434349199, tx = 9909887558}) do
  local today = "today_" .. direction
  correct(today, loop.wan[today], baseline)
  correct(direction, loop.wan[today], baseline)
  for _, total in pairs(loop.hist.tot) do correct(direction, total[direction], baseline) end
end
local spark = loop.wan.spark
table.remove(spark, 1)
local old = json.stringify(spark):gsub("([%.%[%]])", "%%%1")
M.legacy[#M.legacy + 1] = { '"spark":' .. old .. ',"today_tx"', '"spark":[' .. spark[#spark] .. '],"today_tx"' }

local function replace(s, from, to)
  local out, i = {}, 1
  while true do
    local a, b = s:find(from, i, true)
    if not a then break end
    out[#out + 1] = s:sub(i, a - 1); out[#out + 1] = to; i = b + 1
  end
  out[#out + 1] = s:sub(i)
  return table.concat(out)
end

function M.untemp(s, r)
  for _, p in ipairs({ { r.base, "$BASE" }, { r.run, "$RUN" } }) do
    s = replace(s, p[1], p[2]); s = replace(s, (p[1]:gsub("/", "\\/")), p[2])
  end
  return s
end

function M.split(snap, r)
  local V1 = require "lookout.v1"
  local v2 = {}
  for _, k in ipairs(M.V2FILES) do
    if snap[k] then
      v2[k] = M.untemp(snap[k], r)
      snap[k] = json.stringify(V1.from_v2(json.parse(snap[k])))
    end
  end
  return v2
end

-- the doctor report for a fixture (tests/harness/doctor.lua in replay), temp dirs untemped
function M.doctor(fixture, env)
  local tmp = T.tmpdir()
  local r = { base = tmp .. "/base", run = tmp .. "/run" }
  os.execute("mkdir -p " .. r.base .. "/data " .. r.run)
  os.execute("cp -R '" .. fixture .. "'/data/. " .. r.base .. "/data/ 2>/dev/null; cp -R '" .. fixture .. "'/run/. " .. r.run .. "/ 2>/dev/null")
  local e = { "LOOKOUT_REPLAY='" .. fixture .. "'", "LOOKOUT_BASE=" .. r.base, "LOOKOUT_RUN=" .. r.run, "TZ=IST-5:30" }
  for k, v in pairs(env or {}) do e[#e + 1] = k .. "='" .. v .. "'" end
  local out = T.sh("env " .. table.concat(e, " ") .. " lua " .. T.ROOT .. "/tests/harness/doctor.lua 2>" .. tmp .. "/err")
  local err = T.readf(tmp .. "/err") or ""
  os.execute("rm -rf " .. tmp)
  return M.untemp(out, r), err
end

return M
