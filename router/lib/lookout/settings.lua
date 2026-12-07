-- settings: lookout's own settings file as sections, for the code that writes it (setup.lua,
-- migrate.lua). Where they live: /etc/config/lookout when it exists and has content (package
-- installs; UCI syntax), else <base>/lookout.conf (tarball installs; the same syntax).
-- config.lua reads the effective configuration; this module edits the file.
--
--   load(base) -> st = { src = "uci" | "file", path, secs = { { type, name, o } } }
--   find(st, name_or_type) -> section | nil      get(st, sec, opt) -> value | nil
--   setup_state(st) -> "new" | "in_progress" | "complete"   (no setup section: an install from
--                      before setup existed, which counts as complete)
--   set(st, sec, typ, opt, val)                  (val a string, a list of strings, or nil to delete)
--   drop(st, typ)                                remove every section of that type
--   add(st, typ, name, o)                        append a section
--   render(secs) -> text                         save(st[, backup_dir]) -> true | nil, why
-- Values written are checked by the callers (setup.clean_draft); render quotes them, and a value
-- with a quote or a newline is refused here as a last guard.
local sys = require "lookout.sys"
local C = require "lookout.config"
local M = {}

M.UCI = "/etc/config/lookout"

function M.load(base)
  local u = sys.readf(M.UCI)
  if u and u:match("%S") then return { src = "uci", path = M.UCI, secs = C.parse_conf(u) } end
  local p = (base or "."):gsub("/+$", "") .. "/lookout.conf"
  return { src = "file", path = p, secs = C.parse_conf(sys.readf(p) or "") }
end

function M.find(st, name)
  for _, s in ipairs(st.secs) do if s.name == name then return s end end
  for _, s in ipairs(st.secs) do if s.type == name and not s.name then return s end end
  return nil
end

function M.get(st, sec, opt)
  local s = M.find(st, sec)
  local v = s and s.o[opt]
  if v == "" then return nil end
  return v
end

function M.setup_state(st)
  local s = M.find(st, "setup")
  if not s then return "complete" end
  local v = s.o.state
  if v == "complete" or v == "in_progress" then return v end
  return "new"
end

function M.set(st, sec, typ, opt, val)
  local s = M.find(st, sec)
  if not s then s = { type = typ, name = sec, o = {} }; st.secs[#st.secs + 1] = s end
  s.o[opt] = val
  return s
end

function M.drop(st, typ)
  local keep = {}
  for _, s in ipairs(st.secs) do if s.type ~= typ then keep[#keep + 1] = s end end
  st.secs = keep
end

function M.add(st, typ, name, o)
  local s = { type = typ, name = name, o = o or {} }
  st.secs[#st.secs + 1] = s
  return s
end

local function sorted(t) local k = {}; for x in pairs(t) do k[#k + 1] = x end; table.sort(k); return k end
local function bad(v) return tostring(v):find("['\n\r]") ~= nil end

-- options in a stable order: the ones listed in ORDER first, then the rest by name
local ORDER = { "name", "kind", "role", "primary", "label", "origin", "state", "config_version", "profile", "data_dir", "mode", "preset" }
function M.render(secs)
  local out = {}
  for _, s in ipairs(secs) do
    if bad(s.type or "") or (s.name and bad(s.name)) then return nil, "bad section name" end
    out[#out + 1] = "config " .. s.type .. (s.name and (" '" .. s.name .. "'") or "")
    local seen, keys = {}, {}
    for _, k in ipairs(ORDER) do if s.o[k] ~= nil then keys[#keys + 1] = k; seen[k] = true end end
    for _, k in ipairs(sorted(s.o)) do if not seen[k] then keys[#keys + 1] = k end end
    for _, k in ipairs(keys) do
      local v = s.o[k]
      if not k:match("^[%w_]+$") then return nil, "bad option name" end
      if type(v) == "table" then
        for _, x in ipairs(v) do if bad(x) then return nil, "bad value for " .. k end; out[#out + 1] = "\tlist " .. k .. " '" .. tostring(x) .. "'" end
      elseif v ~= nil then
        if bad(v) then return nil, "bad value for " .. k end
        out[#out + 1] = "\toption " .. k .. " '" .. tostring(v) .. "'"
      end
    end
    out[#out + 1] = ""
  end
  return table.concat(out, "\n")
end

-- write the file (atomically: sys.writef writes a temporary file and renames it); the old file
-- is copied to <backup_dir>/<name>.<unix time> first when backup_dir is given
function M.save(st, backup_dir)
  local text, why = M.render(st.secs)
  if not text then return nil, why end
  local old = sys.readf(st.path)
  if backup_dir and old then
    sys.mkdir(backup_dir)
    sys.writef(backup_dir .. "/" .. st.path:match("[^/]+$") .. "." .. sys.time(), old)
  end
  if not sys.writef(st.path, text) then return nil, "cannot write " .. st.path end
  return true
end

return M
