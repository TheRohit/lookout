-- Golden-output runs. A run copies a fixture's data/ and run/ seeds into a fresh temp dir,
-- runs the collector in replay mode with a frozen clock, then snapshots everything it produced:
--   stdout.json   what --oneshot printed (the v1 state document)
--   exec.log      commands the collector tried to run (replay never runs them)
--   base/...      every file under the base dir (data/ is the flash store)
--   run/...       every file under the run dir (RAM)
-- Two runners produce the same snapshot shape:
--   legacy  tests/harness/legacy.lua on tests/legacy/collector_v1.lua (the reference)
--   native  router/lookoutd.lua with LOOKOUT_REPLAY (the code being shipped)
local M = {}
local T = require "t"

M.TZ = "IST-5:30"   -- a non-UTC zone, so UTC/local mix-ups show up
M.LOOP_TICKS = 9

local function q(s) return "'" .. tostring(s):gsub("'", "'\\''") .. "'" end

local function prepare(fixture, mode)
  local tmp = T.tmpdir()
  local base, run = tmp .. "/base", tmp .. "/run"
  os.execute("mkdir -p " .. base .. "/data " .. run)
  os.execute("cp -R " .. q(fixture) .. "/data/. " .. base .. "/data/ 2>/dev/null")
  os.execute("cp -R " .. q(fixture) .. "/run/. " .. run .. "/ 2>/dev/null")
  if mode == "loop" then T.writef(run .. "/viewer", "") end   -- someone is watching: 2 s ticks
  return tmp, base, run
end

-- mode: "oneshot" or "loop"; kind: "legacy" or "native"; opts.env: extra env (table);
-- opts.setup(base, run): change the prepared dirs before the run
function M.run(kind, mode, fixture, opts)
  opts = opts or {}
  local tmp, base, run = prepare(fixture, mode)
  if opts.setup then opts.setup(base, run) end   -- e.g. a migrated lookout.conf (sinks_test)
  local env = { "TZ=" .. M.TZ }
  local cmd
  if kind == "legacy" then
    env[#env + 1] = "REPLAY_DIR=" .. q(fixture)
    env[#env + 1] = "REPLAY_BASE=" .. base
    env[#env + 1] = "REPLAY_RUN=" .. run
    env[#env + 1] = "REPLAY_TRACE=" .. tmp .. "/trace"
    env[#env + 1] = mode == "oneshot" and "REPLAY_ONESHOT=1" or ("REPLAY_TICKS=" .. M.LOOP_TICKS)
    cmd = "lua " .. T.ROOT .. "/tests/harness/legacy.lua " .. (opts.src or (T.ROOT .. "/tests/legacy/collector_v1.lua"))
  else
    env[#env + 1] = "LOOKOUT_REPLAY=" .. q(fixture)
    env[#env + 1] = "LOOKOUT_BASE=" .. base
    env[#env + 1] = "LOOKOUT_RUN=" .. run
    env[#env + 1] = "LOOKOUT_REPLAY_TRACE=" .. tmp .. "/trace"
    env[#env + 1] = mode == "oneshot" and "LOOKOUT_ONESHOT=1" or ("LOOKOUT_TICKS=" .. M.LOOP_TICKS)
    cmd = "lua " .. (opts.src or (T.ROOT .. "/router/lookoutd.lua"))
  end
  for k, v in pairs(opts.env or {}) do env[#env + 1] = k .. "=" .. q(v) end
  local full = "cd " .. tmp .. " && env " .. table.concat(env, " ") .. " " .. cmd .. " > " .. tmp .. "/stdout 2> " .. tmp .. "/stderr"
  local rc = os.execute(full)
  return { tmp = tmp, base = base, run = run, rc = rc, stderr = T.readf(tmp .. "/stderr") or "", trace = T.readf(tmp .. "/trace") or "" }
end

-- the files a run produced, as { [relative path] = contents }
function M.snapshot(r)
  local s = {}
  local out = T.readf(r.tmp .. "/stdout") or ""
  if out ~= "" then s["stdout.json"] = out end
  local ex = {}
  for line in r.trace:gmatch("[^\n]+") do if line:match("^exec ") then ex[#ex + 1] = line end end
  if #ex > 0 then s["exec.log"] = table.concat(ex, "\n") .. "\n" end
  for _, top in ipairs({ "base", "run" }) do
    local root = r[top]
    for rel in T.sh("cd " .. root .. " && find . -type f | sort"):gmatch("[^\n]+") do
      rel = rel:gsub("^%./", "")
      s[top .. "/" .. rel] = T.readf(root .. "/" .. rel)
    end
  end
  return s
end

function M.cleanup(r) if r and r.tmp and r.tmp:match("^/tmp/lookout%-test%.") then os.execute("rm -rf " .. r.tmp) end end

-- write a snapshot as a golden folder
function M.save(snap, dir)
  os.execute("rm -rf " .. q(dir) .. " && mkdir -p " .. q(dir))
  for rel, data in pairs(snap) do
    local p = dir .. "/" .. rel
    os.execute("mkdir -p " .. q(p:match("^(.*)/[^/]+$")))
    T.writef(p, data)
  end
end

function M.load(dir)
  local s = {}
  for rel in T.sh("cd " .. q(dir) .. " 2>/dev/null && find . -type f | sort"):gmatch("[^\n]+") do
    rel = rel:gsub("^%./", "")
    s[rel] = T.readf(dir .. "/" .. rel)
  end
  return s
end

-- Differences between a golden snapshot and a produced one. `norm` maps golden text to what
-- the new code is expected to say instead (intentional renames such as the iptables chain).
function M.diff(golden, got, norm)
  local d = {}
  local function n(s) for _, p in ipairs(norm or {}) do s = s:gsub(p[1], p[2]) end; return s end
  local keys = {}
  for k in pairs(golden) do keys[#keys + 1] = k end
  for k in pairs(got) do if golden[k] == nil then keys[#keys + 1] = k end end
  table.sort(keys)
  for _, k in ipairs(keys) do
    local a, b = golden[k], got[k]
    if a == nil then d[#d + 1] = "extra file: " .. k
    elseif b == nil then d[#d + 1] = "missing file: " .. k
    else
      a = n(a)
      if a ~= b then
        local i = 1; while i <= #a and a:sub(i, i) == b:sub(i, i) do i = i + 1 end
        d[#d + 1] = string.format("%s differs at byte %d (%d vs %d bytes)\n          golden: %s\n          got:    %s",
          k, i, #a, #b, a:sub(math.max(1, i - 60), i + 80):gsub("\n", "\\n"), b:sub(math.max(1, i - 60), i + 80):gsub("\n", "\\n"))
      end
    end
  end
  return d
end

return M
