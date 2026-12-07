-- setupcode: the one-time setup code, setup sessions and the wrong-code rate limit (plan 16.2).
--
-- The code is 128 random bits written as 26 Crockford base32 characters (stored upper case in
-- the token file, mode 600; printed lower case in groups of five: 7kq2m-9xd4w-fpr3t-zh8cn-v6jep2).
-- A typed code is normalised before the comparison: case, dashes and spaces are ignored and
-- O, I, L read as 0, 1, 1. The code has no time limit (a router without a clock battery may not
-- know the time yet).
--
-- POST /api/setup/claim exchanges the code for a session: a random id kept as an empty file
-- named after it in a directory only the web server can write (<run>/websetup), sent back as
-- an HttpOnly cookie. Wrong codes: 5 within a minute, then checks pause for 60 s.
--
--   new() -> code | nil                 26 characters, from /dev/urandom
--   pretty(code) -> "xxxxx-xxxxx-..."   norm(text) -> the 26 characters, or what is left
--   valid(code) -> bool                 same(a, b) -> bool (no early exit)
--   read(path) -> code | nil            a token file in the old 32-hex format reads as nil
--   token_path(cfg) -> path             write(path[, owner]) -> code | nil, why
--   limit(dir, now) -> retry_s | nil    paused?   fail(dir, now) -> left, retry_s   ok(dir)
--   session_new(dir) -> id | nil        session_ok(dir, id, now) -> bool   sessions_clear(dir)
local sys = require "lookout.sys"
local M = {}

M.ALPHA = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
M.LEN = 26
M.LIMIT_N, M.LIMIT_WINDOW, M.LIMIT_PAUSE = 5, 60, 60
M.SESSION_S = 12 * 3600      -- a claimed browser stays signed in to the wizard this long

local function random(n)
  local f = sys.open("/dev/urandom", "rb")
  local b = f and f:read(n); if f then f:close() end
  if not b or #b ~= n then return nil end
  return b
end

-- bytes -> Crockford base32, most significant bits first; the last character carries the
-- remaining bits padded with zeros (16 bytes: 25 full characters and one of 3 bits)
function M.encode(bytes)
  local out, buf, bits = {}, 0, 0
  for i = 1, #bytes do
    buf = buf * 256 + bytes:byte(i); bits = bits + 8
    while bits >= 5 do
      bits = bits - 5
      local p = 2 ^ bits
      local idx = math.floor(buf / p) % 32
      buf = buf % p
      out[#out + 1] = M.ALPHA:sub(idx + 1, idx + 1)
    end
  end
  if bits > 0 then local idx = (buf * 2 ^ (5 - bits)) % 32; out[#out + 1] = M.ALPHA:sub(idx + 1, idx + 1) end
  return table.concat(out)
end

function M.new() local b = random(16); return b and M.encode(b) end
function M.hex(n) local b = random(n or 16); return b and (b:gsub(".", function(c) return string.format("%02x", c:byte()) end)) end

function M.norm(s)
  s = tostring(s or ""):upper():gsub("[^%w]", "")
  return (s:gsub("O", "0"):gsub("[IL]", "1"))
end
function M.valid(c) return type(c) == "string" and #c == M.LEN and c:match("^[" .. M.ALPHA .. "]+$") ~= nil end
function M.pretty(c)
  c = tostring(c or ""):lower()
  local g = {}
  for i = 1, 16, 5 do g[#g + 1] = c:sub(i, i + 4) end
  g[#g + 1] = c:sub(21)
  return table.concat(g, "-")
end

-- compare without stopping at the first difference
function M.same(a, b)
  if type(a) ~= "string" or type(b) ~= "string" or b == "" then return false end
  local d = #a == #b and 0 or 1
  for i = 1, #b do if a:byte(i) ~= b:byte(i) then d = d + 1 end end
  return d == 0
end

-- where the code is kept: /etc/lookout/setup-token on package installs (settings in UCI, the web
-- server owns the file), else <data_dir>/setup-token (tarball installs)
M.ETC = "/etc/lookout"
function M.token_path(cfg)
  if require("lookout.settings").load(cfg.base).src == "uci" then return M.ETC .. "/setup-token" end
  return (cfg.data_dir or ".") .. "/setup-token"
end

-- a new code in path (mode 600, created empty first so it is never readable by others); owner:
-- the web user, who checks it on a package install. Returns the code, or nil and why.
function M.write(path, owner)
  local c = M.new(); if not c then return nil, "no random source" end
  local dir = path:match("^(.*)/[^/]+$")
  if dir then sys.mkdir(dir) end
  if not sys.writef_private(path, c .. "\n") then return nil, "cannot write " .. path end
  if owner then sys.exec("chown " .. owner .. ":" .. owner .. " '" .. path:gsub("'", "'\\''") .. "'") end
  return c
end

function M.read(path)
  local t = M.norm((sys.readf(path) or ""):match("^%s*(%S+)") or "")
  return M.valid(t) and t or nil
end

------------------------------------------------------------------ rate limit
-- <dir>/limit.json = { fails = { t, ... }, until = t }
local function lim(dir) local j = sys.loadjson(dir .. "/limit.json", nil); return type(j) == "table" and j or { fails = {} } end
function M.limit(dir, now)
  local j = lim(dir)
  local u = tonumber(j["until"])
  if u and now < u then return math.max(1, math.ceil(u - now)) end
  return nil
end
function M.fail(dir, now)
  local j = lim(dir)
  local f = {}
  for _, t in ipairs(type(j.fails) == "table" and j.fails or {}) do if tonumber(t) and now - t < M.LIMIT_WINDOW then f[#f + 1] = t end end
  f[#f + 1] = now
  if #f >= M.LIMIT_N then
    sys.writef(dir .. "/limit.json", sys.json.stringify({ fails = {}, ["until"] = now + M.LIMIT_PAUSE }))
    return 0, M.LIMIT_PAUSE
  end
  sys.writef(dir .. "/limit.json", sys.json.stringify({ fails = f }))
  return M.LIMIT_N - #f
end
function M.ok(dir) sys.remove(dir .. "/limit.json") end

------------------------------------------------------------------ sessions
local function sid_ok(id) return type(id) == "string" and #id == 32 and id:match("^%x+$") ~= nil end
function M.session_new(dir)
  local id = M.hex(16); if not id then return nil end
  local f = sys.open(dir .. "/s-" .. id, "w"); if not f then return nil end
  f:close()
  return id
end
function M.session_ok(dir, id, now)
  if not sid_ok(id) then return false end
  local st = sys.lstat(dir .. "/s-" .. id)
  return st ~= nil and st.type == "reg" and (now or sys.time()) - (st.mtime or 0) <= M.SESSION_S
end
function M.sessions_clear(dir)
  for _, n in ipairs(sys.ls(dir)) do if n:match("^s%-%x+$") then sys.remove(dir .. "/" .. n) end end
end

return M
