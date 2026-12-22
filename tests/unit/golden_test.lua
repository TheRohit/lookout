-- Golden parity. tests/golden/<fixture>/<mode>/ was produced by the pre-refactor collector
-- (tests/golden/make.lua). The code in router/ must reproduce it byte for byte: every file
-- written to the data and run dirs, the commands it tried to run, and the v1 state document,
-- which since phase 3 is the v1 that api.lua builds from the collector's v2 document
-- (lib/lookout/v1.lua; tests/lib/golden2.lua). The only allowed differences are the
-- deliberate renames listed in NORM.
-- The v2 documents themselves are compared with tests/golden/airtel-v2/<mode>/ (made by
-- tests/golden/make_v2.lua from this code; regenerate only for an intended v2 change).
local T = ...
local G = require "golden"
local G2 = require "golden2"

-- golden text -> what the renamed code says instead (section 12.2 of the plan)
local NORM = {
  { "NETDASH_BLOCK", "LOOKOUT_BLOCK" },
  -- helper scripts are told the run dir when it is not the default /tmp/lookout (in the
  -- tests it is a temp dir; on Airtel it is the default, so the command line is unchanged)
  { "exec %$BASE/([%w%-]+)%.sh", "exec LOOKOUT_RUN=$RUN $BASE/%1.sh" },
}

local function check(kind, mode, fixture, opts)
  local golden = G.load(T.ROOT .. "/tests/golden/" .. fixture .. "/" .. mode)
  T.ok(next(golden) ~= nil, "golden files exist for " .. fixture .. "/" .. mode)
  local r = G.run(kind, mode, T.fixture(fixture), opts)
  T.eq(r.stderr, "", "stderr")
  local snap = G.snapshot(r)
  local v2
  if kind == "native" then v2 = G2.split(snap, r) end
  local d = kind == "native" and G2.diff_mxv(golden, snap, NORM) or G.diff(golden, snap)
  if v2 then
    local g2 = G.load(T.ROOT .. "/" .. G2.DIR .. "/" .. mode)
    T.ok(next(g2) ~= nil, "v2 golden files exist for " .. mode)
    for _, x in ipairs(G2.diff_mxv(g2, v2, nil, true)) do d[#d + 1] = "v2: " .. x end
  end
  G.cleanup(r)
  if #d > 0 then error(#d .. " difference(s):\n  " .. table.concat(d, "\n  "), 0) end
end

for _, mode in ipairs({ "oneshot", "loop" }) do
  -- the reference still produces the golden files (guards the harness and the fixture)
  T.test("legacy reference reproduces golden airtel/" .. mode, function() check("legacy", mode, "airtel") end)
  T.test("router/lookoutd.lua matches golden airtel/" .. mode .. " (profile pinned)", function()
    check("native", mode, "airtel", { env = { LOOKOUT_PROFILE = "airtel-aot5222zy" } })
  end)
  T.test("router/lookoutd.lua matches golden airtel/" .. mode .. " (profile auto-detected)", function()
    check("native", mode, "airtel")
  end)
end
-- collector.lua is the old entry point, kept as a shim for one release (plan section 2.1)
T.test("router/collector.lua (shim) runs lookoutd.lua: golden airtel/oneshot", function()
  check("native", "oneshot", "airtel", { src = T.ROOT .. "/router/collector.lua" })
end)

-- the doctor report on the Airtel fixture (lookoutd does not write doctor.json in replay)
T.test("doctor report matches golden airtel-v2/doctor.json", function()
  local got, err = G2.doctor(T.fixture("airtel"), { LOOKOUT_PROFILE = "airtel-aot5222zy" })
  T.eq(err, "", "stderr")
  local want = T.readf(T.ROOT .. "/" .. G2.DIR .. "/doctor.json")
  T.ok(want, "golden doctor.json exists")
  local d = G.diff({ ["doctor.json"] = want }, { ["doctor.json"] = got })
  if #d > 0 then error(table.concat(d, "\n"), 0) end
end)
