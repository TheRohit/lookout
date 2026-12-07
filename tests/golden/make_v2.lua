#!/usr/bin/lua
-- Regenerate the schema v2 golden files (tests/golden/airtel-v2/) from the current code: the
-- v2 state document of a one-shot and a 9-tick loop run on the Airtel fixture, and the doctor
-- report. Run inside a test image:   lua tests/golden/make_v2.lua
-- Only for an intended change to the v2 output; review the diff before committing it.
-- (The v1 golden files are never regenerated from this code: see make.lua.)
local ROOT = (debug.getinfo(1, "S").source:match("^@(.*)/tests/golden/make_v2%.lua$")) or "."
if ROOT:sub(1, 1) ~= "/" then local p = io.popen("pwd"); ROOT = (p:read("*l") .. "/" .. ROOT):gsub("/%.$", ""); p:close() end
package.path = ROOT .. "/router/lib/?.lua;" .. ROOT .. "/tests/lib/?.lua;" .. package.path
local T = require "t"; T.ROOT = ROOT
local G = require "golden"
local G2 = require "golden2"

for _, mode in ipairs({ "oneshot", "loop" }) do
  local r = G.run("native", mode, T.fixture("airtel"), { env = { LOOKOUT_PROFILE = "airtel-aot5222zy" } })
  if r.stderr ~= "" then io.stderr:write(mode .. " stderr:\n" .. r.stderr .. "\n") end
  local v2 = G2.split(G.snapshot(r), r)
  G.save(v2, ROOT .. "/" .. G2.DIR .. "/" .. mode)
  for k in pairs(v2) do print(mode .. ": " .. G2.DIR .. "/" .. mode .. "/" .. k) end
  G.cleanup(r)
end
local rep, err = G2.doctor(T.fixture("airtel"), { LOOKOUT_PROFILE = "airtel-aot5222zy" })
if err ~= "" then io.stderr:write("doctor stderr:\n" .. err .. "\n") end
T.writef(ROOT .. "/" .. G2.DIR .. "/doctor.json", rep)
print("doctor: " .. G2.DIR .. "/doctor.json")
