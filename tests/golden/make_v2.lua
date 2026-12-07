#!/usr/bin/lua
-- Regenerate the schema v2 golden files (tests/golden/airtel-v2/ for the synthetic Airtel fixture,
-- tests/golden/airtel-real/ for the real capture) from the current code: the v2 state document of
-- a one-shot and a 9-tick loop run, and the doctor report. Run inside a test image:   lua tests/golden/make_v2.lua
-- Only for an intended change to the v2 output; review the diff before committing it.
-- (The v1 golden files are never regenerated from this code: see make.lua.)
local ROOT = (debug.getinfo(1, "S").source:match("^@(.*)/tests/golden/make_v2%.lua$")) or "."
if ROOT:sub(1, 1) ~= "/" then local p = io.popen("pwd"); ROOT = (p:read("*l") .. "/" .. ROOT):gsub("/%.$", ""); p:close() end
package.path = ROOT .. "/router/lib/?.lua;" .. ROOT .. "/tests/lib/?.lua;" .. package.path
local T = require "t"; T.ROOT = ROOT
local G = require "golden"
local G2 = require "golden2"

-- fixture -> golden folder: the synthetic Airtel fixture and the real capture (2026-12-07)
local SETS = { { "airtel", G2.DIR }, { "airtel-real", "tests/golden/airtel-real" } }
for _, set in ipairs(SETS) do
  local fx, dir = set[1], set[2]
  for _, mode in ipairs({ "oneshot", "loop" }) do
    local r = G.run("native", mode, T.fixture(fx), { env = { LOOKOUT_PROFILE = "airtel-aot5222zy" } })
    if r.stderr ~= "" then io.stderr:write(fx .. " " .. mode .. " stderr:\n" .. r.stderr .. "\n") end
    local v2 = G2.split(G.snapshot(r), r)
    G.save(v2, ROOT .. "/" .. dir .. "/" .. mode)
    for k in pairs(v2) do print(mode .. ": " .. dir .. "/" .. mode .. "/" .. k) end
    G.cleanup(r)
  end
  local rep, err = G2.doctor(T.fixture(fx), { LOOKOUT_PROFILE = "airtel-aot5222zy" })
  if err ~= "" then io.stderr:write("doctor stderr:\n" .. err .. "\n") end
  T.writef(ROOT .. "/" .. dir .. "/doctor.json", rep)
  print("doctor: " .. dir .. "/doctor.json")
end
