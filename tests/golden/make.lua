#!/usr/bin/lua
-- Regenerate the golden v1 outputs from the reference collector (tests/legacy/collector_v1.lua,
-- the pre-refactor code) under the replay harness. Run inside a test image:
--   lua tests/golden/make.lua [fixture ...]        (default: airtel)
-- Only do this when the fixture changes; never to make a failing refactor pass.
local ROOT = (debug.getinfo(1, "S").source:match("^@(.*)/tests/golden/make%.lua$")) or "."
if ROOT:sub(1, 1) ~= "/" then local p = io.popen("pwd"); ROOT = (p:read("*l") .. "/" .. ROOT):gsub("/%.$", ""); p:close() end
package.path = ROOT .. "/router/lib/?.lua;" .. ROOT .. "/tests/lib/?.lua;" .. package.path
local T = require "t"; T.ROOT = ROOT
local G = require "golden"

local list = {}
for i = 1, #arg do list[#list + 1] = arg[i] end
if #list == 0 then list = { "airtel" } end
for _, name in ipairs(list) do
  for _, mode in ipairs({ "oneshot", "loop" }) do
    local r = G.run("legacy", mode, T.fixture(name))
    if r.stderr ~= "" then io.stderr:write(name .. "/" .. mode .. " stderr:\n" .. r.stderr .. "\n") end
    local snap = G.snapshot(r)
    local dir = ROOT .. "/tests/golden/" .. name .. "/" .. mode
    G.save(snap, dir)
    local n = 0; for _ in pairs(snap) do n = n + 1 end
    print(string.format("%s/%s: %d files -> %s", name, mode, n, dir))
    G.cleanup(r)
  end
end
