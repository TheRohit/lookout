-- Golden v1 parity. tests/golden/<fixture>/<mode>/ was produced by the pre-refactor collector
-- (tests/golden/make.lua). The code in router/ must reproduce it byte for byte: the state
-- document, every file written to the data and run dirs, and the commands it tried to run.
-- The only allowed differences are the deliberate renames listed in NORM.
local T = ...
local G = require "golden"

-- golden text -> what the renamed code says instead (section 12.2 of the plan)
local NORM = {
  { "NETDASH_BLOCK", "LOOKOUT_BLOCK" },
  -- helper scripts are told the run dir when it is not the default /tmp/lookout (in the
  -- tests it is a temp dir; on Airtel it is the default, so the command line is unchanged)
  { "exec %$BASE/([%w%-]+)%.sh", "exec LOOKOUT_RUN=$RUN $BASE/%1.sh" },
}

local native = T.readf(T.ROOT .. "/router/lookoutd.lua") ~= nil

local function check(kind, mode, fixture, opts)
  local golden = G.load(T.ROOT .. "/tests/golden/" .. fixture .. "/" .. mode)
  T.ok(next(golden) ~= nil, "golden files exist for " .. fixture .. "/" .. mode)
  local r = G.run(kind, mode, T.fixture(fixture), opts)
  T.eq(r.stderr, "", "stderr")
  local d = G.diff(golden, G.snapshot(r), kind == "native" and NORM or nil)
  G.cleanup(r)
  if #d > 0 then error(#d .. " difference(s):\n  " .. table.concat(d, "\n  "), 0) end
end

for _, mode in ipairs({ "oneshot", "loop" }) do
  -- the reference still produces the golden files (guards the harness and the fixture)
  T.test("legacy reference reproduces golden airtel/" .. mode, function() check("legacy", mode, "airtel") end)
  if native then
    T.test("router/lookoutd.lua matches golden airtel/" .. mode .. " (profile pinned)", function()
      check("native", mode, "airtel", { env = { LOOKOUT_PROFILE = "airtel-aot5222zy" } })
    end)
    T.test("router/lookoutd.lua matches golden airtel/" .. mode .. " (profile auto-detected)", function()
      check("native", mode, "airtel")
    end)
  else
    T.test("router/collector.lua matches golden airtel/" .. mode, function()
      check("legacy", mode, "airtel", { src = T.ROOT .. "/router/collector.lua" })
    end)
  end
end
