-- v2.lua: Lookout-Mxv 2.0.0 backend helpers (cross-router OpenWrt 24.10 opkg & 25.12+ apk).
-- Target: OpenWrt 24.10 / 25.12+ (busybox/ash, optional USB ext4 storage & swapfile).
-- Rule: NEVER pass multi-return expressions (:gsub, :match) directly to tonumber(). Always assign to a local first or wrap in ((...)).
-- Rule: Core local helpers (shq, trim, num_of) MUST be declared before any function that calls them (no Lua forward-references!).
local sys = require "lookout.sys"
local json = sys.json
local readf, writef = sys.readf, sys.writef

local function shq(s)
  return "'" .. tostring(s or ""):gsub("'", "'\\''") .. "'"
end

local function trim(s)
  local r = tostring(s or ""):match("^%s*(.-)%s*$")
  return r or ""
end

local function num_of(s, def)
  local clean = tostring(s or ""):gsub("[^%d%.%-]", "")
  local n = tonumber(clean)
  if n == nil then return def end
  return n
end

local M = {}

local UI_PREFS_PATH = "/etc/lookout/ui-prefs.json"
local GUEST_TIMER_PATH = "/tmp/lookout/guest-timer.json"
local SPEEDTEST_TMP = "/tmp/lookout/speedtest.json"
local BLOCK_CONF_NAME = "lookout-apps-deny.conf"
local OLD_BLOCK_CONF_PATH = "/tmp/dnsmasq.d/lookout-v2-block.conf"
local DEV_BLOCK_NAME = "lookout-v2-devblock.conf"
local LEGACY_BLOCK_DIR = "/tmp/dnsmasq.d"
local PAUSE_FLAG = "/tmp/lookout/internet-paused"

-- Dynamically discover the active ujail-mounted dnsmasq conf-dir(s) on OpenWrt 24.10.
local function discover_dnsmasq_confdirs()
  local dirs, seen, confs = {}, {}, {}
  local function add_dir(d)
    d = trim(d or ""):gsub("/+$", "")
    if d ~= "" and d:sub(1, 1) == "/" and not d:find("[%c%s'\";]") and not seen[d] then
      seen[d] = true
      dirs[#dirs + 1] = d
    end
  end
  local uci_dir = trim(sys.run("uci -q get dhcp.@dnsmasq[0].confdir 2>/dev/null") or "")
  if uci_dir ~= "" then add_dir(uci_dir) end
  local cfg_list = sys.run("ls -1 /var/etc/dnsmasq.conf.* 2>/dev/null || true") or ""
  for cf in cfg_list:gmatch("[^\r\n]+") do
    cf = trim(cf)
    if cf ~= "" and not cf:match("%.bak$") then
      confs[#confs + 1] = cf
      local txt = readf(cf) or ""
      for line in txt:gmatch("[^\r\n]+") do
        local cd = line:match("^%s*conf%-dir%s*=%s*([^,%s]+)")
        if cd then add_dir(cd) end
      end
    end
  end
  if #dirs == 0 then add_dir(LEGACY_BLOCK_DIR) end
  return dirs, confs
end

local function valid_mac(m)
  m = type(m) == "string" and m:lower() or nil
  if m and m:match("^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$") then return m end
  return nil
end

local function valid_ip4(ip)
  if type(ip) ~= "string" then return nil end
  local a, b, c, d = ip:match("^(%d+)%.(%d+)%.(%d+)%.(%d+)$")
  if not d then return nil end
  for _, o in ipairs({ a, b, c, d }) do
    local n = tonumber(o)
    if not n or n > 255 or (#o > 1 and o:sub(1, 1) == "0") then return nil end
  end
  return ip
end

local function valid_dom(d)
  d = type(d) == "string" and trim(d):lower() or ""
  if #d > 253 or #d < 3 or not d:match("^[a-z0-9][a-z0-9%.%-]*%.[a-z0-9%-]+$") then return nil end
  return d
end

local function valid_sec(s)
  s = type(s) == "string" and trim(s) or ""
  if #s > 0 and #s <= 48 and s:match("^[%w_]+$") then return s end
  return nil
end

local function valid_radio(r)
  r = type(r) == "string" and trim(r) or ""
  if #r > 0 and #r <= 24 and r:match("^[%w_%.%-]+$") then return r end
  return nil
end

local function hup_dnsmasq()
  sys.exec("for p in $(pidof dnsmasq 2>/dev/null); do kill -HUP $p 2>/dev/null; done")
end

local function data_dir(cfg)
  return (cfg and cfg.data_dir) or "/srv/lookout/data"
end

local function run_dir(cfg)
  return (cfg and cfg.run_dir) or "/tmp/lookout"
end

local function uci_unquote(v)
  v = trim(v or "")
  if #v >= 2 and v:sub(1, 1) == "'" and v:sub(-1) == "'" then
    local inner = v:sub(2, -2):gsub("'\\''", "'")
    return inner
  end
  return v
end

-- App / category domain lists used for quick-action and category blocking
M.APP_DOMAINS = {
  YouTube   = { "youtube.com", "googlevideo.com", "ytimg.com", "youtu.be", "youtubei.googleapis.com", "ggpht.com", "youtube.googleapis.com", "youtube-nocookie.com" },
  Facebook  = { "facebook.com", "fbcdn.net", "fbsbx.com", "fb.com", "fb.watch" },
  Instagram = { "instagram.com", "cdninstagram.com", "ig.me" },
  TikTok    = { "tiktok.com", "tiktokcdn.com", "tiktokv.com", "byteoversea.com", "musical.ly" },
  WhatsApp  = { "whatsapp.com", "whatsapp.net", "wa.me", "g.whatsapp.net", "mmg.whatsapp.net", "dit.whatsapp.net", "e1.whatsapp.net", "static.whatsapp.net", "v.whatsapp.net" },
  Netflix   = { "netflix.com", "nflxvideo.net", "nflximg.net", "nflxso.net", "nflxext.com" },
  Snapchat  = { "snapchat.com", "sc-cdn.net", "snap-dev.net" },
  Telegram  = { "telegram.org", "t.me", "telegram.me" },
  Discord   = { "discord.com", "discordapp.com", "discord.gg", "discordapp.net" },
  Reddit    = { "reddit.com", "redd.it", "i.redd.it", "v.redd.it", "preview.redd.it", "redditmedia.com", "redditstatic.com", "gateway.reddit.com", "gql-realtime.reddit.com", "oauth.reddit.com" },
  X         = { "x.com", "twitter.com", "twimg.com", "t.co" },
  Spotify   = { "spotify.com", "scdn.co", "spotifycdn.com" },
  ["Prime Video"] = { "primevideo.com", "amazonvideo.com", "aiv-cdn.net", "aiv-delivery.net" },
  JioHotstar = { "hotstar.com", "jiocinema.com", "hstar.in" },
  Disney    = { "disneyplus.com", "bamgrid.com", "dssott.com" },
  ["Disney+"] = { "disneyplus.com", "bamgrid.com", "dssott.com" },
  SonyLIV   = { "sonyliv.com" },
  ZEE5      = { "zee5.com" },
  Twitch    = { "twitch.tv", "ttvnw.net", "jtvnw.net" },
  ChatGPT   = { "openai.com", "chatgpt.com", "oaiusercontent.com" },
  Claude    = { "anthropic.com", "claude.ai" },
  Gemini    = { "gemini.google.com", "bard.google.com" },
  Perplexity = { "perplexity.ai" },
  Steam     = { "steampowered.com", "steamstatic.com", "steamcommunity.com", "steamserver.net" },
  ["Epic Games"] = { "epicgames.com", "unrealengine.com", "fortnite.com" },
  Roblox    = { "roblox.com", "rbxcdn.com" },
  ["Riot Games"] = { "riotgames.com", "leagueoflegends.com", "playvalorant.com" },
  Signal    = { "signal.org", "whispersystems.org" },
  Messenger = { "messenger.com", "m.me" },
  Pinterest = { "pinterest.com", "pinimg.com" },
  LinkedIn  = { "linkedin.com", "licdn.com" },
  Zomato    = { "zomato.com", "zmtcdn.com" },
  Swiggy    = { "swiggy.com", "swiggy.in" },
  Flipkart  = { "flipkart.com", "flixcart.com" },
  Amazon    = { "amazon.in", "amazon.com", "media-amazon.com" },
  Google    = { "google.com", "googleapis.com", "gstatic.com" },
  Apple     = { "apple.com", "icloud.com", "mzstatic.com" },
  GitHub    = { "github.com", "githubusercontent.com" },
}

M.CATEGORIES = {
  ai        = { "openai.com", "chatgpt.com", "oaiusercontent.com", "anthropic.com", "claude.ai", "gemini.google.com", "perplexity.ai", "copilot.microsoft.com" },
  gaming    = { "steampowered.com", "steamstatic.com", "steamcommunity.com", "epicgames.com", "fortnite.com", "roblox.com", "rbxcdn.com", "riotgames.com", "playstation.net", "xboxlive.com", "battle.net", "ea.com" },
  social    = { "facebook.com", "fbcdn.net", "instagram.com", "cdninstagram.com", "tiktok.com", "tiktokcdn.com", "tiktokv.com", "x.com", "twitter.com", "twimg.com", "snapchat.com", "reddit.com", "pinterest.com", "threads.net" },
  messenger = { "whatsapp.com", "whatsapp.net", "wa.me", "telegram.org", "t.me", "messenger.com", "signal.org", "discord.com", "discordapp.com", "discord.gg" },
  streaming = { "youtube.com", "googlevideo.com", "ytimg.com", "ggpht.com", "youtube.googleapis.com", "youtube-nocookie.com", "netflix.com", "nflxvideo.net", "nflximg.net", "primevideo.com", "amazonvideo.com", "hotstar.com", "jiocinema.com", "disneyplus.com", "sonyliv.com", "zee5.com", "twitch.tv", "crunchyroll.com" },
}

-- ---------------- 1. UI Preferences (/etc/lookout/ui-prefs.json, v7 per-page Bento + Multi-Color) ----------------
local WIDGET_ALLOWED = {
  router_live = true, hero = true, speedtest = true, metrics = true, traffic = true,
  diag_card = true, router_health = true, adblock_sum = true, radios = true,
  map = true, top_dev = true, top_app = true, wifi = true, retries = true, quick = true,
  aps_card = true, uplink = true, storage_sum = true, vpn_sum = true, fw_sum = true,
  blocked_ev = true, lan_if = true, ins_up = true, ins_daily = true, ins_out = true,
  ins_online = true, live_mini = true, usage_top = true, wifi_24 = true, wifi_5 = true,
  wifi_cov = true, dev_kpi = true, tools_quick = true, diag_quick = true,
}
local VALID_SPANS = { [3] = true, [4] = true, [6] = true, [8] = true, [12] = true }
local VALID_HEIGHTS = { short = true, med = true, tall = true, compact = true, standard = true }
local VALID_LAYOUT_VIEWS = {
  overview = true, insights = true, live = true, map = true, usage = true,
  devices = true, device = true, wifi = true, lan = true,
  processes = true, diagnostics = true, appblock = true, settings = true,
}
local VALID_PRESETS = { aurora = true, sunset = true, forest = true, midnight = true, berry = true, ocean = true, blue = true, emerald = true, violet = true, coral = true, teal = true }

local function clean_hex(c)
  if type(c) ~= "string" then return nil end
  local h = trim(c):lower()
  if h:match("^#%x%x%x%x%x%x$") then return h end
  return nil
end

local function clean_widget_list(list)
  local out, seen = {}, {}
  for _, w in ipairs(type(list) == "table" and list or {}) do
    if type(w) == "table" and type(w.id) == "string" and w.id ~= "" and not seen[w.id] then
      local id = w.id:gsub("[^%w_]", ""):sub(1, 32)
      if id ~= "" and (WIDGET_ALLOWED[id] or #id > 0) then
        seen[id] = true
        local sp = tonumber(w.colSpan) or 6
        if not VALID_SPANS[sp] then sp = 6 end
        local ht = VALID_HEIGHTS[w.height] and w.height or "med"
        local row = { id = id, on = w.on ~= false, colSpan = sp, height = ht }
        if type(w.label) == "string" and w.label ~= "" and w.label ~= id and not w.label:match("All %d+d") then
          local lbl = w.label:gsub("[%c<>]", ""):sub(1, 48)
          if lbl ~= "" and lbl ~= id and not lbl:match("All %d+d") then row.label = lbl end
        end
        out[#out + 1] = row
      end
    end
  end
  return out
end

local function valid_layout_key(k)
  if type(k) ~= "string" or k == "" then return false end
  if VALID_LAYOUT_VIEWS[k] then return true end
  if k == "processes:processor" or k == "processes:memory" then return true end
  if k:match("^device:%x%x:%x%x:%x%x:%x%x:%x%x:%x%x:[a-z_]+$") then return true end
  return false
end

function M.default_ui_prefs()
  return {
    version = 14,
    updatedAt = 0,
    autoRefresh = true,
    refreshInterval = 5,
    accent = "blue",
    themePreset = "ocean",
    primaryColor = nil,
    secondaryColor = nil,
    layouts = {},
    widgets = {
      { id = "router_live",   label = "Router Live Hero",       on = true,  colSpan = 4,  height = "short" },
      { id = "traffic",       label = "Live Traffic",           on = true,  colSpan = 8,  height = "med" },
      { id = "diag_card",     label = "Link & Latency Health",  on = true,  colSpan = 4,  height = "med" },
      { id = "speedtest",     label = "Speedtest",              on = true,  colSpan = 4,  height = "med" },
      { id = "router_health", label = "Router Health",          on = true,  colSpan = 4,  height = "med" },
      { id = "adblock_sum",   label = "Ad Blocker",             on = true,  colSpan = 4,  height = "med" },
      { id = "radios",        label = "Radios",                 on = true,  colSpan = 4,  height = "med" },
      { id = "top_dev",       label = "Top Devices",            on = true,  colSpan = 4,  height = "med" },
      { id = "top_app",       label = "Top Apps",               on = true,  colSpan = 4,  height = "med" },
      { id = "wifi",          label = "Wi-Fi Health & Signal",  on = true,  colSpan = 12, height = "med" },
      { id = "map",           label = "Top Countries",          on = true,  colSpan = 4,  height = "short" },
      { id = "metrics",       label = "System Metrics",         on = false, colSpan = 4,  height = "short" },
      { id = "quick",         label = "Quick Actions",          on = true,  colSpan = 4,  height = "short" },
    }
  }
end

function M.ui_prefs_get()
  local doc = sys.loadjson(UI_PREFS_PATH, nil)
  if type(doc) == "table" and (tonumber(doc.version) or 0) >= 14 then
    local clean_l = {}
    if type(doc.layouts) == "table" then
      for k, v in pairs(doc.layouts) do
        if valid_layout_key(k) and type(v) == "table" then
          local cl = clean_widget_list(v)
          if #cl > 0 then clean_l[k] = cl end
        end
      end
    end
    doc.layouts = clean_l
    doc.updatedAt = tonumber(doc.updatedAt) or 0
    return doc
  end
  local def = M.default_ui_prefs()
  if type(doc) == "table" then
    if type(doc.autoRefresh) == "boolean" then def.autoRefresh = doc.autoRefresh end
    if tonumber(doc.refreshInterval) then def.refreshInterval = tonumber(doc.refreshInterval) end
    if VALID_PRESETS[doc.accent] then def.accent = doc.accent end
    if VALID_PRESETS[doc.themePreset] then def.themePreset = doc.themePreset end
    def.primaryColor = clean_hex(doc.primaryColor)
    def.secondaryColor = clean_hex(doc.secondaryColor)
    def.updatedAt = tonumber(doc.updatedAt) or 0
  end
  return def
end

function M.ui_prefs_save(prefs)
  if type(prefs) ~= "table" then return nil, "invalid_prefs" end
  local ri = tonumber(prefs.refreshInterval) or 5
  if ri < 1 then ri = 1 elseif ri > 60 then ri = 60 end
  local preset = VALID_PRESETS[prefs.themePreset] and prefs.themePreset or "ocean"
  local accent = VALID_PRESETS[prefs.accent] and prefs.accent or "blue"
  local ts = tonumber(prefs.updatedAt) or (os.time() * 1000)
  local clean = {
    version = 14,
    updatedAt = math.floor(ts),
    autoRefresh = prefs.autoRefresh ~= false,
    refreshInterval = math.floor(ri),
    accent = accent,
    themePreset = preset,
    primaryColor = clean_hex(prefs.primaryColor),
    secondaryColor = clean_hex(prefs.secondaryColor),
    widgets = clean_widget_list(prefs.widgets),
    layouts = {},
  }
  if type(prefs.layouts) == "table" then
    for k, v in pairs(prefs.layouts) do
      if valid_layout_key(k) and type(v) == "table" then
        clean.layouts[k] = clean_widget_list(v)
      end
    end
  end
  if #clean.widgets == 0 then clean.widgets = M.default_ui_prefs().widgets end
  local body = json.stringify(clean)
  if type(body) ~= "string" or body == "" then return nil, "encode_failed" end
  -- Lua json.stringify encodes an empty table {} as []; keep layouts strictly a JSON object {}
  body = body:gsub('"layouts"%s*:%s*%[%s*%]', '"layouts":{}')
  if #body > 60000 then return nil, "prefs_too_large" end
  sys.exec("mkdir -p /etc/lookout")
  if not writef(UI_PREFS_PATH, body) then
    return nil, "storage_write"
  end
  pcall(function()
    local fs = require "nixio.fs"
    if fs and fs.chmod then fs.chmod(UI_PREFS_PATH, "644") end
  end)
  return { ok = true, bytes = #body, prefs = clean }
end

-- ---------------- 2. Speedtest Cache (/tmp/lookout/speedtest.json) ----------------
function M.speedtest_get(cfg)
  local doc = sys.loadjson(SPEEDTEST_TMP, nil)
  if type(doc) ~= "table" then
    doc = sys.loadjson(data_dir(cfg) .. "/speedtest.json", nil)
  end
  if type(doc) ~= "table" then
    doc = { status = "empty", down_mbps = nil, up_mbps = nil, ping_idle_ms = nil, ping_loaded_ms = nil, ts = nil, source = "none" }
  end
  doc.running = sys.exists("/tmp/lookout/speedtest.lock") and true or false
  return doc
end

function M.speedtest_run(cfg, base)
  local d = data_dir(cfg)
  local b = base or (cfg and cfg.base) or "/usr/lib/lookout"
  local sh = b .. "/speedtest.sh"
  if not sys.exists(sh) then return nil, "speedtest_script_missing" end
  if sys.exists("/tmp/lookout/speedtest.lock") then
    return { ok = true, started = false, running = true }
  end
  sys.exec("mkdir -p /tmp/lookout")
  sys.exec("LOOKOUT_DATA=" .. shq(d) .. " LOOKOUT_MANUAL=1 sh " .. shq(sh) .. " </dev/null >/dev/null 2>&1 &")
  return { ok = true, started = true, running = true }
end

-- ---------------- 3. Storage & Swap Info (Wrapped df -k safe + fallback path probing) ----------------
local function parse_df(cmd)
  local out = sys.run(cmd or "df -k 2>/dev/null") or ""
  local list = {}
  local pending_fs = nil
  local first = true
  for raw in out:gmatch("[^\r\n]+") do
    local line = trim(raw)
    if first and line:match("^Filesystem") then
      first = false
    elseif line ~= "" then
      first = false
      local fs, tot, used, avail, pct, mnt = line:match("^(%S+)%s+(%d+)%s+(%d+)%s+(%d+)%s+(%d+%%)%s+(%S+)$")
      if fs and mnt then
        pending_fs = nil
        list[#list + 1] = {
          fs = fs,
          total_kb = tonumber(tot) or 0,
          used_kb = tonumber(used) or 0,
          avail_kb = tonumber(avail) or 0,
          pct = num_of(pct, 0),
          mount = trim(mnt)
        }
      else
        -- Handle wrapped busybox df -k lines (long device name on line 1, metrics on line 2)
        local t2, u2, a2, p2, m2 = line:match("^(%d+)%s+(%d+)%s+(%d+)%s+(%d+%%)%s+(%S+)$")
        if t2 and m2 and pending_fs then
          list[#list + 1] = {
            fs = pending_fs,
            total_kb = tonumber(t2) or 0,
            used_kb = tonumber(u2) or 0,
            avail_kb = tonumber(a2) or 0,
            pct = num_of(p2, 0),
            mount = trim(m2)
          }
          pending_fs = nil
        elseif line:match("^%S+$") then
          pending_fs = line
        else
          pending_fs = nil
        end
      end
    end
  end
  return list
end

local function probe_path_df(path)
  if not sys.exists(path) then return nil end
  local rows = parse_df("df -k " .. shq(path) .. " 2>/dev/null")
  return rows[1]
end

local function parse_swaps()
  local raw = readf("/proc/swaps") or ""
  local swaps = {}
  local first = true
  for line in raw:gmatch("[^\r\n]+") do
    if first then
      first = false
    else
      local fn, tp, sz, us, pr = line:match("^(%S+)%s+(%S+)%s+(%d+)%s+(%d+)%s+(-?%d+)$")
      if fn then
        swaps[#swaps + 1] = {
          path = fn, type = tp,
          total_kb = tonumber(sz) or 0,
          used_kb = tonumber(us) or 0,
          priority = tonumber(pr) or 0
        }
      end
    end
  end
  return swaps
end

local function find_mount(dfs, target)
  for _, d in ipairs(dfs) do
    local m = trim(d.mount or "")
    if m == target then return d end
  end
  return nil
end

function M.storage_info()
  local dfs = parse_df()
  local swaps = parse_swaps()
  local swapfile_exists = sys.exists("/srv/lookout/swapfile")
  local swapfile_active = false
  local swap_total, swap_used = 0, 0
  for _, s in ipairs(swaps) do
    swap_total = swap_total + s.total_kb
    swap_used = swap_used + s.used_kb
    if s.path:find("swapfile", 1, true) then swapfile_active = true end
  end
  local partitions = {
    rom = find_mount(dfs, "/rom") or probe_path_df("/rom") or find_mount(dfs, "/"),
    tmp = find_mount(dfs, "/tmp") or probe_path_df("/tmp"),
    overlay = find_mount(dfs, "/overlay") or find_mount(dfs, "/rom/overlay") or probe_path_df("/overlay") or probe_path_df("/rom/overlay"),
    lookout = find_mount(dfs, "/srv/lookout") or probe_path_df("/srv/lookout") or find_mount(dfs, "/mnt/sda1"),
  }
  return {
    partitions = partitions,
    mounts = dfs,
    swaps = swaps,
    swap_total_kb = swap_total,
    swap_used_kb = swap_used,
    swapfile_path = "/srv/lookout/swapfile",
    swapfile_exists = swapfile_exists,
    swapfile_active = swapfile_active,
  }
end

function M.storage_cleanup()
  -- Safe cleanup: truncate /tmp/lookout/dns.log in place (preserves inode & dnsmasq fd) and remove stale temp artifacts (NEVER touch /srv/lookout/swapfile)
  if sys.exists("/tmp/lookout/dns.log") then
    local f = io.open("/tmp/lookout/dns.log", "w")
    if f then f:close() end
  else
    sys.exec(": > /tmp/lookout/dns.log 2>/dev/null || true")
  end
  sys.exec("if id dnsmasq >/dev/null 2>&1; then chown dnsmasq:root /tmp/lookout/dns.log 2>/dev/null || true; chmod 0664 /tmp/lookout/dns.log 2>/dev/null || true; fi")
  sys.exec("rm -f /tmp/lookout/*.tmp /tmp/lookout/cap-*.pcap 2>/dev/null || true")
  return { ok = true, storage = M.storage_info() }
end

-- ---------------- 4. System Metrics Widget (/proc/meminfo, df -k, conntrack, thermal) ----------------
local function read_primary_temp()
  local raw = sys.run("cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || cat /sys/class/hwmon/hwmon0/temp1_input 2>/dev/null || true") or ""
  local v = tonumber((raw:match("(-?%d+)")))
  if not v then return nil end
  if v > 1000 then v = v / 1000 end
  return math.floor(v * 10 + 0.5) / 10
end

function M.system_metrics(cfg)
  local memraw = readf("/proc/meminfo") or ""
  local function mval(k)
    local s = memraw:match(k .. ":%s*(%d+)")
    return s and tonumber(s) or 0
  end
  local mem_total = mval("MemTotal")
  local mem_free = mval("MemFree")
  local mem_avail = mval("MemAvailable")
  local mem_buf = mval("Buffers")
  local mem_cached = mval("Cached")
  if mem_avail == 0 then mem_avail = mem_free + mem_buf + mem_cached end
  local mem_used = math.max(0, mem_total - mem_avail)
  local mem_pct = mem_total > 0 and math.floor((mem_used / mem_total) * 100 + 0.5) or 0

  -- Active conntrack count
  local ct_raw = readf("/proc/sys/net/netfilter/nf_conntrack_count") or ""
  local conns = tonumber((ct_raw:match("(%d+)")))
  if not conns then
    local wc = sys.run("wc -l < /proc/net/nf_conntrack 2>/dev/null || echo 0") or "0"
    conns = tonumber((wc:match("(%d+)"))) or 0
  end
  local ct_max_raw = readf("/proc/sys/net/netfilter/nf_conntrack_max") or ""
  local conns_max = tonumber((ct_max_raw:match("(%d+)"))) or 0

  -- Load & CPU approximation
  local load_raw = readf("/proc/loadavg") or ""
  local load1_s = load_raw:match("^([%d%.]+)")
  local load1 = load1_s and tonumber(load1_s) or 0

  -- Use collector's state.json cpu_pct if fresh
  local cpu_pct = nil
  local st = sys.loadjson(run_dir(cfg) .. "/state.json", nil)
  if type(st) == "table" and type(st.router) == "table" then
    cpu_pct = tonumber(st.router.cpu_pct)
  end
  if not cpu_pct then
    cpu_pct = math.min(100, math.floor(load1 * 50 + 0.5))
  end

  local dfs = parse_df()
  local disk = find_mount(dfs, "/srv/lookout") or probe_path_df("/srv/lookout") or find_mount(dfs, "/overlay") or find_mount(dfs, "/")
  local swaps = parse_swaps()
  local swap_total, swap_used = 0, 0
  for _, s in ipairs(swaps) do swap_total = swap_total + s.total_kb; swap_used = swap_used + s.used_kb end

  local up_raw = readf("/proc/uptime") or "0"
  local up_s = tonumber((up_raw:match("^([%d%.]+)"))) or 0
  local model = trim(readf("/tmp/sysinfo/model") or "")
  local rel_raw = readf("/etc/openwrt_release") or ""
  local rel_desc = rel_raw:match("DISTRIB_DESCRIPTION='([^']+)'") or rel_raw:match("DISTRIB_RELEASE='([^']+)'") or "OpenWrt"
  local kernel = trim(sys.run("uname -r 2>/dev/null") or "")
  local hostname = trim(sys.run("uci -q get system.@system[0].hostname 2>/dev/null") or "")
  if hostname == "" then hostname = trim(readf("/proc/sys/kernel/hostname") or "") end

  -- True WAN/Uplink status: check wan, wwan, wan6, AND default route (fixes false WAN DOWN in repeater mode!)
  local wan_up, wan_ip, wan_if, wan_gw = false, nil, nil, nil
  for _, iface in ipairs({ "wan", "wwan", "wan6" }) do
    local st2 = sys.ubus and sys.ubus("network.interface." .. iface, "status") or nil
    if type(st2) == "table" and st2.up == true then
      wan_up = true
      wan_if = st2.l3_device or st2.device or iface
      if type(st2["ipv4-address"]) == "table" and st2["ipv4-address"][1] then
        wan_ip = st2["ipv4-address"][1].address
      end
      if type(st2.route) == "table" then
        for _, rt in ipairs(st2.route) do
          if rt.target == "0.0.0.0" and rt.nexthop and rt.nexthop ~= "0.0.0.0" then wan_gw = rt.nexthop; break end
        end
      end
      if wan_ip then break end
    end
  end
  if not wan_up then
    local dr = trim(sys.run("ip route show default 2>/dev/null | head -n 1") or "")
    if dr ~= "" then
      wan_up = true
      wan_gw = dr:match("via%s+([%d%.]+)")
      wan_if = dr:match("dev%s+(%S+)")
      if wan_if then
        local ipr = sys.run("ip -4 addr show dev " .. shq(wan_if) .. " 2>/dev/null") or ""
        wan_ip = ipr:match("inet%s+([%d%.]+)")
      end
    end
  end

  return {
    cpu_pct = math.floor(cpu_pct + 0.5),
    load1 = load1,
    temp_c = read_primary_temp(),
    mem_total_kb = mem_total,
    mem_used_kb = mem_used,
    mem_active_kb = math.max(0, mem_total - mem_free - mem_buf - mem_cached),
    mem_avail_kb = mem_avail,
    mem_cached_kb = mem_cached + mem_buf,
    mem_pct = mem_pct,
    conns = conns,
    conns_max = conns_max,
    storage = disk,
    swap_total_kb = swap_total,
    swap_used_kb = swap_used,
    uptime_s = math.floor(up_s),
    model = model ~= "" and model or "Router",
    release = rel_desc,
    kernel = kernel,
    hostname = hostname,
    wan_up = wan_up,
    wan_ip = wan_ip,
    wan_if = wan_if,
    wan_gw = wan_gw,
  }
end

-- ---------------- 5. Map Preview (Sanitized ISO-2 + Pseudo-Code Labels) ----------------
local PSEUDO_CC = {
  ["?N"] = { code = "NR", label = "Nearby (unconfirmed)" },
  ["?A"] = { code = "AB", label = "Abroad (unknown)" },
  ["?M"] = { code = "CD", label = "CDN (pending)" },
  ["?U"] = { code = "OT", label = "Unplaced / Other" },
  ["--"] = { code = "OT", label = "Other / Unknown" },
}
function M.map_preview(cfg)
  local ins = sys.loadjson(run_dir(cfg) .. "/ins.json", nil)
  if type(ins) ~= "table" then ins = sys.loadjson(data_dir(cfg) .. "/ins.json", nil) end
  local counts = {}
  local labels = {}
  local total = 0
  if type(ins) == "table" and type(ins.days) == "table" then
    local today = sys.date("%Y-%m-%d")
    local d = ins.days[today]
    if type(d) ~= "table" then
      local latest_k = nil
      for k in pairs(ins.days) do
        if type(k) == "string" and (not latest_k or k > latest_k) then latest_k = k end
      end
      if latest_k then d = ins.days[latest_k] end
    end
    if type(d) == "table" and type(d.geo) == "table" and type(d.geo.c) == "table" then
      for cc, b in pairs(d.geo.c) do
        local v = tonumber(b) or 0
        if v > 0 and type(cc) == "string" then
          local u = cc:upper()
          local key, lbl
          if PSEUDO_CC[u] then
            key = PSEUDO_CC[u].code
            lbl = PSEUDO_CC[u].label
          elseif u:match("^[A-Z][A-Z]$") then
            key = u
            lbl = u
          else
            key = "OT"
            lbl = "Other / Unknown"
          end
          counts[key] = (counts[key] or 0) + v
          labels[key] = lbl
          total = total + v
        end
      end
    end
  end
  local list = {}
  for cc, v in pairs(counts) do
    list[#list + 1] = {
      cc = cc,
      label = labels[cc] or cc,
      is_pseudo = (cc == "NR" or cc == "AB" or cc == "CD" or cc == "OT"),
      bytes = v,
      pct = total > 0 and math.floor((v / total) * 1000 + 0.5) / 10 or 0
    }
  end
  table.sort(list, function(a, b) return a.bytes > b.bytes end)
  while #list > 6 do table.remove(list) end
  return { total_bytes = total, countries = list }
end

-- ---------------- 6. Wi-Fi & Repeater / Uplink Management ----------------
local function uci_parse(pkg)
  local out = sys.run("uci -q show " .. shq(pkg) .. " 2>/dev/null") or ""
  local secs, order = {}, {}
  for line in out:gmatch("[^\r\n]+") do
    local sec, opt, val = line:match("^" .. pkg .. "%.([^%.=]+)%.([^=]+)=(.*)$")
    if sec and opt then
      if not secs[sec] then secs[sec] = { _id = sec }; order[#order + 1] = sec end
      secs[sec][opt] = uci_unquote(val)
    else
      local s2, tp = line:match("^" .. pkg .. "%.([^%.=]+)=(.+)$")
      if s2 and tp then
        if not secs[s2] then secs[s2] = { _id = s2 }; order[#order + 1] = s2 end
        secs[s2]._type = trim(tp)
      end
    end
  end
  return secs, order
end

function M.wifi_iface_list()
  local secs, order = uci_parse("wireless")
  local radios, ap_ifaces, uplink = {}, {}, nil
  for _, id in ipairs(order) do
    local s = secs[id]
    if s._type == "wifi-device" then
      local ch_num = tonumber((tostring(s.channel or "0"):match("(%d+)"))) or 0
      local b = s.band or (ch_num > 14 and "5g" or "2g")
      radios[id] = {
        id = id,
        band = (b == "5g" or b == "5") and "5G" or (b == "6g" or b == "6") and "6G" or "2.4G",
        channel = s.channel or "auto",
        htmode = s.htmode or "",
        disabled = s.disabled == "1",
      }
    end
  end

  -- Live wireless telemetry via iwinfo + iw dev link + ubus wwan status (fixes Ch auto & awaiting signal!)
  local client_counts, live_by_ssid, live_by_if, live_by_radio = {}, {}, {}, {}
  local iw_raw = sys.run("iwinfo 2>/dev/null") or ""
  local ifaces_found = {}
  for line in iw_raw:gmatch("[^\r\n]+") do
    local ifn, ssid = line:match("^(%S+)%s+ESSID:%s+\"([^\"]*)\"")
    if ifn then ifaces_found[#ifaces_found + 1] = { ifname = ifn, essid = ssid } end
  end
  for _, entry in ipairs(ifaces_found) do
    local ifn = entry.ifname
    local info = sys.run("iwinfo " .. shq(ifn) .. " info 2>/dev/null") or ""
    local essid = info:match('ESSID:%s*"([^"]*)"') or entry.essid or ""
    local mode = (info:match("Mode:%s*(%S+)") or ""):lower()
    local ch_s = info:match("Channel:%s*(%d+)")
    local sig_s = info:match("Signal:%s*(-?%d+)%s*dBm")
    local noise_s = info:match("Noise:%s*(-?%d+)%s*dBm")
    local br_s = info:match("Bit Rate:%s*([%d%.]+%s*%S+)")
    local txp_s = info:match("Tx%-Power:%s*(%d+)%s*dBm")
    local enc_s = info:match("Encryption:%s*([^\r\n]+)")
    local hw_s = info:match("HW Mode%(s%):%s*([^\r\n]+)")
    local cty_s = info:match("Country:%s*([A-Z][A-Z])")
    local ch_n = ch_s and tonumber(ch_s) or nil
    local band = ch_n and (ch_n > 14 and "5G" or "2.4G") or nil
    local connected = false
    if mode == "client" or ifn:find("sta", 1, true) then
      local lnk = sys.run("iw dev " .. shq(ifn) .. " link 2>/dev/null") or ""
      if lnk:find("Connected to", 1, true) then
        connected = true
        local ls = lnk:match("signal:%s*(-?%d+)%s*dBm")
        if ls then sig_s = ls end
        local lbr = lnk:match("tx bitrate:%s*([%d%.]+%s*%S+)")
        if lbr then br_s = lbr end
      elseif sig_s then
        connected = true
      end
    else
      local al = sys.run("iwinfo " .. shq(ifn) .. " assoclist 2>/dev/null") or ""
      local cnt = 0
      for _ in al:gmatch("[0-9A-Fa-f][0-9A-Fa-f]:[0-9A-Fa-f][0-9A-Fa-f]:[0-9A-Fa-f][0-9A-Fa-f]:[0-9A-Fa-f][0-9A-Fa-f]:[0-9A-Fa-f][0-9A-Fa-f]:[0-9A-Fa-f][0-9A-Fa-f]%s") do cnt = cnt + 1 end
      if essid ~= "" then client_counts[essid] = (client_counts[essid] or 0) + cnt end
    end
    local rec = {
      ifname = ifn, ssid = essid, mode = mode,
      channel = ch_n, signal = sig_s and tonumber(sig_s) or nil,
      noise = noise_s and tonumber(noise_s) or nil,
      bitrate = br_s and trim(br_s) or nil,
      txpower = txp_s and tonumber(txp_s) or nil,
      encryption = enc_s and trim(enc_s) or nil,
      hwmode = hw_s and trim(hw_s) or nil,
      country = cty_s or nil,
      band = band, connected = connected,
    }
    live_by_if[ifn] = rec
    if essid ~= "" then live_by_ssid[essid] = rec end
    local ridx = ifn:match("^phy(%d+)") or ifn:match("^wl(%d+)")
    if ridx then
      local rname = "radio" .. ridx
      live_by_radio[rname] = live_by_radio[rname] or rec
    end
  end

  -- Enrich radios with live telemetry and supported channels
  for id, r in pairs(radios) do
    local lr = live_by_radio[id]
    if lr then
      r.live_channel = lr.channel
      r.noise = lr.noise
      r.txpower = lr.txpower
      r.country = lr.country
      r.hwmode = lr.hwmode
      if lr.band then r.band = lr.band end
      local fl = sys.run("iwinfo " .. shq(lr.ifname) .. " freqlist 2>/dev/null") or ""
      local chs, seen_ch = {}, {}
      for ch_s in fl:gmatch("%(Channel%s+(%d+)%)") do
        local cn = tonumber(ch_s)
        if cn and not seen_ch[cn] then
          seen_ch[cn] = true
          chs[#chs + 1] = cn
        end
      end
      if #chs > 0 then
        table.sort(chs)
        r.supported_channels = chs
      end
    end
  end

  -- Gateway IP for wwan/STA uplink
  local wwan_gw, wwan_ip, wwan_up = nil, nil, false
  local wst = sys.ubus and sys.ubus("network.interface.wwan", "status") or nil
  if type(wst) == "table" and wst.up == true then
    wwan_up = true
    if type(wst["ipv4-address"]) == "table" and wst["ipv4-address"][1] then wwan_ip = wst["ipv4-address"][1].address end
    if type(wst.route) == "table" then
      for _, rt in ipairs(wst.route) do if rt.target == "0.0.0.0" and rt.nexthop then wwan_gw = rt.nexthop; break end end
    end
  end

  for _, id in ipairs(order) do
    local s = secs[id]
    if s._type == "wifi-iface" then
      local r = radios[s.device] or {}
      local lv = live_by_ssid[s.ssid or ""] or live_by_radio[s.device] or {}
      local item = {
        id = id,
        device = s.device or "",
        ifname = lv.ifname or nil,
        band = lv.band or r.band or "2.4G",
        channel = r.channel or "auto",
        live_channel = lv.channel or r.live_channel,
        bitrate = lv.bitrate,
        noise = lv.noise or r.noise,
        txpower = lv.txpower or r.txpower,
        mode = s.mode or "ap",
        ssid = s.ssid or "",
        encryption = s.encryption or "none",
        enc_live = lv.encryption,
        bssid = s.bssid or "",
        key = s.key or "",
        network = s.network or "lan",
        hidden = s.hidden == "1",
        disabled = s.disabled == "1",
        clients = client_counts[s.ssid or ""] or 0,
        is_guest = (id:lower():find("guest", 1, true) ~= nil) or ((s.network or ""):lower():find("guest", 1, true) ~= nil),
      }
      if item.mode == "sta" then
        item.signal = lv.signal
        item.connected = lv.connected or wwan_up
        item.gateway = wwan_gw
        item.ip = wwan_ip
        uplink = item
      else
        ap_ifaces[#ap_ifaces + 1] = item
      end
    end
  end

  local guest_timer = sys.loadjson(GUEST_TIMER_PATH, nil)
  if type(guest_timer) == "table" and tonumber(guest_timer.off_at) and guest_timer.off_at > sys.time() then
    guest_timer.remaining_s = math.floor(guest_timer.off_at - sys.time())
  else
    guest_timer = nil
  end

  local rep_mode = trim(sys.run("uci -q get lookout.v2.repeater_mode 2>/dev/null") or "")
  if rep_mode ~= "relayd" and rep_mode ~= "wds" then rep_mode = "nat" end

  local radio_list = {}
  for _, r in pairs(radios) do radio_list[#radio_list + 1] = r end
  table.sort(radio_list, function(a, b) return a.id < b.id end)

  return {
    radios = radio_list,
    ifaces = ap_ifaces,
    uplink = uplink,
    guest_timer = guest_timer,
    repeater_mode = rep_mode,
    internet_paused = sys.exists(PAUSE_FLAG),
  }
end

function M.wifi_iface_save(a)
  local dev = valid_radio(a.device)
  local ssid = tostring(a.ssid or ""):gsub("[%c]", ""):sub(1, 32)
  local mode = (a.mode == "sta" or a.mode == "ap") and a.mode or "ap"
  local enc = tostring(a.encryption or "psk2"):match("^[%w%+%-_]+$") and a.encryption or "psk2"
  local key = tostring(a.key or ""):gsub("[%c]", ""):sub(1, 63)
  local net = tostring(a.network or "lan"):match("^[%w_]+$") and a.network or "lan"
  if ssid == "" then return nil, "ssid_required" end
  if not dev then return nil, "invalid_radio" end
  if enc ~= "none" and #key < 8 then return nil, "key_too_short" end
  local sec = valid_sec(a.id)
  if not sec then
    sec = trim(sys.run("uci add wireless wifi-iface 2>/dev/null") or "")
    if not valid_sec(sec) then return nil, "uci_add_failed" end
  end
  sys.exec("uci set wireless." .. sec .. ".device=" .. shq(dev))
  sys.exec("uci set wireless." .. sec .. ".mode=" .. shq(mode))
  sys.exec("uci set wireless." .. sec .. ".ssid=" .. shq(ssid))
  sys.exec("uci set wireless." .. sec .. ".encryption=" .. shq(enc))
  sys.exec("uci set wireless." .. sec .. ".network=" .. shq(net))
  if enc == "none" then sys.exec("uci -q delete wireless." .. sec .. ".key")
  else sys.exec("uci set wireless." .. sec .. ".key=" .. shq(key)) end
  if a.disabled ~= nil then
    sys.exec("uci set wireless." .. sec .. ".disabled=" .. (a.disabled and "1" or "0"))
  end
  sys.exec("uci commit wireless && (wifi reload >/dev/null 2>&1 &)")
  return { ok = true, id = sec }
end

function M.wifi_iface_toggle(a)
  local sec = valid_sec(a.id)
  if not sec then return nil, "invalid_iface" end
  local tp = trim(sys.run("uci -q get wireless." .. sec .. " 2>/dev/null") or "")
  if tp ~= "wifi-iface" then return nil, "not_wifi_iface" end
  local dis = a.disabled == true and "1" or "0"
  sys.exec("uci set wireless." .. sec .. ".disabled=" .. dis .. " && uci commit wireless && (wifi reload >/dev/null 2>&1 &)")
  return { ok = true, id = sec, disabled = (dis == "1") }
end

function M.wifi_iface_del(a)
  local sec = valid_sec(a.id)
  if not sec then return nil, "invalid_iface" end
  local tp = trim(sys.run("uci -q get wireless." .. sec .. " 2>/dev/null") or "")
  if tp ~= "wifi-iface" then return nil, "not_wifi_iface" end
  sys.exec("uci delete wireless." .. sec .. " && uci commit wireless && (wifi reload >/dev/null 2>&1 &)")
  return { ok = true, deleted = sec }
end

function M.wifi_scan(radio)
  local req = tostring(radio or "all"):lower()
  if req == "" then req = "all" end
  local iw = sys.run("iwinfo 2>/dev/null") or ""
  -- Collect ALL live interfaces per radioN (so 5 GHz can try both phy1-sta0 AND phy1-ap0!)
  local ifs_by_radio, order_r, seen_r = {}, {}, {}
  local function add_if(rname, ifn)
    if not ifs_by_radio[rname] then ifs_by_radio[rname] = {} end
    for _, ex in ipairs(ifs_by_radio[rname]) do if ex == ifn then return end end
    ifs_by_radio[rname][#ifs_by_radio[rname] + 1] = ifn
  end
  for ifn in iw:gmatch("^(%S+)%s+ESSID:") do
    local ridx = ifn:match("^phy(%d+)") or ifn:match("^wl(%d+)")
    if ridx then
      local rname = "radio" .. ridx
      if not seen_r[rname] then seen_r[rname] = true; order_r[#order_r + 1] = rname end
      add_if(rname, ifn)
    end
  end
  local secs, uorder = uci_parse("wireless")
  local radio_band = {}
  for _, id in ipairs(uorder) do
    local s = secs[id]
    if s._type == "wifi-device" then
      local ch_num = tonumber((tostring(s.channel or "")):match("^(%d+)$"))
      local b = (s.band == "5g" or (ch_num and ch_num > 14)) and "5G" or "2.4G"
      radio_band[id] = b
      if not seen_r[id] then seen_r[id] = true; order_r[#order_r + 1] = id end
    elseif s._type == "wifi-iface" and s.device and s.ifname then
      add_if(s.device, s.ifname)
    end
  end
  table.sort(order_r)
  -- Accurate freq(MHz)->channel helper for `iw dev <if> scan` and `iwinfo`
  local function freq_to_ch(mhz)
    local f = tonumber(mhz)
    if not f or f <= 0 then return nil end
    if f < 10 then f = f * 1000 end -- handle GHz like 2.412 or 5.180
    f = math.floor(f + 0.5)
    if f >= 2412 and f <= 2472 then return math.floor((f - 2407) / 5) end
    if f == 2484 then return 14 end
    if f >= 5180 and f <= 5885 then return math.floor((f - 5000) / 5) end
    if f >= 5000 and f <= 5900 then return math.floor((f - 5000) / 5) end
    return nil
  end
  local function parse_iwinfo_scan(out, rn, seen_bssid, nets)
    local added, cur = 0, nil
    local function push_cur()
      if not cur then return end
      local ch = (cur.channel and cur.channel > 0) and cur.channel or nil
      cur.channel = ch
      cur.band = (ch and ch > 14) and "5G" or (ch and "2.4G" or (radio_band[rn] or "2.4G"))
      cur.radio = rn
      local dedup = cur.bssid .. "|" .. tostring(ch or cur.ssid or "u")
      if not seen_bssid[dedup] then
        seen_bssid[dedup] = true; nets[#nets + 1] = cur; added = added + 1
      end
      cur = nil
    end
    for line in out:gmatch("[^\r\n]+") do
      local bssid = line:match("Cell %d+ %- Address:%s*([%x:]+)")
      if bssid then
        push_cur()
        cur = { bssid = bssid:lower(), ssid = "", channel = nil, signal = -99, encryption = "none" }
      elseif cur then
        local essid = line:match('ESSID:%s*"([^"]*)"')
        if essid then cur.ssid = essid end
        local ch = line:match("Channel:%s*(%d+)") or line:match("Mode:.-Channel%s+(%d+)")
        if ch then
          local cn = tonumber(ch)
          if cn and cn > 0 then cur.channel = cn end
        end
        if not cur.channel then
          local ghz = line:match("Frequency:%s*([%d%.]+)%s*GHz")
          local mhz = line:match("Frequency:%s*([%d%.]+)%s*MHz") or line:match("freq:%s*([%d%.]+)")
          local fc = (ghz and freq_to_ch(ghz)) or (mhz and freq_to_ch(mhz))
          if fc and fc > 0 then cur.channel = fc end
        end
        local sig = line:match("Signal:%s*(-?%d+)%s*dBm")
        if sig then cur.signal = tonumber(sig) or -99 end
        local enc = line:match("Encryption:%s*(.+)")
        if enc then cur.encryption = trim(enc) end
      end
    end
    push_cur()
    return added
  end
  local function parse_iw_dev_scan(out, rn, seen_bssid, nets)
    local added, cur = 0, nil
    local function push_cur()
      if not cur then return end
      local ch = (cur.channel and cur.channel > 0) and cur.channel or nil
      cur.channel = ch
      cur.band = (ch and ch > 14) and "5G" or (ch and "2.4G" or (radio_band[rn] or "2.4G"))
      cur.radio = rn
      local dedup = cur.bssid .. "|" .. tostring(ch or cur.ssid or "u")
      if not seen_bssid[dedup] then
        seen_bssid[dedup] = true; nets[#nets + 1] = cur; added = added + 1
      end
      cur = nil
    end
    for line in out:gmatch("[^\r\n]+") do
      local bssid = line:match("^BSS%s+([%x:]+)")
      if bssid then
        push_cur()
        cur = { bssid = bssid:lower(), ssid = "", channel = nil, signal = -99, encryption = "none" }
      elseif cur then
        local freq = line:match("freq:%s*([%d%.]+)")
        if freq then
          local fc = freq_to_ch(freq)
          if fc and fc > 0 then cur.channel = fc end
        end
        local dch = line:match("DS Parameter set: channel%s*(%d+)") or line:match("%*%s*primary channel:%s*(%d+)")
        if dch then
          local cn = tonumber(dch)
          if cn and cn > 0 then cur.channel = cn end
        end
        local sig = line:match("signal:%s*(-?%d+)")
        if sig then cur.signal = tonumber(sig) or -99 end
        local ssid = line:match("^%s*SSID:%s*(.*)$")
        if ssid then cur.ssid = trim(ssid) end
        if line:match("RSN:") then cur.encryption = "WPA2 PSK (CCMP)"
        elseif line:match("WPA:") and cur.encryption == "none" then cur.encryption = "WPA PSK"
        elseif line:match("capability:.*Privacy") and cur.encryption == "none" then cur.encryption = "Encrypted" end
      end
    end
    push_cur()
    return added
  end

  local targets = {}
  if req == "all" then
    for _, rn in ipairs(order_r) do targets[#targets + 1] = rn end
  else
    local vr = valid_radio(req)
    if not vr then return nil, "invalid_radio" end
    targets[#targets + 1] = vr
  end

  local nets, errors, radio_status, seen_bssid = {}, {}, {}, {}
  for _, rn in ipairs(targets) do
    local band_lbl = (radio_band[rn] == "5G") and "5 GHz" or "2.4 GHz"
    local cands = ifs_by_radio[rn] or { rn }
    -- Prefer STA iface first if present (active STA scan works cleanly on mt76), then AP iface
    table.sort(cands, function(a, b)
      local as = a:find("sta", 1, true) and 0 or 1
      local bs = b:find("sta", 1, true) and 0 or 1
      if as ~= bs then return as < bs end
      return a < b
    end)
    local count_this, tried_any = 0, false
    for _, ifn in ipairs(cands) do
      tried_any = true
      local out = sys.run("iwinfo " .. shq(ifn) .. " scan 2>/dev/null") or ""
      if trim(out) ~= "" then
        count_this = count_this + parse_iwinfo_scan(out, rn, seen_bssid, nets)
      end
      if count_this == 0 then
        local iwout = sys.run("iw dev " .. shq(ifn) .. " scan 2>/dev/null") or ""
        if trim(iwout) ~= "" then
          count_this = count_this + parse_iw_dev_scan(iwout, rn, seen_bssid, nets)
        end
      end
      if count_this > 0 then break end
    end
    if count_this == 0 then
      local out_r = sys.run("iwinfo " .. shq(rn) .. " scan 2>/dev/null") or ""
      if trim(out_r) ~= "" then
        count_this = count_this + parse_iwinfo_scan(out_r, rn, seen_bssid, nets)
      end
    end
    if count_this > 0 then
      radio_status[rn] = band_lbl .. " (" .. rn .. "): " .. count_this .. " network" .. (count_this == 1 and "" or "s")
    else
      local msg = band_lbl .. " (" .. rn .. "): 0 networks / scan busy" .. (tried_any and "" or " (no interface)")
      radio_status[rn] = msg
      errors[rn] = msg
    end
  end
  table.sort(nets, function(a, b) return (a.signal or -99) > (b.signal or -99) end)
  return { ok = true, radio = req, networks = nets, errors = errors, radio_status = radio_status }
end

function M.wifi_uplink_del(a)
  local sec = valid_sec(a.id) or "lookout_wwan"
  local tp = trim(sys.run("uci -q get wireless." .. sec .. " 2>/dev/null") or "")
  if tp == "wifi-iface" then
    sys.exec("uci delete wireless." .. sec .. " && uci commit wireless")
  end
  if a.clean_wwan ~= false then
    local nt = trim(sys.run("uci -q get network.wwan 2>/dev/null") or "")
    if nt == "interface" then
      sys.exec("uci delete network.wwan && uci commit network")
    end
  end
  sys.exec("(wifi reload >/dev/null 2>&1 &)")
  return { ok = true, deleted = sec }
end

function M.wifi_uplink_set(a)
  local mode = (a.repeater_mode == "relayd" or a.repeater_mode == "wds") and a.repeater_mode or "nat"
  sys.exec("uci -q set lookout.v2=v2 2>/dev/null || uci add lookout v2 >/dev/null 2>&1; uci set lookout.v2.repeater_mode=" .. shq(mode) .. "; uci commit lookout")
  if a.ssid and a.ssid ~= "" then
    local dev = valid_radio(a.device) or "radio1"
    local ssid = tostring(a.ssid):gsub("[%c]", ""):sub(1, 32)
    local sec = valid_sec(a.id) or "lookout_wwan"
    local old_key = trim(sys.run("uci -q get wireless." .. sec .. ".key 2>/dev/null") or "")
    local old_enc = trim(sys.run("uci -q get wireless." .. sec .. ".encryption 2>/dev/null") or "")
    local raw_key = tostring(a.key or ""):gsub("[%c]", ""):sub(1, 63)
    local key, enc
    if a.open_net == true then
      key = ""; enc = "none"
    elseif raw_key ~= "" then
      key = raw_key
      enc = (old_enc ~= "" and old_enc ~= "none") and old_enc or "psk2"
    elseif a.keep_key == true and old_key ~= "" then
      key = old_key
      enc = (old_enc ~= "" and old_enc ~= "none") and old_enc or "psk2"
    else
      key = ""; enc = "none"
    end
    if trim(sys.run("uci -q get network.wwan 2>/dev/null") or "") == "" then
      sys.exec("uci set network.wwan=interface && uci set network.wwan.proto='dhcp' && uci commit network")
    end
    sys.exec("uci set wireless." .. sec .. "=wifi-iface")
    sys.exec("uci set wireless." .. sec .. ".device=" .. shq(dev))
    sys.exec("uci set wireless." .. sec .. ".mode='sta'")
    sys.exec("uci set wireless." .. sec .. ".network='wwan'")
    sys.exec("uci set wireless." .. sec .. ".ssid=" .. shq(ssid))
    sys.exec("uci set wireless." .. sec .. ".encryption=" .. shq(enc))
    if enc == "none" then sys.exec("uci -q delete wireless." .. sec .. ".key")
    else sys.exec("uci set wireless." .. sec .. ".key=" .. shq(key)) end
    local bssid = trim(tostring(a.bssid or "")):lower()
    if bssid ~= "" and bssid:match("^%x%x:%x%x:%x%x:%x%x:%x%x:%x%x$") then
      sys.exec("uci set wireless." .. sec .. ".bssid=" .. shq(bssid))
    elseif a.bssid ~= nil then
      sys.exec("uci -q delete wireless." .. sec .. ".bssid")
    end
    if a.channel ~= nil and tostring(a.channel) ~= "" then
      local ch_s = trim(tostring(a.channel)):lower()
      if ch_s == "auto" then
        sys.exec("uci set wireless." .. dev .. ".channel='auto'")
      else
        local ch_n = tonumber((ch_s:match("^(%d+)$")))
        if ch_n and ch_n >= 1 and ch_n <= 177 then
          sys.exec("uci set wireless." .. dev .. ".channel=" .. shq(tostring(ch_n)))
        end
      end
    end
    sys.exec("uci set wireless." .. sec .. ".disabled=0")
    if mode == "wds" then sys.exec("uci set wireless." .. sec .. ".wds=1")
    else sys.exec("uci -q delete wireless." .. sec .. ".wds") end
    sys.exec("uci commit wireless && (wifi reload >/dev/null 2>&1 &)")
  end
  return { ok = true, repeater_mode = mode }
end

-- ---------------- 7. LAN, Interfaces, DNS & IPv6 Management ----------------
function M.lan_get()
  local ip = trim(sys.run("uci -q get network.lan.ipaddr 2>/dev/null") or "")
  local mask = trim(sys.run("uci -q get network.lan.netmask 2>/dev/null") or "")
  local ignore = trim(sys.run("uci -q get dhcp.lan.ignore 2>/dev/null") or "0")
  local start = trim(sys.run("uci -q get dhcp.lan.start 2>/dev/null") or "100")
  local limit = trim(sys.run("uci -q get dhcp.lan.limit 2>/dev/null") or "150")
  local lease = trim(sys.run("uci -q get dhcp.lan.leasetime 2>/dev/null") or "12h")
  local dhcpv6 = trim(sys.run("uci -q get dhcp.lan.dhcpv6 2>/dev/null") or "disabled")
  local ra = trim(sys.run("uci -q get dhcp.lan.ra 2>/dev/null") or "disabled")
  local ip6assign = trim(sys.run("uci -q get network.lan.ip6assign 2>/dev/null") or "60")
  local ula = trim(sys.run("uci -q get network.globals.ula_prefix 2>/dev/null") or "")
  local loc_dom = trim(sys.run("uci -q get dhcp.@dnsmasq[0].domain 2>/dev/null") or "lan")
  local rebind = trim(sys.run("uci -q get dhcp.@dnsmasq[0].rebind_protection 2>/dev/null") or "1") == "1"
  local wan_dns = trim(sys.run("uci -q get network.wan.dns 2>/dev/null") or "")
  local wwan_dns = trim(sys.run("uci -q get network.wwan.dns 2>/dev/null") or "")
  local dnsmasq_srv = trim(sys.run("uci -q get dhcp.@dnsmasq[0].server 2>/dev/null") or "")
  local custom_dns = dnsmasq_srv ~= "" and dnsmasq_srv or (wwan_dns ~= "" and wwan_dns or wan_dns)

  local secs, order = uci_parse("dhcp")
  local leases = {}
  for _, id in ipairs(order) do
    local s = secs[id]
    if s._type == "host" and s.mac and s.ip then
      leases[#leases + 1] = { id = id, name = s.name or "", mac = s.mac:lower(), ip = s.ip }
    end
  end

  local active_leases = {}
  local lraw = readf("/tmp/dhcp.leases") or ""
  for line in lraw:gmatch("[^\r\n]+") do
    local exp, mac, lip, host = line:match("^(%d+)%s+([%x:]+)%s+(%d+%.%d+%.%d+%.%d+)%s+(%S+)")
    if mac and lip then
      active_leases[#active_leases + 1] = {
        expires = tonumber(exp) or 0,
        mac = mac:lower(),
        ip = lip,
        name = (host and host ~= "*") and host or "",
      }
    end
  end

  local interfaces, if_seen = {}, {}
  local function push_iface(name, st)
    if not name or name == "" or name == "loopback" or if_seen[name] then return end
    if_seen[name] = true
    local dev = (st and (st.l3_device or st.device)) or ""
    if dev == "" then
      dev = trim(sys.run("uci -q get network." .. shq(name) .. ".device 2>/dev/null || uci -q get network." .. shq(name) .. ".ifname 2>/dev/null") or "")
    end
    local ip4, ip6, gw, mac, mtu, rx_b, tx_b = nil, nil, nil, "", nil, 0, 0
    if st and type(st["ipv4-address"]) == "table" and st["ipv4-address"][1] then ip4 = st["ipv4-address"][1].address end
    if st and type(st["ipv6-address"]) == "table" and st["ipv6-address"][1] then ip6 = st["ipv6-address"][1].address end
    if st and type(st.route) == "table" then
      for _, rt in ipairs(st.route) do
        if rt.target == "0.0.0.0" and rt.nexthop and rt.nexthop ~= "0.0.0.0" then gw = rt.nexthop; break end
      end
    end
    if (not ip4 or ip4 == "") and dev ~= "" then
      local ipout = sys.run("ip -o -4 addr show dev " .. shq(dev) .. " 2>/dev/null || true") or ""
      ip4 = ipout:match("inet%s+(%d+%.%d+%.%d+%.%d+)/")
    end
    if dev ~= "" then
      mac = trim(readf("/sys/class/net/" .. dev .. "/address") or "")
      mtu = tonumber((readf("/sys/class/net/" .. dev .. "/mtu") or ""):match("(%d+)"))
      rx_b = tonumber((readf("/sys/class/net/" .. dev .. "/statistics/rx_bytes") or "0"):match("(%d+)")) or 0
      tx_b = tonumber((readf("/sys/class/net/" .. dev .. "/statistics/tx_bytes") or "0"):match("(%d+)")) or 0
    end
    interfaces[#interfaces + 1] = {
      name = name, up = st and st.up == true or (ip4 ~= nil and ip4 ~= ""), dev = dev,
      ip = ip4, ip6 = ip6, gateway = gw, mac = mac, mtu = mtu,
      rx_bytes = rx_b, tx_bytes = tx_b, uptime = st and tonumber(st.uptime) or 0,
    }
  end
  local dump = sys.ubus and sys.ubus("network.interface", "dump") or nil
  if type(dump) == "table" and type(dump.interface) == "table" then
    for _, st in ipairs(dump.interface) do push_iface(st.interface, st) end
  end
  for _, name in ipairs({ "lan", "wan", "wwan", "wan6", "guest" }) do
    if not if_seen[name] then
      local st = sys.ubus and sys.ubus("network.interface." .. name, "status") or nil
      if type(st) == "table" then
        push_iface(name, st)
      else
        local proto = trim(sys.run("uci -q get network." .. shq(name) .. ".proto 2>/dev/null") or "")
        if proto ~= "" then push_iface(name, nil) end
      end
    end
  end

  return {
    ipaddr = ip ~= "" and ip or "192.168.0.1",
    netmask = mask ~= "" and mask or "255.255.255.0",
    dhcp_enabled = ignore ~= "1",
    dhcp_start = tonumber((start:match("(%d+)"))) or 100,
    dhcp_limit = tonumber((limit:match("(%d+)"))) or 150,
    leasetime = lease ~= "" and lease or "12h",
    leases = leases,
    active_leases = active_leases,
    interfaces = interfaces,
    dns = {
      servers = custom_dns,
      domain = loc_dom ~= "" and loc_dom or "lan",
      rebind_protection = rebind,
    },
    ipv6 = {
      dhcpv6 = dhcpv6 ~= "" and dhcpv6 or "disabled",
      ra = ra ~= "" and ra or "disabled",
      ip6assign = ip6assign ~= "" and ip6assign or "60",
      ula_prefix = ula,
    },
  }
end

function M.lan_save(a)
  if a.ipaddr and a.ipaddr ~= "" then
    local ip = valid_ip4(a.ipaddr)
    if not ip then return nil, "invalid_ip" end
    sys.exec("uci set network.lan.ipaddr=" .. shq(ip))
  end
  if a.netmask and a.netmask ~= "" then
    local m = valid_ip4(a.netmask)
    if not m then return nil, "invalid_netmask" end
    sys.exec("uci set network.lan.netmask=" .. shq(m))
  end
  if a.dhcp_enabled ~= nil then
    sys.exec("uci set dhcp.lan.ignore=" .. (a.dhcp_enabled and "0" or "1"))
  end
  if a.dhcp_start then
    local st = math.max(1, math.min(254, math.floor(tonumber(a.dhcp_start) or 100)))
    sys.exec("uci set dhcp.lan.start=" .. st)
  end
  if a.dhcp_limit then
    local lm = math.max(1, math.min(254, math.floor(tonumber(a.dhcp_limit) or 150)))
    sys.exec("uci set dhcp.lan.limit=" .. lm)
  end
  if a.leasetime and tostring(a.leasetime):match("^%d+[mhd]$") then
    sys.exec("uci set dhcp.lan.leasetime=" .. shq(a.leasetime))
  end
  if a.local_domain and tostring(a.local_domain):match("^[%w%.%-]+$") then
    sys.exec("uci set dhcp.@dnsmasq[0].domain=" .. shq(trim(a.local_domain)))
  end
  if a.rebind_protection ~= nil then
    sys.exec("uci set dhcp.@dnsmasq[0].rebind_protection=" .. (a.rebind_protection and "1" or "0"))
  end
  if a.dns_servers ~= nil then
    sys.exec("uci -q delete dhcp.@dnsmasq[0].server")
    local raw = trim(tostring(a.dns_servers or ""))
    if raw ~= "" then
      for tok in raw:gmatch("[^,%s]+") do
        if valid_ip4(tok) then
          sys.exec("uci add_list dhcp.@dnsmasq[0].server=" .. shq(tok))
        end
      end
    end
  end
  if a.dhcpv6 and (a.dhcpv6 == "server" or a.dhcpv6 == "relay" or a.dhcpv6 == "disabled") then
    sys.exec("uci set dhcp.lan.dhcpv6=" .. shq(a.dhcpv6))
  end
  if a.ra and (a.ra == "server" or a.ra == "relay" or a.ra == "disabled") then
    sys.exec("uci set dhcp.lan.ra=" .. shq(a.ra))
  end
  if a.ip6assign and tostring(a.ip6assign):match("^%d+$") then
    sys.exec("uci set network.lan.ip6assign=" .. shq(a.ip6assign))
  end
  sys.exec("uci commit network && uci commit dhcp && (/etc/init.d/dnsmasq reload >/dev/null 2>&1 &)")
  return { ok = true, lan = M.lan_get() }
end

function M.lan_lease_del(a)
  local sec = valid_sec(a.id)
  if not sec then return nil, "invalid_lease" end
  local tp = trim(sys.run("uci -q get dhcp." .. sec .. " 2>/dev/null") or "")
  if tp ~= "host" then return nil, "not_host_lease" end
  sys.exec("uci delete dhcp." .. sec .. " && uci commit dhcp && (/etc/init.d/dnsmasq reload >/dev/null 2>&1 &)")
  return { ok = true, deleted = sec }
end

-- ---------------- 8. Firewall (Flow Offloading, Port Forwarding, Zones) ----------------
function M.firewall_get()
  local fo = trim(sys.run("uci -q get firewall.@defaults[0].flow_offloading 2>/dev/null") or "0") == "1"
  local fohw = trim(sys.run("uci -q get firewall.@defaults[0].flow_offloading_hw 2>/dev/null") or "0") == "1"
  local secs, order = uci_parse("firewall")
  local fwds, zones = {}, {}
  for _, id in ipairs(order) do
    local s = secs[id]
    if s._type == "redirect" then
      fwds[#fwds + 1] = {
        id = id,
        name = s.name or "Rule",
        proto = s.proto or "tcp",
        src_dport = s.src_dport or "",
        dest_ip = s.dest_ip or "",
        dest_port = s.dest_port or s.src_dport or "",
        enabled = s.enabled ~= "0",
      }
    elseif s._type == "zone" then
      zones[#zones + 1] = {
        name = s.name or id,
        input = s.input or "",
        output = s.output or "",
        forward = s.forward or "",
        masq = s.masq == "1",
      }
    end
  end
  return {
    flow_offloading = fo,
    flow_offloading_hw = fohw,
    redirects = fwds,
    zones = zones,
  }
end

function M.firewall_offload_set(a)
  local sw = a.flow_offloading == true
  local hw = a.flow_offloading_hw == true
  if hw then sw = true end
  sys.exec("uci set firewall.@defaults[0].flow_offloading=" .. (sw and "1" or "0"))
  sys.exec("uci set firewall.@defaults[0].flow_offloading_hw=" .. (hw and "1" or "0"))
  sys.exec("uci commit firewall && (/etc/init.d/firewall reload >/dev/null 2>&1 &)")
  return { ok = true, flow_offloading = sw, flow_offloading_hw = hw }
end

function M.firewall_fwd_del(a)
  local sec = valid_sec(a.id)
  if not sec then return nil, "invalid_rule" end
  local tp = trim(sys.run("uci -q get firewall." .. sec .. " 2>/dev/null") or "")
  if tp ~= "redirect" then return nil, "not_redirect" end
  sys.exec("uci delete firewall." .. sec .. " && uci commit firewall && (/etc/init.d/firewall reload >/dev/null 2>&1 &)")
  return { ok = true, deleted = sec }
end

-- ---------------- 9. System Hostname / Timezone / Info ----------------
function M.system_info_get()
  local hn = trim(sys.run("uci -q get system.@system[0].hostname 2>/dev/null") or "")
  if hn == "" then hn = trim(readf("/proc/sys/kernel/hostname") or "") end
  local zn = trim(sys.run("uci -q get system.@system[0].zonename 2>/dev/null") or "UTC")
  local tz = trim(sys.run("uci -q get system.@system[0].timezone 2>/dev/null") or "UTC")
  local ver = trim(readf("/usr/lib/lookout/VERSION") or "2.0.0")
  local model = trim(readf("/tmp/sysinfo/model") or "Router")
  local rel_raw = readf("/etc/openwrt_release") or ""
  local rel = rel_raw:match("DISTRIB_DESCRIPTION='([^']+)'") or rel_raw:match("DISTRIB_RELEASE='([^']+)'") or "OpenWrt"
  local kernel = trim(sys.run("uname -r 2>/dev/null") or "")
  local up_raw = readf("/proc/uptime") or "0"
  local up_s = tonumber((up_raw:match("^([%d%.]+)"))) or 0
  return { hostname = hn ~= "" and hn or "OpenWrt", zonename = zn, timezone = tz, version = ver, model = model, release = rel, kernel = kernel, uptime_s = math.floor(up_s) }
end

local TZ_POSIX = {
  ["UTC"] = "UTC0",
  ["Asia/Kolkata"] = "IST-5:30",
  ["Asia/Dubai"] = "GST-4",
  ["Asia/Singapore"] = "SGT-8",
  ["Asia/Tokyo"] = "JST-9",
  ["Europe/London"] = "GMT0BST,M3.5.0/1,M10.5.0",
  ["Europe/Berlin"] = "CET-1CEST,M3.5.0,M10.5.0/3",
  ["America/New_York"] = "EST5EDT,M3.2.0,M11.1.0",
  ["America/Chicago"] = "CST6CDT,M3.2.0,M11.1.0",
  ["America/Los_Angeles"] = "PST8PDT,M3.2.0,M11.1.0",
  ["Australia/Sydney"] = "AEST-10AEDT,M10.1.0,M4.1.0/3",
}

function M.system_tz_save(a)
  if a.hostname and a.hostname ~= "" then
    local hn = tostring(a.hostname):gsub("[^%w%-]", ""):sub(1, 32)
    if hn ~= "" then sys.exec("uci set system.@system[0].hostname=" .. shq(hn)) end
  end
  local zn = ""
  if a.zonename and a.zonename ~= "" then
    zn = tostring(a.zonename):gsub("[^%w/._%-+]", ""):sub(1, 48)
    if zn ~= "" then sys.exec("uci set system.@system[0].zonename=" .. shq(zn)) end
  end
  local tz = (a.timezone and a.timezone ~= "") and tostring(a.timezone):gsub("[^%w/:%+%-%,%.]", ""):sub(1, 48) or (TZ_POSIX[zn] or "")
  if tz ~= "" then sys.exec("uci set system.@system[0].timezone=" .. shq(tz)) end
  sys.exec("uci commit system && (/etc/init.d/system reload >/dev/null 2>&1 &)")
  return { ok = true, info = M.system_info_get(), zonename = zn, timezone = tz }
end

-- ---------------- 10. Quick Actions ----------------
function M.quick_action(a)
  local act = tostring(a.kind or "")
  if act == "guest_wifi" then
    local on = a.on == true
    local secs, order = uci_parse("wireless")
    local guest_id
    for _, id in ipairs(order) do
      local s = secs[id]
      if s._type == "wifi-iface" and (id:lower():find("guest", 1, true) or (s.network or ""):lower():find("guest", 1, true)) then
        guest_id = id; break
      end
    end
    if not guest_id then return nil, "no_guest_wifi_configured" end
    sys.exec("uci set wireless." .. guest_id .. ".disabled=" .. (on and "0" or "1") .. " && uci commit wireless && (wifi reload >/dev/null 2>&1 &)")
    if on and tonumber(a.minutes) and tonumber(a.minutes) > 0 then
      local mins = math.min(1440, math.max(5, math.floor(tonumber(a.minutes))))
      local off_at = math.floor(sys.time() + mins * 60)
      sys.exec("mkdir -p /tmp/lookout")
      writef(GUEST_TIMER_PATH, json.stringify({ id = guest_id, off_at = off_at, minutes = mins }))
      sys.exec("(sleep " .. (mins * 60) .. " && uci set wireless." .. guest_id .. ".disabled=1 && uci commit wireless && wifi reload && rm -f " .. shq(GUEST_TIMER_PATH) .. ") </dev/null >/dev/null 2>&1 &")
      return { ok = true, on = true, off_at = off_at, minutes = mins }
    else
      sys.remove(GUEST_TIMER_PATH)
      return { ok = true, on = on }
    end
  elseif act == "wifi_toggle" then
    local on = a.on == true
    local secs, order = uci_parse("wireless")
    for _, id in ipairs(order) do
      if secs[id]._type == "wifi-device" then
        sys.exec("uci set wireless." .. id .. ".disabled=" .. (on and "0" or "1"))
      end
    end
    sys.exec("uci commit wireless && (wifi reload >/dev/null 2>&1 &)")
    return { ok = true, on = on }
  elseif act == "pause_internet" then
    local on = a.on == true
    sys.exec("mkdir -p /tmp/lookout")
    if on then
      writef(PAUSE_FLAG, tostring(sys.time()))
      if sys.exists("/usr/sbin/nft") then
        sys.exec("nft add table inet lookout_pause 2>/dev/null; nft add chain inet lookout_pause forward '{ type filter hook forward priority -20; policy accept; }' 2>/dev/null; nft flush chain inet lookout_pause forward; nft add rule inet lookout_pause forward iifname 'br-lan' drop 2>/dev/null")
      end
    else
      sys.remove(PAUSE_FLAG)
      if sys.exists("/usr/sbin/nft") then
        sys.exec("nft delete table inet lookout_pause 2>/dev/null")
      end
    end
    return { ok = true, paused = on }
  elseif act == "reboot" then
    sys.exec("(sleep 2 && reboot) </dev/null >/dev/null 2>&1 &")
    return { ok = true, rebooting = true }
  elseif act == "restart_lookout" then
    sys.exec("(sleep 1 && /etc/init.d/lookout restart) </dev/null >/dev/null 2>&1 &")
    return { ok = true, restarting = true }
  end
  return nil, "unknown_quick_action"
end

-- ---------------- 11. Universal & Per-Device App / Domain Blocking (dnsmasq -v aware!) ----------------
local function detect_dnsmasq_caps()
  local v = sys.run("dnsmasq -v 2>&1") or ""
  local has_nftset = v:find("nftset", 1, true) ~= nil and not v:find("no-nftset", 1, true)
  local has_ipset = v:find("ipset", 1, true) ~= nil and not v:find("no-ipset", 1, true)
  local has_nft = sys.exists("/usr/sbin/nft")
  local mode = (has_nft and has_nftset) and "nftset" or "ipset_fallback"
  return { mode = mode, has_nftset = has_nftset, has_ipset = has_ipset, has_nft = has_nft }
end

-- Resolve IPv4 AND IPv6 addresses for blocked domains via dns.log correlation + bounded nslookup
local function resolve_domain_ips(domains)
  local v4, v6, s4, s6 = {}, {}, {}, {}
  local want = {}
  for _, d in ipairs(domains) do want[d:lower()] = true end
  local log = readf("/tmp/lookout/dns.log") or ""
  for line in log:gmatch("[^\r\n]+") do
    local dom, ip = line:match("reply%s+(%S+)%s+is%s+(%S+)")
    if not dom then dom, ip = line:match("cached%s+(%S+)%s+is%s+(%S+)") end
    if dom and ip and ip ~= "0.0.0.0" and ip ~= "::" and ip ~= "<CNAME>" then
      local dl = dom:lower()
      for w in pairs(want) do
        if dl == w or dl:sub(-(#w + 1)) == "." .. w then
          if ip:match("^%d+%.%d+%.%d+%.%d+$") and not s4[ip] then s4[ip] = true; v4[#v4 + 1] = ip
          elseif ip:find(":", 1, true) and not ip:match("^fe80") and not s6[ip] then s6[ip] = true; v6[#v6 + 1] = ip end
        end
      end
    end
  end
  local n = 0
  for _, d in ipairs(domains) do
    n = n + 1
    if n > 14 then break end
    local out = sys.run("nslookup " .. shq(d) .. " 2>/dev/null || true") or ""
    for ip in out:gmatch("Address[^:]*:%s*([%d%.]+)") do
      if ip ~= "127.0.0.1" and ip ~= "0.0.0.0" and ip:match("^%d+%.%d+%.%d+%.%d+$") and not s4[ip] then
        s4[ip] = true; v4[#v4 + 1] = ip
      end
    end
    for ip in out:gmatch("Address[^:]*:%s*([%x:]+:[%x:]+)") do
      if ip ~= "::1" and ip ~= "::" and not ip:match("^fe80") and not s6[ip] then
        s6[ip] = true; v6[#v6 + 1] = ip
      end
    end
  end
  return v4, v6
end

-- Durable flash path so saved block rules survive upgrades, restarts, USB remounts & cron nil-cfg calls!
local BLOCKS_PERSIST_PATH = "/etc/lookout/v2-blocks.json"

local function count_doc_rules(doc)
  local g, d = 0, 0
  if type(doc) == "table" then
    for _, on in pairs(doc.global or {}) do if on then g = g + 1 end end
    for _, doms in pairs(doc.devices or {}) do
      if type(doms) == "table" then
        for _, on in pairs(doms) do if on then d = d + 1 end end
      end
    end
  end
  return g, d
end

local function load_dev_blocks(cfg)
  local doc = sys.loadjson(BLOCKS_PERSIST_PATH, nil)
  if type(doc) ~= "table" then
    -- One-time migration from legacy USB paths
    local cands = {
      data_dir(cfg) .. "/device-blocks.json",
      "/srv/lookout/lookout/device-blocks.json",
      "/srv/lookout/data/device-blocks.json",
    }
    for _, cp in ipairs(cands) do
      local old = sys.loadjson(cp, nil)
      if type(old) == "table" then
        local og, od = count_doc_rules(old)
        if og > 0 or od > 0 then
          doc = old
          sys.exec("mkdir -p /etc/lookout")
          writef(BLOCKS_PERSIST_PATH, json.stringify(doc))
          break
        end
      end
    end
  end
  if type(doc) ~= "table" then doc = { global = {}, devices = {} } end
  if type(doc.global) ~= "table" then doc.global = {} end
  if type(doc.devices) ~= "table" then doc.devices = {} end
  return doc, BLOCKS_PERSIST_PATH
end

local function read_nft_devblk_stats(doc)
  local stats = { sets = {}, drop_packets = 0, drop_bytes = 0, app_drop_packets = 0, app_drop_bytes = 0, strict_drop_packets = 0, strict_drop_bytes = 0, strict_nat_packets = 0, strict_nat_bytes = 0 }
  if not sys.exists("/usr/sbin/nft") then return stats end
  local out = sys.run("nft list table inet lookout_devblk 2>/dev/null || true") or ""
  if out == "" then return stats end
  -- Parse set elements across SINGLE- AND MULTI-LINE `elements = { ... }` blocks!
  local cur_set = nil
  local in_elems = false
  for line in out:gmatch("[^\r\n]+") do
    local sname = line:match("^%s*set%s+([%w_]+)%s*{")
    if sname then
      cur_set = sname
      in_elems = false
      stats.sets[cur_set] = stats.sets[cur_set] or 0
    elseif cur_set then
      local chunk = nil
      if in_elems then
        local close_pos = line:find("}", 1, true)
        if close_pos then
          chunk = line:sub(1, close_pos - 1)
          in_elems = false
        else
          chunk = line
        end
      else
        local open_pos = line:find("elements%s*=%s*{")
        if open_pos then
          local rest = line:match("elements%s*=%s*{(.*)") or ""
          local close_pos = rest:find("}", 1, true)
          if close_pos then
            chunk = rest:sub(1, close_pos - 1)
          else
            chunk = rest
            in_elems = true
          end
        end
      end
      if chunk then
        local cnt = stats.sets[cur_set] or 0
        for item in chunk:gmatch("[^,%s]+") do
          if item ~= "" then cnt = cnt + 1 end
        end
        stats.sets[cur_set] = cnt
      end
      if not in_elems and line:match("^%s*}") then cur_set = nil end
    end
    local pkts, byts = line:match("counter%s+packets%s+(%d+)%s+bytes%s+(%d+)")
    if pkts and byts then
      local pn, bn = tonumber(pkts) or 0, tonumber(byts) or 0
      if line:find("@d4_", 1, true) or line:find("@d6_", 1, true) or line:find("@d_", 1, true) or line:find("@db_", 1, true) then
        stats.app_drop_packets = stats.app_drop_packets + pn
        stats.app_drop_bytes = stats.app_drop_bytes + bn
      elseif line:find("dport 853", 1, true) then
        stats.strict_drop_packets = stats.strict_drop_packets + pn
        stats.strict_drop_bytes = stats.strict_drop_bytes + bn
      elseif line:find("dport 53", 1, true) then
        stats.strict_nat_packets = stats.strict_nat_packets + pn
        stats.strict_nat_bytes = stats.strict_nat_bytes + bn
      end
    end
  end
  stats.drop_packets = stats.app_drop_packets
  stats.drop_bytes = stats.app_drop_bytes
  -- Detect active upstream-bypass neighbors (IGNORE leftover STALE entries on uplink when br-lan IPv4 is active!)
  local neigh_out = sys.run("ip neigh 2>/dev/null || true") or ""
  local uplink_hit, br_lan_v4 = {}, {}
  for line in neigh_out:gmatch("[^\r\n]+") do
    local ip, dev, mac, st = line:match("^(%S+)%s+dev%s+(%S+)%s+lladdr%s+([%x:]+)%s+(%S+)")
    if ip and dev and mac and st then
      local ml = mac:lower()
      local stu = st:upper()
      local is_active = (stu == "REACHABLE" or stu == "DELAY" or stu == "PROBE")
      if (dev == "wwan" or dev:find("%-sta") or dev:find("^wwan")) and is_active then
        uplink_hit[ml] = dev
      elseif dev == "br-lan" and ip:match("^%d+%.%d+%.%d+%.%d+$") and (is_active or stu == "STALE") then
        br_lan_v4[ml] = ip
      end
    end
  end
  local upstream_bypass = {}
  if type(doc) == "table" and type(doc.devices) == "table" then
    for mac, doms in pairs(doc.devices) do
      local m = valid_mac(mac)
      if m and type(doms) == "table" and next(doms) ~= nil then
        if uplink_hit[m] then
          upstream_bypass[m] = { kind = "uplink", iface = uplink_hit[m], reason = "Connected on upstream Wi-Fi (" .. uplink_hit[m] .. ") — bypassing Lookout" }
        elseif not br_lan_v4[m] then
          upstream_bypass[m] = { kind = "no_br_lan", iface = "br-lan", reason = "No active br-lan IPv4 — may be bypassing Lookout" }
        end
      end
    end
  end
  stats.upstream_bypass = upstream_bypass
  return stats
end

local function wait_dnsmasq_ready(max_s)
  local limit = max_s or 6
  for i = 1, limit do
    local pid = trim(sys.run("pidof dnsmasq 2>/dev/null") or "")
    if pid ~= "" then
      local probe = sys.run("nslookup localhost 127.0.0.1 2>&1 || true") or ""
      if not probe:find("Connection refused", 1, true) and not probe:find("connection refused", 1, true) then
        return true, i
      end
    end
    sys.exec("sleep 1")
  end
  return false, limit
end

local function verify_global_dns_block(dom)
  local d = valid_dom(dom)
  if not d then return true, nil end
  local out = sys.run("nslookup " .. shq(d) .. " 127.0.0.1 2>&1 || true") or ""
  if out:find("0.0.0.0", 1, true) or out:find("Address:%s*::") or out:find("::%s*$") or out:find("Address %d+: ::") then
    return true, nil
  end
  return false, trim((out:gsub("%s+", " "))):sub(1, 180)
end

local function lan_bridge_and_ip()
  local br = trim(sys.run("uci -q get network.lan.device 2>/dev/null || uci -q get network.lan.ifname 2>/dev/null") or "br-lan")
  if br == "" or br:find("[^%w%._%-]") then br = "br-lan" end
  local ip = trim(sys.run("uci -q get network.lan.ipaddr 2>/dev/null") or "192.168.0.1")
  if not valid_ip4(ip) then ip = "192.168.0.1" end
  return br, ip
end

local STRICT_CANARY_DOMAINS = {
  "use-application-dns.net",
  "mask.icloud.com",
  "mask-h2.icloud.com",
}

local function apply_block_rules(doc, sample_global_dom)
  local dirs, confs = discover_dnsmasq_confdirs()
  sys.exec("mkdir -p /tmp/lookout")
  for _, d in ipairs(dirs) do
    sys.exec("mkdir -p " .. shq(d))
  end
  local caps = detect_dnsmasq_caps()
  local strict_on = doc.strict_blocking == true

  -- 1. Universal dnsmasq blocking: address=/<domain>/0.0.0.0 + /:: (+ optional Strict Blocking canaries)
  local glines = { "# Managed by Lookout-Mxv v2 universal blocking" }
  local gdoms, seen = {}, {}
  for dom, on in pairs(doc.global) do
    local d = valid_dom(dom)
    if on and d and not seen[d] then
      seen[d] = true
      gdoms[#gdoms + 1] = d
    end
  end
  table.sort(gdoms)
  for _, d in ipairs(gdoms) do
    glines[#glines + 1] = "address=/" .. d .. "/0.0.0.0"
    glines[#glines + 1] = "address=/" .. d .. "/::"
  end
  if strict_on then
    glines[#glines + 1] = "# Strict Blocking: disable Firefox DoH & iCloud Private Relay canaries (NXDOMAIN)"
    for _, cd in ipairs(STRICT_CANARY_DOMAINS) do
      glines[#glines + 1] = "address=/" .. cd .. "/"
    end
  end
  local gtext = table.concat(glines, "\n") .. "\n"

  -- 2. Per-device blocking at priority -20 using collision-proof SHARED per-domain nftsets (d4_<id> / d6_<id>).
  -- Emit EXACTLY ONE nftset=/<domain>/... line per unique domain so dnsmasq populates EVERY blocked device!
  -- One-time migration from legacy d_<id>/d_<id>6 (where d_16 collided between domain 1 v6 and domain 16 v4).
  local migrated_scheme = false
  if doc.set_scheme ~= "d4_d6" then
    doc.domain_ids = {}
    doc.set_scheme = "d4_d6"
    migrated_scheme = true
  end
  if type(doc.domain_ids) ~= "table" then doc.domain_ids = {} end
  local max_id = 0
  for _, v in pairs(doc.domain_ids) do
    local vn = tonumber(v) or 0
    if vn > max_id then max_id = vn end
  end
  local function dom_set_pair(dom)
    local id = tonumber(doc.domain_ids[dom])
    if not id or id < 1 then
      max_id = max_id + 1
      id = max_id
      doc.domain_ids[dom] = id
    end
    return "d4_" .. id, "d6_" .. id
  end

  local dlines = { "# Managed by Lookout-Mxv v2 per-device blocking (" .. caps.mode .. ", shared domain sets)" }
  local dev_dom_count = 0
  local unique_doms, unique_seen = {}, {}
  local dev_rules = {} -- { { mac = m, domains = { d1, ... } }, ... }
  local rule_counts = {}
  local has_ct = sys.exists("/usr/sbin/conntrack")
  local macs = {}
  for mac in pairs(doc.devices) do macs[#macs + 1] = mac end
  table.sort(macs)
  for _, mac in ipairs(macs) do
    local doms = doc.devices[mac]
    local m = valid_mac(mac)
    if m and type(doms) == "table" then
      local list, lseen = {}, {}
      for dom, on in pairs(doms) do
        local d = valid_dom(dom)
        if on and d and not lseen[d] then
          lseen[d] = true
          list[#list + 1] = d
          if not unique_seen[d] then
            unique_seen[d] = true
            unique_doms[#unique_doms + 1] = d
          end
        end
      end
      table.sort(list)
      if #list > 0 then
        dev_dom_count = dev_dom_count + #list
        dev_rules[#dev_rules + 1] = { mac = m, domains = list }
        rule_counts[m] = { mode = caps.mode, domains = #list, sets = #list }
      end
    end
  end
  table.sort(unique_doms)
  local active_set_names = {} -- keep-set of all active d4_<id> / d6_<id>
  local domain_set_map = {}   -- domain -> { v4 = "d4_<id>", v6 = "d6_<id>" }
  local fallback_ips = {}     -- domain -> { v4 = {}, v6 = {} } when stock dnsmasq
  for _, d in ipairs(unique_doms) do
    local sn4, sn6 = dom_set_pair(d)
    domain_set_map[d] = { v4 = sn4, v6 = sn6 }
    active_set_names[sn4] = true
    active_set_names[sn6] = true
    if caps.mode == "nftset" then
      dlines[#dlines + 1] = "nftset=/" .. d .. "/4#inet#lookout_devblk#" .. sn4 .. ",6#inet#lookout_devblk#" .. sn6
    else
      local v4, v6 = resolve_domain_ips({ d })
      fallback_ips[d] = { v4 = v4, v6 = v6 }
      if has_ct then
        for _, ip in ipairs(v4) do sys.exec("conntrack -D -d " .. shq(ip) .. " >/dev/null 2>&1 || true") end
        for _, ip in ipairs(v6) do sys.exec("conntrack -D -d " .. shq(ip) .. " >/dev/null 2>&1 || true") end
      end
    end
  end
  local dtext = table.concat(dlines, "\n") .. "\n"
  -- Prune unreferenced domain_ids (e.g. previously unblocked apps) so stats & v2-blocks.json stay clean
  if type(doc.domain_ids) == "table" then
    local pruned = {}
    for dom, id in pairs(doc.domain_ids) do
      if unique_seen[dom] then pruned[dom] = id end
    end
    doc.domain_ids = pruned
  end
  -- Persist stable domain_ids mapping if we assigned any new domain IDs or pruned stale ones
  sys.exec("mkdir -p /etc/lookout")
  writef(BLOCKS_PERSIST_PATH, json.stringify(doc))

  -- Incremental nftables update: DO NOT delete table or wipe already-populated active sets!
  if caps.has_nft then
    local lan_br, lan_ip = lan_bridge_and_ip()
    local live_tbl = sys.run("nft list table inet lookout_devblk 2>/dev/null || true") or ""
    local cmds = {}
    if live_tbl == "" then
      cmds[#cmds + 1] = "add table inet lookout_devblk"
    end
    -- Ensure forward chain exists (priority -20 fires BEFORE fw4 established/related & flow offload!)
    if not live_tbl:find("chain forward", 1, true) then
      cmds[#cmds + 1] = "add chain inet lookout_devblk forward { type filter hook forward priority -20; policy accept; }"
    end
    -- Add ONLY missing sets so already-populated IP elements survive toggling another device!
    for _, d in ipairs(unique_doms) do
      local sp = domain_set_map[d]
      local has4 = live_tbl:find("set " .. sp.v4 .. " ", 1, true) ~= nil
      local has6 = live_tbl:find("set " .. sp.v6 .. " ", 1, true) ~= nil
      if caps.mode == "nftset" then
        if not has4 then cmds[#cmds + 1] = "add set inet lookout_devblk " .. sp.v4 .. " { type ipv4_addr; }" end
        if not has6 then cmds[#cmds + 1] = "add set inet lookout_devblk " .. sp.v6 .. " { type ipv6_addr; }" end
      else
        local fi = fallback_ips[d] or { v4 = {}, v6 = {} }
        if not has4 then cmds[#cmds + 1] = "add set inet lookout_devblk " .. sp.v4 .. " { type ipv4_addr; }" end
        if #fi.v4 > 0 then cmds[#cmds + 1] = "add element inet lookout_devblk " .. sp.v4 .. " { " .. table.concat(fi.v4, ", ") .. " }" end
        if not has6 then cmds[#cmds + 1] = "add set inet lookout_devblk " .. sp.v6 .. " { type ipv6_addr; }" end
        if #fi.v6 > 0 then cmds[#cmds + 1] = "add element inet lookout_devblk " .. sp.v6 .. " { " .. table.concat(fi.v6, ", ") .. " }" end
      end
    end
    -- Atomically replace forward chain rules while keeping populated sets intact
    cmds[#cmds + 1] = "flush chain inet lookout_devblk forward"
    if strict_on then
      cmds[#cmds + 1] = "add rule inet lookout_devblk forward meta iifname \"" .. lan_br .. "\" tcp dport 853 counter reject with tcp reset"
      cmds[#cmds + 1] = "add rule inet lookout_devblk forward meta iifname \"" .. lan_br .. "\" udp dport 853 counter drop"
    end
    for _, dr in ipairs(dev_rules) do
      for _, d in ipairs(dr.domains) do
        local sp = domain_set_map[d]
        if sp then
          cmds[#cmds + 1] = "add rule inet lookout_devblk forward ether saddr " .. dr.mac .. " ip daddr @" .. sp.v4 .. " counter drop"
          cmds[#cmds + 1] = "add rule inet lookout_devblk forward ether saddr " .. dr.mac .. " ip6 daddr @" .. sp.v6 .. " counter drop"
        end
      end
    end
    -- Manage dstnat chain cleanly for IPv4 + IPv6 DNS redirect when Strict Blocking is ON
    local has_dstnat = live_tbl:find("chain dstnat", 1, true) ~= nil
    if strict_on then
      if not has_dstnat then
        cmds[#cmds + 1] = "add chain inet lookout_devblk dstnat { type nat hook prerouting priority dstnat; policy accept; }"
      end
      cmds[#cmds + 1] = "flush chain inet lookout_devblk dstnat"
      cmds[#cmds + 1] = "add rule inet lookout_devblk dstnat meta iifname \"" .. lan_br .. "\" ip daddr != " .. lan_ip .. " udp dport 53 counter redirect to :53"
      cmds[#cmds + 1] = "add rule inet lookout_devblk dstnat meta iifname \"" .. lan_br .. "\" ip daddr != " .. lan_ip .. " tcp dport 53 counter redirect to :53"
      cmds[#cmds + 1] = "add rule inet lookout_devblk dstnat meta iifname \"" .. lan_br .. "\" ip6 daddr != fe80::/10 ip6 daddr != fd00::/8 udp dport 53 counter redirect to :53"
      cmds[#cmds + 1] = "add rule inet lookout_devblk dstnat meta iifname \"" .. lan_br .. "\" ip6 daddr != fe80::/10 ip6 daddr != fd00::/8 tcp dport 53 counter redirect to :53"
    elseif has_dstnat then
      cmds[#cmds + 1] = "delete chain inet lookout_devblk dstnat"
    end
    -- Delete ONLY unreferenced d4_*/d6_* and legacy d_*/db_* sets after forward rules drop their references!
    for sname in live_tbl:gmatch("set%s+(d[46b]?_%d+6?)%s*{") do
      if not active_set_names[sname] then
        cmds[#cmds + 1] = "delete set inet lookout_devblk " .. sname
      end
    end
    local nft_file = "/tmp/lookout/devblk.nft"
    writef(nft_file, table.concat(cmds, "\n") .. "\n")
    local nrc = trim(sys.run("nft -f " .. shq(nft_file) .. " 2>&1 && echo __OK__ || echo __BAD__") or "")
    if not nrc:find("__OK__", 1, true) then
      local nerr = trim((nrc:gsub("__BAD__", "")))
      return caps.mode, rule_counts, dirs[1] or LEGACY_BLOCK_DIR, #gdoms, dev_dom_count, false, true, "nft_failed: " .. (nerr ~= "" and nerr or "invalid nft rules"), false, nerr
    end
  end

  -- Diff generated conf files against existing disk content so we SKIP dnsmasq restart when domain rules didn't change!
  local active_set, write_ok, conf_changed = {}, true, migrated_scheme
  for _, d in ipairs(dirs) do
    active_set[d] = true
    local p1, p2 = d .. "/" .. BLOCK_CONF_NAME, d .. "/" .. DEV_BLOCK_NAME
    local old1, old2 = readf(p1) or "", readf(p2) or ""
    if old1 ~= gtext or old2 ~= dtext then
      conf_changed = true
      local ok1 = writef(p1, gtext)
      local ok2 = writef(p2, dtext)
      if not ok1 or not ok2 then write_ok = false end
    end
  end
  -- Clean up orphaned legacy files in /tmp/dnsmasq.d/ ONLY after active write succeeds
  if write_ok then
    sys.exec("rm -f " .. shq(OLD_BLOCK_CONF_PATH) .. " 2>/dev/null || true")
    if not active_set[LEGACY_BLOCK_DIR] then
      sys.exec("rm -f " .. shq(LEGACY_BLOCK_DIR .. "/" .. BLOCK_CONF_NAME) .. " " .. shq(LEGACY_BLOCK_DIR .. "/" .. DEV_BLOCK_NAME) .. " 2>/dev/null || true")
    end
  end

  -- Validate & restart dnsmasq ONLY when domain conf files actually changed!
  local cfg_ok, cfg_err, restart_ok, restart_err, ready_ok = true, nil, true, nil, true
  if conf_changed then
    for _, cf in ipairs(confs) do
      local chk = trim(sys.run("dnsmasq --test -C " .. shq(cf) .. " 2>&1 && echo __OK__ || echo __BAD__") or "__OK__")
      if not chk:find("__OK__", 1, true) then
        cfg_ok = false
        cfg_err = trim((chk:gsub("__BAD__", "")))
      end
    end
    if cfg_ok then
      local rc = trim(sys.run("/etc/init.d/dnsmasq restart 2>&1 && echo __OK__ || echo __BAD__") or "")
      if not rc:find("__OK__", 1, true) then
        restart_ok = false
        restart_err = trim((rc:gsub("__BAD__", "")))
        if restart_err == "" then restart_err = "dnsmasq restart failed" end
      else
        ready_ok = wait_dnsmasq_ready(6)
        if not ready_ok then
          restart_ok = false
          restart_err = "dnsmasq port 53 not ready after restart (6s timeout)"
        end
      end
    end
  end

  -- Seed ALL unique active blocked domains + key CDN hosts (deduped, capped at 64) after port 53 is ready!
  if cfg_ok and restart_ok and caps.mode == "nftset" and #unique_doms > 0 then
    wait_dnsmasq_ready(6)
    local seed_doms, sd_seen = {}, {}
    local function add_seed(d)
      if d and not sd_seen[d] and #seed_doms < 64 then
        sd_seen[d] = true
        seed_doms[#seed_doms + 1] = d
      end
    end
    for i = 1, #unique_doms do add_seed(unique_doms[i]) end
    if unique_seen["redditstatic.com"] or unique_seen["reddit.com"] then add_seed("www.redditstatic.com") end
    if unique_seen["ytimg.com"] or unique_seen["youtube.com"] then add_seed("i.ytimg.com") end
    if unique_seen["ggpht.com"] or unique_seen["youtube.com"] then add_seed("yt3.ggpht.com") end
    local seed = {}
    -- Bounded, rate-limited, non-blocking pre-warm (newline-separated so BusyBox ash never sees "&;")
    for i = 1, #seed_doms do
      seed[#seed + 1] = "nslookup " .. shq(seed_doms[i]) .. " 127.0.0.1 >/dev/null 2>&1 &"
      if i % 4 == 0 then
        seed[#seed + 1] = "wait\nsleep 0.05"
      end
    end
    seed[#seed + 1] = "wait"
    if has_ct then
      local arp = readf("/proc/net/arp") or ""
      local mset = {}
      for _, dr in ipairs(dev_rules) do mset[dr.mac] = true end
      for line in arp:gmatch("[^\n]+") do
        local ip, mac = line:match("^(%d+%.%d+%.%d+%.%d+)%s+%S+%s+%S+%s+([%x:]+)")
        if ip and mac and mset[mac:lower()] and valid_ip4(ip) then
          seed[#seed + 1] = "conntrack -D -s " .. shq(ip) .. " >/dev/null 2>&1 || true"
        end
      end
    end
    sys.exec("(\n" .. table.concat(seed, "\n") .. "\n) </dev/null >/dev/null 2>&1 &")
  end
  -- Verify global block resolution via localhost DNS when conf changed and at least one global rule exists
  if conf_changed and cfg_ok and restart_ok and #gdoms > 0 then
    local chk_dom = (sample_global_dom and seen[sample_global_dom]) and sample_global_dom or gdoms[1]
    local vok, verr = verify_global_dns_block(chk_dom)
    if not vok then
      restart_ok = false
      restart_err = "dnsmasq did not resolve " .. chk_dom .. " to 0.0.0.0/:: (" .. tostring(verr or "no match") .. ")"
    end
  end
  return caps.mode, rule_counts, dirs[1] or LEGACY_BLOCK_DIR, #gdoms, dev_dom_count, cfg_ok, write_ok, cfg_err, restart_ok, restart_err
end

function M.reapply_blocks(cfg)
  local doc = load_dev_blocks(cfg)
  local mode, rule_counts, conf_dir, gcount, dcount, cfg_ok, write_ok, cfg_err, restart_ok, restart_err = apply_block_rules(doc)
  return {
    ok = (cfg_ok and write_ok and restart_ok),
    mode = mode,
    conf_dir = conf_dir,
    global_count = gcount,
    dev_dom_count = dcount,
    strict_blocking = doc.strict_blocking == true,
    err = cfg_err or restart_err,
  }
end

local function active_doc_macs(doc)
  local list, empty = {}, {}
  for mac, doms in pairs((doc and doc.devices) or {}) do
    local has_any = false
    if type(doms) == "table" then
      for d, v in pairs(doms) do
        if v == true then has_any = true else doms[d] = nil end
      end
    end
    if has_any then list[#list + 1] = tostring(mac):lower() else empty[#empty + 1] = mac end
  end
  for _, mac in ipairs(empty) do doc.devices[mac] = nil end
  table.sort(list)
  return list
end

local _last_devblk_repair = -1e9
function M.check_devblk_health(cfg)
  local doc = load_dev_blocks(cfg)
  local macs = active_doc_macs(doc)
  local gcount, dcount = count_doc_rules(doc)
  if gcount == 0 and #macs == 0 and doc.strict_blocking ~= true then return { ok = true, active = false } end
  local now_m = tonumber((readf("/proc/uptime") or "0"):match("^([%d%.]+)")) or 0
  local tbl_out = sys.run("nft list table inet lookout_devblk 2>&1 || true") or ""
  if tbl_out:find("EBUSY", 1, true) or tbl_out:find("Protocol error", 1, true) then
    io.stderr:write("lookout: devblk health netlink error: " .. tbl_out:sub(1, 200) .. "\n")
  end
  local missing_tbl = (#macs > 0 or doc.strict_blocking == true) and (tbl_out == "" or not tbl_out:find("chain forward", 1, true))
  local missing_mac = false
  local tbl_low = tbl_out:lower()
  for _, m in ipairs(macs) do
    if not tbl_low:find("ether saddr " .. m, 1, true) then missing_mac = true; break end
  end
  local missing_rules = (#macs > 0) and (not tbl_out:find("ether saddr", 1, true) or missing_mac)
  if (missing_tbl or missing_rules) and (now_m - _last_devblk_repair >= 60) then
    _last_devblk_repair = now_m
    io.stderr:write("lookout: devblk health detected missing table/mac rule; repairing synchronously\n")
    return M.reapply_blocks(cfg)
  end
  return { ok = not (missing_tbl or missing_rules), repaired = false, active_macs = #macs }
end

function M.strict_blocking_set(cfg, a)
  local doc, p = load_dev_blocks(cfg)
  doc.strict_blocking = (a and a.enabled == true)
  sys.exec("mkdir -p /etc/lookout")
  if not writef(p, json.stringify(doc)) then return nil, "storage_write" end
  local mode, rule_counts, conf_dir, gcount, dcount, cfg_ok, write_ok, cfg_err, restart_ok, restart_err = apply_block_rules(doc)
  if not write_ok then return nil, "conf_write_failed: " .. tostring(conf_dir) end
  if not cfg_ok then return nil, "dnsmasq_test_failed: " .. tostring(cfg_err or "invalid config") end
  if not restart_ok then return nil, "dnsmasq_restart_failed: " .. tostring(restart_err or "restart failed") end
  local fo = trim(sys.run("uci -q get firewall.@defaults[0].flow_offloading 2>/dev/null") or "0") == "1"
  local fohw = trim(sys.run("uci -q get firewall.@defaults[0].flow_offloading_hw 2>/dev/null") or "0") == "1"
  doc.block_mode = mode
  doc.rule_counts = rule_counts
  doc.conf_dir = conf_dir
  doc.global_count = gcount
  doc.dev_dom_count = dcount
  doc.nft_stats = read_nft_devblk_stats(doc)
  doc.upstream_bypass = doc.nft_stats.upstream_bypass
  doc.offload_sw = fo
  doc.offload_hw = fohw
  doc.config_ok = cfg_ok
  return { ok = true, strict_blocking = doc.strict_blocking, blocks = doc }
end

function M.device_blocks_get(cfg)
  local doc = load_dev_blocks(cfg)
  local macs = active_doc_macs(doc)
  local caps = detect_dnsmasq_caps()
  local dirs = discover_dnsmasq_confdirs()
  local primary_dir = dirs[1] or LEGACY_BLOCK_DIR
  local dev_conf_path = primary_dir .. "/" .. DEV_BLOCK_NAME
  local app_conf_path = primary_dir .. "/" .. BLOCK_CONF_NAME
  local cur_conf = readf(dev_conf_path) or ""
  local cur_app = readf(app_conf_path) or ""
  local want_hdr = "(" .. caps.mode
  local orphan = (primary_dir ~= LEGACY_BLOCK_DIR) and (sys.exists(LEGACY_BLOCK_DIR .. "/" .. DEV_BLOCK_NAME) or sys.exists(LEGACY_BLOCK_DIR .. "/" .. BLOCK_CONF_NAME))
  local gcount, dcount = count_doc_rules(doc)
  local strict_missing = (doc.strict_blocking == true) and not cur_app:find("use-application-dns.net", 1, true)
  -- Reapply only if files missing, mode changed, orphan exists, saved rules aren't written, or any active MAC lacks nft rule!
  local missing_nft_mac = false
  if #macs > 0 and caps.mode == "nftset" then
    local tbl_low = (sys.run("nft list table inet lookout_devblk 2>/dev/null || true") or ""):lower()
    for _, m in ipairs(macs) do
      if not tbl_low:find("ether saddr " .. m, 1, true) then missing_nft_mac = true; break end
    end
  end
  local missing_rules = (gcount > 0 and not cur_app:find("address=/", 1, true)) or (dcount > 0 and not cur_conf:find("nftset=/", 1, true) and caps.mode == "nftset") or strict_missing or missing_nft_mac
  local need_regen = cur_conf == "" or cur_app == "" or not cur_conf:find(want_hdr, 1, true) or orphan or missing_rules
  if need_regen then
    pcall(apply_block_rules, doc)
  end
  local fo = trim(sys.run("uci -q get firewall.@defaults[0].flow_offloading 2>/dev/null") or "0") == "1"
  local fohw = trim(sys.run("uci -q get firewall.@defaults[0].flow_offloading_hw 2>/dev/null") or "0") == "1"
  doc.strict_blocking = doc.strict_blocking == true
  doc.block_mode = caps.mode
  doc.has_nftset = caps.has_nftset
  doc.conf_dir = primary_dir
  doc.global_count = gcount
  doc.dev_dom_count = dcount
  doc.nft_stats = read_nft_devblk_stats(doc)
  doc.upstream_bypass = doc.nft_stats.upstream_bypass
  doc.offload_sw = fo
  doc.offload_hw = fohw
  return doc
end

function M.device_app_block(cfg, a)
  local doc, p = load_dev_blocks(cfg)
  local scope = a.scope == "global" and "global" or "device"
  local on = a.block == true
  local doms = {}
  if a.category and M.CATEGORIES[a.category] then
    for _, d in ipairs(M.CATEGORIES[a.category]) do doms[#doms + 1] = d end
  elseif a.app and M.APP_DOMAINS[a.app] then
    for _, d in ipairs(M.APP_DOMAINS[a.app]) do doms[#doms + 1] = d end
  elseif a.domain and a.domain ~= "" then
    local d = valid_dom(a.domain)
    if not d then return nil, "invalid_domain" end
    doms[#doms + 1] = d
  elseif a.app and a.app ~= "" then
    -- Fallback: if an app label looks like a domain, block it directly
    local d = valid_dom(a.app)
    if not d then return nil, "unknown_app_domain" end
    doms[#doms + 1] = d
  else
    return nil, "missing_target"
  end

  if scope == "global" then
    for _, d in ipairs(doms) do doc.global[d] = on or nil end
  else
    local mac = valid_mac(a.mac)
    if not mac then return nil, "invalid_mac" end
    doc.devices[mac] = doc.devices[mac] or {}
    for _, d in ipairs(doms) do doc.devices[mac][d] = on or nil end
    if not next(doc.devices[mac]) then doc.devices[mac] = nil end
  end

  sys.exec("mkdir -p /etc/lookout")
  if not writef(p, json.stringify(doc)) then return nil, "storage_write" end
  local sample_g = (scope == "global" and on) and doms[1] or nil
  local mode, rule_counts, conf_dir, gcount, dcount, cfg_ok, write_ok, cfg_err, restart_ok, restart_err = apply_block_rules(doc, sample_g)
  if not write_ok then return nil, "conf_write_failed: " .. tostring(conf_dir) end
  if not cfg_ok then return nil, "dnsmasq_test_failed: " .. tostring(cfg_err or "invalid config") end
  if not restart_ok then return nil, "dnsmasq_restart_failed: " .. tostring(restart_err or "restart failed") end
  -- Verify non-empty lines actually landed in conf-dir when rules exist
  if gcount > 0 then
    local gtxt = readf(conf_dir .. "/" .. BLOCK_CONF_NAME) or ""
    if not gtxt:find("address=/", 1, true) then return nil, "global_conf_empty_after_write" end
  end
  if dcount > 0 and mode == "nftset" then
    local dtxt = readf(conf_dir .. "/" .. DEV_BLOCK_NAME) or ""
    if not dtxt:find("nftset=/", 1, true) then return nil, "device_conf_empty_after_write" end
  end
  local fo = trim(sys.run("uci -q get firewall.@defaults[0].flow_offloading 2>/dev/null") or "0") == "1"
  local fohw = trim(sys.run("uci -q get firewall.@defaults[0].flow_offloading_hw 2>/dev/null") or "0") == "1"
  doc.strict_blocking = doc.strict_blocking == true
  doc.block_mode = mode
  doc.rule_counts = rule_counts
  doc.conf_dir = conf_dir
  doc.global_count = gcount
  doc.dev_dom_count = dcount
  doc.nft_stats = read_nft_devblk_stats(doc)
  doc.upstream_bypass = doc.nft_stats.upstream_bypass
  doc.offload_sw = fo
  doc.offload_hw = fohw
  doc.config_ok = cfg_ok
  return { ok = true, blocks = doc, block_mode = mode, rule_counts = rule_counts, conf_dir = conf_dir, config_ok = cfg_ok, dns_verified = true }
end

-- ---------------- 12. Device Actions (Static IP, WoL, PortFwd) ----------------
function M.dhcp_static_macs()
  local secs, order = uci_parse("dhcp")
  local macs = {}
  for _, id in ipairs(order) do
    local s = secs[id]
    if s._type == "host" and s.mac then
      for m in s.mac:gmatch("%S+") do
        local ml = m:lower()
        if valid_mac(ml) then macs[ml] = s.ip or true end
      end
    end
  end
  return macs
end

function M.device_static_ip(a)
  local mac = valid_mac(a.mac)
  local ip = valid_ip4(a.ip)
  local name = tostring(a.name or ""):gsub("[^%w%-]", ""):sub(1, 32)
  if not mac or not ip then return nil, "invalid_mac_or_ip" end
  -- Replace existing host entry for same MAC if present
  local secs, order = uci_parse("dhcp")
  local sec
  for _, id in ipairs(order) do
    local s = secs[id]
    if s._type == "host" and s.mac and s.mac:lower():find(mac, 1, true) then sec = id; break end
  end
  if not sec then
    sec = trim(sys.run("uci add dhcp host 2>/dev/null") or "")
    if not valid_sec(sec) then return nil, "uci_add_failed" end
  end
  if name ~= "" then sys.exec("uci set dhcp." .. sec .. ".name=" .. shq(name)) end
  sys.exec("uci set dhcp." .. sec .. ".mac=" .. shq(mac))
  sys.exec("uci set dhcp." .. sec .. ".ip=" .. shq(ip))
  sys.exec("uci set dhcp." .. sec .. ".leasetime='12h'")
  sys.exec("uci commit dhcp && (/etc/init.d/dnsmasq reload >/dev/null 2>&1 &)")
  return { ok = true, id = sec, mac = mac, ip = ip }
end

-- Pure Lua Wake-on-LAN magic packet via nixio UDP broadcast (no etherwake required!)
local function build_wol_packet(mac)
  local raw = {}
  for h in mac:gmatch("%x%x") do
    local n = tonumber(h, 16)
    if not n then return nil end
    raw[#raw + 1] = string.char(n)
  end
  if #raw ~= 6 then return nil end
  local mac_bin = table.concat(raw)
  return string.rep("\255", 6) .. string.rep(mac_bin, 16)
end

local function lan_broadcast_ip()
  local ip = trim(sys.run("uci -q get network.lan.ipaddr 2>/dev/null") or "")
  local a, b, c = ip:match("^(%d+)%.(%d+)%.(%d+)%.%d+$")
  if a and b and c then return a .. "." .. b .. "." .. c .. ".255" end
  return nil
end

function M.device_wol(a)
  local mac = valid_mac(a.mac)
  if not mac then return nil, "invalid_mac" end
  local pkt = build_wol_packet(mac)
  if pkt and #pkt == 102 then
    local ok_n, nixio = pcall(require, "nixio")
    if ok_n and nixio and nixio.socket then
      local sock = nixio.socket("inet", "dgram")
      if sock then
        pcall(function() sock:setopt("socket", "broadcast", 1) end)
        local sent = 0
        local bcast = lan_broadcast_ip()
        local targets = { "255.255.255.255" }
        if bcast and bcast ~= "255.255.255.255" then targets[#targets + 1] = bcast end
        for _, dst in ipairs(targets) do
          local n = sock:sendto(pkt, dst, 9)
          if n and n > 0 then sent = sent + 1 end
        end
        sock:close()
        if sent > 0 then
          return { ok = true, mac = mac, method = "nixio_udp", bytes = #pkt, targets = targets }
        end
      end
    end
  end
  local tool = sys.exists("/usr/bin/etherwake") and ("etherwake -i br-lan " .. shq(mac))
    or (sys.exists("/usr/bin/wol") and ("wol " .. shq(mac)))
    or nil
  if not tool then return nil, "wol_failed" end
  sys.exec(tool .. " >/dev/null 2>&1")
  return { ok = true, mac = mac, method = "cli" }
end

function M.device_portfwd(a)
  local ip = valid_ip4(a.ip)
  local ext_p = tonumber(a.ext_port)
  local int_p = tonumber(a.int_port) or ext_p
  local proto = (a.proto == "udp" or a.proto == "tcp udp") and a.proto or "tcp"
  local name = tostring(a.name or "Lookout Rule"):gsub("[%c<>'\"]", ""):sub(1, 32)
  if not ip or not ext_p or ext_p < 1 or ext_p > 65535 or not int_p or int_p < 1 or int_p > 65535 then
    return nil, "invalid_portfwd"
  end
  local sec = trim(sys.run("uci add firewall redirect 2>/dev/null") or "")
  if not valid_sec(sec) then return nil, "uci_add_failed" end
  sys.exec("uci set firewall." .. sec .. ".name=" .. shq(name))
  sys.exec("uci set firewall." .. sec .. ".src='wan'")
  sys.exec("uci set firewall." .. sec .. ".dest='lan'")
  sys.exec("uci set firewall." .. sec .. ".proto=" .. shq(proto))
  sys.exec("uci set firewall." .. sec .. ".src_dport=" .. math.floor(ext_p))
  sys.exec("uci set firewall." .. sec .. ".dest_ip=" .. shq(ip))
  sys.exec("uci set firewall." .. sec .. ".dest_port=" .. math.floor(int_p))
  sys.exec("uci set firewall." .. sec .. ".target='DNAT'")
  sys.exec("uci commit firewall && (/etc/init.d/firewall reload >/dev/null 2>&1 &)")
  return { ok = true, id = sec }
end

-- ---------------- 13. Alpha3 Endpoints: Guest Wi-Fi Provisioning, Radio Power, SSH, LEDs, Logs, Services, Tools, opkg ----------------
function M.wifi_guest_create(a)
  local ssid = tostring(a.ssid or "Lookout-Guest"):gsub("[%c]", ""):sub(1, 32)
  local key = tostring(a.key or ""):gsub("[%c]", ""):sub(1, 63)
  local enc = (key ~= "" and #key >= 8) and "psk2" or "none"
  local dev = valid_radio(a.device) or "radio0"
  local isolate = a.isolate ~= false and "1" or "0"
  if ssid == "" then return nil, "ssid_required" end
  if key ~= "" and #key < 8 then return nil, "key_too_short" end

  -- 1. network.guest (192.168.10.1/24)
  sys.exec("uci set network.guest=interface")
  sys.exec("uci set network.guest.proto='static'")
  sys.exec("uci set network.guest.ipaddr='192.168.10.1'")
  sys.exec("uci set network.guest.netmask='255.255.255.0'")
  sys.exec("uci commit network")

  -- 2. dhcp.guest
  sys.exec("uci set dhcp.guest=dhcp")
  sys.exec("uci set dhcp.guest.interface='guest'")
  sys.exec("uci set dhcp.guest.start='50'")
  sys.exec("uci set dhcp.guest.limit='150'")
  sys.exec("uci set dhcp.guest.leasetime='2h'")
  sys.exec("uci commit dhcp")

  -- 3. Isolated firewall zone (WAN allowed, LAN blocked)
  if trim(sys.run("uci -q get firewall.guest_zone 2>/dev/null") or "") == "" then
    sys.exec("uci set firewall.guest_zone=zone")
    sys.exec("uci set firewall.guest_zone.name='guest'")
    sys.exec("uci set firewall.guest_zone.network='guest'")
    sys.exec("uci set firewall.guest_zone.input='REJECT'")
    sys.exec("uci set firewall.guest_zone.output='ACCEPT'")
    sys.exec("uci set firewall.guest_zone.forward='REJECT'")
    sys.exec("uci set firewall.guest_fwd=forwarding")
    sys.exec("uci set firewall.guest_fwd.src='guest'")
    sys.exec("uci set firewall.guest_fwd.dest='wan'")
    sys.exec("uci set firewall.guest_dns=rule")
    sys.exec("uci set firewall.guest_dns.name='Allow-Guest-DNS'")
    sys.exec("uci set firewall.guest_dns.src='guest'")
    sys.exec("uci set firewall.guest_dns.dest_port='53'")
    sys.exec("uci set firewall.guest_dns.proto='tcp udp'")
    sys.exec("uci set firewall.guest_dns.target='ACCEPT'")
    sys.exec("uci set firewall.guest_dhcp=rule")
    sys.exec("uci set firewall.guest_dhcp.name='Allow-Guest-DHCP'")
    sys.exec("uci set firewall.guest_dhcp.src='guest'")
    sys.exec("uci set firewall.guest_dhcp.dest_port='67-68'")
    sys.exec("uci set firewall.guest_dhcp.proto='udp'")
    sys.exec("uci set firewall.guest_dhcp.target='ACCEPT'")
    sys.exec("uci commit firewall")
  end

  -- 4. wireless.guest AP
  sys.exec("uci set wireless.guest=wifi-iface")
  sys.exec("uci set wireless.guest.device=" .. shq(dev))
  sys.exec("uci set wireless.guest.mode='ap'")
  sys.exec("uci set wireless.guest.network='guest'")
  sys.exec("uci set wireless.guest.ssid=" .. shq(ssid))
  sys.exec("uci set wireless.guest.encryption=" .. shq(enc))
  sys.exec("uci set wireless.guest.isolate=" .. isolate)
  if enc == "none" then sys.exec("uci -q delete wireless.guest.key")
  else sys.exec("uci set wireless.guest.key=" .. shq(key)) end
  sys.exec("uci set wireless.guest.disabled=0")
  sys.exec("uci commit wireless")

  sys.exec("(/etc/init.d/network reload; /etc/init.d/firewall reload; /etc/init.d/dnsmasq reload; wifi reload) >/dev/null 2>&1 &")
  local mins = tonumber(a.minutes) or 0
  if mins > 0 then
    mins = math.min(1440, math.max(5, math.floor(mins)))
    local off_at = math.floor(sys.time() + mins * 60)
    sys.exec("mkdir -p /tmp/lookout")
    writef(GUEST_TIMER_PATH, json.stringify({ id = "guest", off_at = off_at, minutes = mins }))
    sys.exec("(sleep " .. (mins * 60) .. " && uci set wireless.guest.disabled=1 && uci commit wireless && wifi reload && rm -f " .. shq(GUEST_TIMER_PATH) .. ") </dev/null >/dev/null 2>&1 &")
  else
    sys.remove(GUEST_TIMER_PATH)
  end
  return { ok = true, id = "guest", ssid = ssid, encryption = enc }
end

function M.wifi_radio_set(a)
  local dev = valid_radio(a.device)
  if not dev then return nil, "invalid_radio" end
  local tp = trim(sys.run("uci -q get wireless." .. dev .. " 2>/dev/null") or "")
  if tp ~= "wifi-device" then return nil, "not_wifi_device" end
  if a.channel and tostring(a.channel) ~= "" then
    local ch = tostring(a.channel):lower()
    if ch == "auto" then
      sys.exec("uci set wireless." .. dev .. ".channel='auto'")
    else
      local cn = tonumber(ch)
      local valid24 = cn and cn >= 1 and cn <= 14 and math.floor(cn) == cn
      local v5set = { [36]=1,[40]=1,[44]=1,[48]=1,[52]=1,[56]=1,[60]=1,[64]=1,[100]=1,[104]=1,[108]=1,[112]=1,[116]=1,[120]=1,[124]=1,[128]=1,[132]=1,[136]=1,[140]=1,[144]=1,[149]=1,[153]=1,[157]=1,[161]=1,[165]=1,[169]=1,[173]=1,[177]=1 }
      local valid5 = cn and v5set[cn] == 1
      local band = trim(sys.run("uci -q get wireless." .. dev .. ".band 2>/dev/null") or "")
      local hwmode = trim(sys.run("uci -q get wireless." .. dev .. ".hwmode 2>/dev/null") or "")
      local is5 = (band == "5g") or (hwmode == "11a")
      local is24 = (band == "2g") or (hwmode == "11g") or (hwmode == "11b")
      if (is5 and not valid5) or (is24 and not valid24) or (not is5 and not is24 and not (valid24 or valid5)) then
        return nil, "invalid_channel"
      end
      sys.exec("uci set wireless." .. dev .. ".channel=" .. shq(tostring(cn)))
    end
  end
  if a.htmode and tostring(a.htmode):match("^[%w]+$") then
    sys.exec("uci set wireless." .. dev .. ".htmode=" .. shq(a.htmode))
  end
  if a.country and tostring(a.country):match("^[A-Z][A-Z]$") then
    sys.exec("uci set wireless." .. dev .. ".country=" .. shq(a.country))
  end
  if a.txpower ~= nil then
    local pwr = tonumber(a.txpower)
    if pwr and pwr >= 0 and pwr <= 30 then
      sys.exec("uci set wireless." .. dev .. ".txpower=" .. math.floor(pwr))
    end
  end
  sys.exec("uci commit wireless && (wifi reload >/dev/null 2>&1 &)")
  return { ok = true, device = dev }
end

function M.ssh_get()
  local en = trim(sys.run("uci -q get dropbear.@dropbear[0].enable 2>/dev/null") or "1")
  local port = trim(sys.run("uci -q get dropbear.@dropbear[0].Port 2>/dev/null") or "22")
  local pass_auth = trim(sys.run("uci -q get dropbear.@dropbear[0].PasswordAuth 2>/dev/null") or "on")
  return {
    enabled = en ~= "0",
    port = tonumber(port) or 22,
    password_auth = pass_auth ~= "off" and pass_auth ~= "0",
    running = trim(sys.run("pidof dropbear 2>/dev/null") or "") ~= "",
  }
end

function M.ssh_save(a)
  if a.enabled ~= nil then
    sys.exec("uci set dropbear.@dropbear[0].enable=" .. (a.enabled and "1" or "0"))
  end
  if a.port ~= nil then
    local p = tonumber(a.port)
    if not p or p < 1 or p > 65535 then return nil, "invalid_port" end
    sys.exec("uci set dropbear.@dropbear[0].Port=" .. math.floor(p))
  end
  if a.password_auth ~= nil then
    sys.exec("uci set dropbear.@dropbear[0].PasswordAuth=" .. (a.password_auth and "on" or "off"))
  end
  sys.exec("uci commit dropbear && (/etc/init.d/dropbear restart >/dev/null 2>&1 &)")
  return { ok = true, ssh = M.ssh_get() }
end

function M.led_get()
  local secs, order = uci_parse("system")
  local leds = {}
  for _, id in ipairs(order) do
    local s = secs[id]
    if s._type == "led" then
      leds[#leds + 1] = { id = id, name = s.name or id, sysfs = s.sysfs or "", trigger = s.trigger or "none" }
    end
  end
  local night = trim(sys.run("uci -q get lookout.v2.led_night 2>/dev/null") or "0") == "1"
  return { leds = leds, night_mode = night }
end

function M.led_save(a)
  local night = a.night_mode == true
  sys.exec("uci -q set lookout.v2=v2 2>/dev/null || uci add lookout v2 >/dev/null 2>&1; uci set lookout.v2.led_night=" .. (night and "1" or "0") .. "; uci commit lookout")
  local secs, order = uci_parse("system")
  for _, id in ipairs(order) do
    if secs[id]._type == "led" then
      local trg = night and "none" or "default-on"
      sys.exec("uci set system." .. id .. ".trigger=" .. trg)
    end
  end
  sys.exec("uci commit system && (/etc/init.d/led restart >/dev/null 2>&1 &)")
  return { ok = true, night_mode = night }
end

local SYSLOG_CACHE = "/tmp/lookout/syslog.txt"
local SYSLOG_LOCK = "/tmp/lookout/syslog.lock"
local SYSLOG_WANT = "/tmp/lookout/syslog.want"
function M.syslog_get(lines)
  local n = tonumber(lines) or 200
  if n < 20 then n = 20 elseif n > 500 then n = 500 end
  n = math.floor(n)
  local now = sys.time and sys.time() or os.time()
  local mt = sys.mtime and sys.mtime(SYSLOG_CACHE) or nil
  local cached = readf(SYSLOG_CACHE)
  -- Serve fresh cache immediately (0 subprocesses!)
  if cached and cached ~= "" and mt and (now - mt) <= 10 then
    return { ok = true, text = cached, cached = true }
  end
  -- NEVER spawn logread as non-root user `lookout` (hangs indefinitely on OpenWrt 24.10 ubus/logd!)
  -- Touch syslog.want so root-owned lookoutd refreshes /tmp/lookout/syslog.txt on its next cycle.
  if sys.getuid and sys.getuid() ~= 0 then
    sys.exec("mkdir -p /tmp/lookout 2>/dev/null; : > " .. shq(SYSLOG_WANT) .. " 2>/dev/null || true")
    if cached and cached ~= "" then
      return { ok = true, text = cached, cached = true }
    end
    return { ok = false, err = "Waiting for root collector to populate /tmp/lookout/syslog.txt (refreshing shortly)", text = "" }
  end
  -- Root-only single-flight bounded 3s watchdog so logread can NEVER accumulate hung processes
  sys.exec("mkdir -p /tmp/lookout")
  local lmt = sys.mtime and sys.mtime(SYSLOG_LOCK) or nil
  if lmt and (now - lmt) < 6 and cached and cached ~= "" then
    return { ok = true, text = cached, cached = true }
  end
  local tmp = SYSLOG_CACHE .. ".tmp"
  sys.exec(
    "if (set -C; : > " .. shq(SYSLOG_LOCK) .. ") 2>/dev/null; then " ..
    "logread -l " .. n .. " > " .. shq(tmp) .. " 2>/dev/null & pid=$!; " ..
    "i=0; while kill -0 $pid 2>/dev/null && [ $i -lt 3 ]; do sleep 1; i=$((i+1)); done; " ..
    "if kill -0 $pid 2>/dev/null; then kill -9 $pid 2>/dev/null; wait $pid 2>/dev/null; fi; " ..
    "if [ -s " .. shq(tmp) .. " ]; then mv " .. shq(tmp) .. " " .. shq(SYSLOG_CACHE) .. "; chmod 644 " .. shq(SYSLOG_CACHE) .. " 2>/dev/null || true; else rm -f " .. shq(tmp) .. "; fi; " ..
    "rm -f " .. shq(SYSLOG_LOCK) .. "; fi"
  )
  local out = readf(SYSLOG_CACHE) or ""
  if out == "" then
    return { ok = false, err = "logread timed out or returned empty", text = "" }
  end
  return { ok = true, text = out }
end

function M.cron_get()
  local text = readf("/etc/crontabs/root") or ""
  return {
    ok = true,
    text = text,
    speedtest_hourly = text:find("speedtest.sh", 1, true) ~= nil,
    adblock_daily = text:find("adblock.sh", 1, true) ~= nil,
    led_night = text:find("lookout-led-night", 1, true) ~= nil,
    log_cleanup = text:find("lookout-log-clean", 1, true) ~= nil,
    block_ip_refresh = text:find("lookout-blk-refresh", 1, true) ~= nil,
    weekly_reboot = text:find("lookout-weekly-reboot", 1, true) ~= nil,
    weekly_backup = text:find("lookout-weekly-backup", 1, true) ~= nil,
  }
end

local MANAGED_CRON_TAGS = {
  "speedtest.sh", "adblock.sh", "lookout-led-night", "lookout-log-clean",
  "lookout-blk-refresh", "lookout-weekly-reboot", "lookout-weekly-backup",
}

function M.cron_set(a)
  local text = readf("/etc/crontabs/root") or ""
  local kept = {}
  for line in text:gmatch("[^\r\n]+") do
    local managed = false
    for _, tag in ipairs(MANAGED_CRON_TAGS) do
      if line:find(tag, 1, true) then managed = true; break end
    end
    if a.custom_del and a.custom_del ~= "" and line == a.custom_del then managed = true end
    if not managed then kept[#kept + 1] = line end
  end
  if a.speedtest_hourly then
    kept[#kept + 1] = "17 * * * * LOOKOUT_DATA=/srv/lookout/data sh /usr/lib/lookout/speedtest.sh >/dev/null 2>&1"
  end
  if a.adblock_daily then
    kept[#kept + 1] = "0 4 * * * sh /usr/lib/lookout/adblock.sh update >/dev/null 2>&1"
  end
  if a.led_night then
    kept[#kept + 1] = "0 23 * * * sh -c 'for f in /sys/class/leds/*/brightness; do echo 0 > \"$f\" 2>/dev/null; done' # lookout-led-night"
    kept[#kept + 1] = "0 7 * * * /etc/init.d/led restart >/dev/null 2>&1 # lookout-led-night"
  end
  if a.log_cleanup then
    kept[#kept + 1] = "15 3 * * * sh -c 'rm -f /tmp/lookout/*.old; : > /tmp/lookout/dns.log' # lookout-log-clean"
  end
  if a.block_ip_refresh then
    kept[#kept + 1] = "*/15 * * * * LOOKOUT_BASE=/usr/lib/lookout lua -e 'package.path=\"/usr/lib/lookout/lib/?.lua;\"..package.path; pcall(function() require(\"lookout.v2\").reapply_blocks() end)' >/dev/null 2>&1 # lookout-blk-refresh"
  end
  if a.weekly_reboot then
    kept[#kept + 1] = "0 4 * * 0 sleep 5 && reboot # lookout-weekly-reboot"
  end
  if a.weekly_backup then
    kept[#kept + 1] = "30 3 * * 0 sh -c 'mkdir -p /srv/lookout/backups && tar czf /srv/lookout/backups/lookout-$(date +%Y%m%d).tar.gz /etc/config/lookout /etc/lookout /etc/config/wireless /etc/config/network /etc/config/dhcp /etc/config/firewall 2>/dev/null' # lookout-weekly-backup"
  end
  if type(a.custom_add) == "string" then
    local nl = trim(a.custom_add):gsub("[\r\n]", "")
    if #nl >= 9 and #nl <= 240 then kept[#kept + 1] = nl end
  end
  sys.exec("mkdir -p /etc/crontabs")
  writef("/etc/crontabs/root", (#kept > 0 and table.concat(kept, "\n") .. "\n" or ""))
  sys.exec("/etc/init.d/cron enable >/dev/null 2>&1; /etc/init.d/cron restart >/dev/null 2>&1 &")
  return M.cron_get()
end

-- CRITICAL FIX: Read /etc/rc.d/S* symlink targets directly + ubus/pidof runtime state!
local PROTECTED_SVCS = {
  boot = true, bootcount = true, done = true, fstab = true, gpio_switch = true,
  led = true, log = true, network = true, uhttpd = true, sysfixtime = true,
  system = true, sysctl = true, umount = true, urandom_seed = true, rpcd = true,
  ubus = true, dnsmasq = true, dropbear = true, firewall = true, lookout = true,
  ["lookout-prep"] = true, wpad = true,
}
local BOOT_LOW_LEVEL = {
  boot = true, bootcount = true, done = true, fstab = true, gpio_switch = true,
  sysfixtime = true, sysctl = true, umount = true, urandom_seed = true,
  sysntpd = true, packet_steering = true,
}
function M.services_get()
  -- Map enabled boot symlinks from /etc/rc.d/S*
  local rc_enabled = {}
  local rc_out = sys.run("ls -1 /etc/rc.d/S* 2>/dev/null || true") or ""
  for line in rc_out:gmatch("[^\r\n]+") do
    local sname = line:match("/S%d%d+([%w_%-]+)$")
    if sname then rc_enabled[sname] = true end
  end
  -- Runtime running state via ubus service list
  local ubus_svcs = sys.ubus and sys.ubus("service", "list") or {}
  if type(ubus_svcs) ~= "table" then ubus_svcs = {} end
  local out = sys.run("ls -1 /etc/init.d/ 2>/dev/null") or ""
  local list = {}
  for name in out:gmatch("[^\r\n]+") do
    name = trim(name)
    if name ~= "" and name:match("^[%w_%-]+$") then
      local running = false
      local entry = ubus_svcs[name]
      if type(entry) == "table" and type(entry.instances) == "table" then
        for _, inst in pairs(entry.instances) do
          if type(inst) == "table" and inst.running == true then running = true; break end
        end
      end
      if not running and (name == "dnsmasq" or name == "dropbear" or name == "uhttpd" or name == "crond" or name == "cron") then
        local proc = name == "cron" and "crond" or name
        running = trim(sys.run("pidof " .. shq(proc) .. " 2>/dev/null") or "") ~= ""
      end
      list[#list + 1] = {
        name = name,
        enabled = rc_enabled[name] == true,
        running = running,
        protected = PROTECTED_SVCS[name] == true,
        low_level = BOOT_LOW_LEVEL[name] == true,
      }
    end
  end
  return { ok = true, services = list }
end

function M.service_act(a)
  local name = trim(tostring(a.name or ""))
  local act = tostring(a.action or "")
  if not name:match("^[%w_%-]+$") or not sys.exists("/etc/init.d/" .. name) then return nil, "invalid_service" end
  if PROTECTED_SVCS[name] and (act == "disable" or act == "stop") then return nil, "protected_service" end
  if act ~= "enable" and act ~= "disable" and act ~= "restart" and act ~= "stop" and act ~= "start" then
    return nil, "invalid_action"
  end
  sys.exec("/etc/init.d/" .. shq(name) .. " " .. act .. " >/dev/null 2>&1 &")
  return { ok = true, name = name, action = act }
end

function M.restart_svc(a)
  local svc = tostring(a.service or "")
  if svc ~= "lookout" and svc ~= "dnsmasq" and svc ~= "network" and svc ~= "firewall" then
    return nil, "invalid_service"
  end
  sys.exec("(sleep 1 && /etc/init.d/" .. svc .. " restart) </dev/null >/dev/null 2>&1 &")
  return { ok = true, service = svc }
end

function M.routes_get()
  local v4 = sys.run("ip route show 2>/dev/null || route -n 2>/dev/null || true") or ""
  local v6 = sys.run("ip -6 route show 2>/dev/null || true") or ""
  return { ok = true, ipv4 = v4, ipv6 = v6 }
end

function M.procs_get()
  local out = trim(sys.run("top -bn1 2>/dev/null | head -n 60 || true") or "")
  if out == "" or not out:match("%d+%s+%d+%s+%S+") then
    out = trim(sys.run("ps w 2>/dev/null | head -n 60 || ps 2>/dev/null | head -n 60 || true") or "")
  end
  return { ok = true, text = out }
end

function M.diag_run(a)
  local tool = tostring(a.tool or "ping")
  local target = trim(tostring(a.target or ""))
  if not target:match("^[%w%.%-:]+$") or #target > 128 then return nil, "invalid_target" end
  local cmd
  if tool == "ping" then cmd = "ping -c 4 -W 2 " .. shq(target) .. " 2>&1"
  elseif tool == "traceroute" then cmd = "traceroute -m 12 -w 2 " .. shq(target) .. " 2>&1"
  elseif tool == "nslookup" then cmd = "nslookup " .. shq(target) .. " 2>&1"
  else return nil, "invalid_tool" end
  local out = sys.run(cmd) or ""
  return { ok = true, tool = tool, target = target, output = out:sub(1, 8192) }
end

-- Core/essential OpenWrt packages protected from accidental removal
local CORE_PKG_EXACT = {
  ["base-files"] = true, busybox = true, ["ca-bundle"] = true, ["cgi-io"] = true,
  dnsmasq = true, dropbear = true, e2fsprogs = true, firewall4 = true, fstools = true,
  fwtool = true, kernel = true, libc = true, libgcc = true, libgcc1 = true,
  libpthread = true, mtd = true, netifd = true, opkg = true, ubox = true,
  ubus = true, uci = true, uhttpd = true, ["urandom-seed"] = true, zlib = true,
  lookout = true, ["luci-app-lookout"] = true,
}
local CORE_PKG_PFX = { "kmod-", "libubus", "libuci", "libuclient", "nftables", "odhcp", "procd", "rpcd", "uclient", "wpad", "lookout" }
local function is_core_pkg(name)
  if CORE_PKG_EXACT[name] then return true end
  for _, pfx in ipairs(CORE_PKG_PFX) do
    if name:sub(1, #pfx) == pfx then return true end
  end
  return false
end

local function read_opkg_sizes()
  local sizes = {}
  local raw = readf("/usr/lib/opkg/status") or ""
  local cur
  for line in raw:gmatch("[^\r\n]+") do
    local p = line:match("^Package:%s*(%S+)")
    if p then cur = p
    elseif cur then
      local sz = line:match("^Installed%-Size:%s*(%d+)")
      if sz then sizes[cur] = tonumber(sz) or 0 end
    end
  end
  return sizes
end

function M.opkg_list(mode, q)
  local ov = find_mount(parse_df(), "/overlay") or probe_path_df("/overlay") or find_mount(parse_df(), "/rom/overlay")
  local free_kb = ov and ov.avail_kb or 0
  local filter = trim(tostring(q or "")):lower():gsub("[^%w%.%-%+]", "")
  local cmd = mode == "available" and "opkg list 2>/dev/null | head -n 300" or "opkg list-installed 2>/dev/null"
  local sizes = mode == "available" and {} or read_opkg_sizes()
  local out = sys.run(cmd) or ""
  local pkgs = {}
  for line in out:gmatch("[^\r\n]+") do
    local name, ver, desc = line:match("^([^%s]+)%s+%-%s+([^%s]+)%s*(.*)$")
    if name and (filter == "" or name:lower():find(filter, 1, true) or (desc or ""):lower():find(filter, 1, true)) then
      pkgs[#pkgs + 1] = {
        name = name, version = ver or "",
        desc = trim(desc or ""):sub(1, 140),
        size = sizes[name] or 0,
        protected = is_core_pkg(name),
      }
      if #pkgs >= 220 then break end
    end
  end
  return { ok = true, mode = mode or "installed", free_kb = free_kb, packages = pkgs }
end

local function detect_pkg_mgr()
  if sys.exists("/usr/bin/apk") or sys.exists("/sbin/apk") or sys.exists("/bin/apk") then return "apk" end
  return "opkg"
end

function M.opkg_update()
  if detect_pkg_mgr() == "apk" then
    sys.exec("(apk update >/tmp/lookout/opkg-update.log 2>&1) </dev/null >/dev/null 2>&1 &")
  else
    sys.exec("(opkg update >/tmp/lookout/opkg-update.log 2>&1) </dev/null >/dev/null 2>&1 &")
  end
  return { ok = true, started = true, pkg_mgr = detect_pkg_mgr() }
end

function M.opkg_act(a)
  local name = trim(tostring(a.name or ""))
  local act = tostring(a.action or "")
  if not name:match("^[%w%.%-%+]+$") or #name > 64 then return nil, "invalid_package" end
  local pm = detect_pkg_mgr()
  if act == "install" then
    local ov = find_mount(parse_df(), "/overlay") or probe_path_df("/overlay") or find_mount(parse_df(), "/rom/overlay")
    local free_kb = ov and ov.avail_kb or 0
    if free_kb < 512 then return nil, "low_overlay_space" end
    local cmd = pm == "apk" and ("apk add " .. shq(name) .. " 2>&1") or ("opkg install " .. shq(name) .. " 2>&1")
    local out = sys.run(cmd) or ""
    return { ok = true, action = "install", name = name, pkg_mgr = pm, output = out:sub(1, 4096) }
  elseif act == "remove" then
    if is_core_pkg(name) then return nil, "protected_core_package" end
    local cmd = pm == "apk" and ("apk del " .. shq(name) .. " 2>&1") or ("opkg remove " .. shq(name) .. " 2>&1")
    local out = sys.run(cmd) or ""
    return { ok = true, action = "remove", name = name, pkg_mgr = pm, output = out:sub(1, 4096) }
  end
  return nil, "invalid_action"
end

function M.backup_restore(a)
  local b64 = tostring(a.b64 or "")
  if #b64 < 20 or #b64 > 2 * 1024 * 1024 then return nil, "invalid_backup_size" end
  sys.exec("mkdir -p /tmp/lookout")
  local enc = "/tmp/lookout/restore.b64"
  local tgz = "/tmp/lookout/restore.tar.gz"
  writef(enc, b64)
  sys.exec("base64 -d " .. shq(enc) .. " > " .. shq(tgz) .. " 2>/dev/null || openssl base64 -d -in " .. shq(enc) .. " -out " .. shq(tgz) .. " 2>/dev/null || true")
  sys.remove(enc)
  local list = sys.run("tar tzf " .. shq(tgz) .. " 2>/dev/null || echo __BAD__") or "__BAD__"
  if list == "" or list:find("__BAD__", 1, true) then sys.remove(tgz); return nil, "invalid_archive" end
  -- Security hardening: reject path traversal, leading slashes, and entries outside etc/config/ or etc/lookout/
  local valid_entries = 0
  for entry in list:gmatch("[^\r\n]+") do
    local p = entry:gsub("^%./", "")
    if p ~= "" then
      if p:sub(1, 1) == "/" or p:find("%.%.", 1, true) or p:find("[%c]") then
        sys.remove(tgz); return nil, "unsafe_archive_path"
      end
      if not (p:match("^etc/config/") or p:match("^etc/lookout/") or p == "etc/config" or p == "etc/lookout") then
        sys.remove(tgz); return nil, "unsafe_archive_path"
      end
      valid_entries = valid_entries + 1
    end
  end
  if valid_entries == 0 then sys.remove(tgz); return nil, "invalid_archive" end
  sys.exec("tar xzf " .. shq(tgz) .. " -C / 2>/dev/null || true")
  sys.remove(tgz)
  sys.exec("(sleep 1 && /etc/init.d/network reload; /etc/init.d/firewall reload; /etc/init.d/dnsmasq reload; /etc/init.d/lookout restart) </dev/null >/dev/null 2>&1 &")
  return { ok = true, restored = true }
end

function M.interfaces_get()
  local list, seen = {}, {}
  for _, name in ipairs({ "lan", "wan", "wwan", "wan6", "guest" }) do
    local st = sys.ubus and sys.ubus("network.interface." .. name, "status") or nil
    if type(st) == "table" then
      local ip = nil
      if type(st["ipv4-address"]) == "table" and st["ipv4-address"][1] then ip = st["ipv4-address"][1].address end
      list[#list + 1] = { name = name, up = st.up == true, dev = st.l3_device or st.device or "", ip = ip, uptime = tonumber(st.uptime) or 0 }
      seen[name] = true
    end
  end
  if #list == 0 then
    local dump = sys.run("ip -4 -o addr show 2>/dev/null || true") or ""
    for line in dump:gmatch("[^\r\n]+") do
      local dev, ip = line:match("^%d+:%s+([^%s]+)%s+inet%s+([%d%.]+)/")
      if dev and dev ~= "lo" and not seen[dev] then
        seen[dev] = true
        list[#list + 1] = { name = dev, up = true, dev = dev, ip = ip, uptime = 0 }
      end
    end
  end
  return { ok = true, interfaces = list }
end

-- Zero-plugin Live Flow & DNS Capture snapshot for a device (runs as root via lookoutd!)
function M.device_live_capture(cfg, a)
  local mac = valid_mac(a and a.mac)
  local ip = valid_ip4(a and a.ip)
  if not mac and not ip then return nil, "invalid_device" end
  local ip_set, ip_list = {}, {}
  local function add_ip(v)
    v = trim(v or ""):lower()
    if v ~= "" and not ip_set[v] then ip_set[v] = true; ip_list[#ip_list + 1] = v end
  end
  if ip then add_ip(ip) end
  -- Resolve IPv4 & IPv6 by MAC from ARP, dhcp.leases & ip -6 neigh
  if mac then
    local arp = readf("/proc/net/arp") or ""
    for line in arp:gmatch("[^\r\n]+") do
      local aip, amac = line:match("^(%d+%.%d+%.%d+%.%d+)%s+%S+%s+%S+%s+([%x:]+)")
      if aip and amac and amac:lower() == mac then add_ip(aip) end
    end
    local leases = readf("/tmp/dhcp.leases") or ""
    for line in leases:gmatch("[^\r\n]+") do
      local lmac, lip = line:match("^%d+%s+([%x:]+)%s+(%d+%.%d+%.%d+%.%d+)")
      if lmac and lip and lmac:lower() == mac then add_ip(lip) end
    end
    local n6 = sys.run("ip -6 neigh show 2>/dev/null || true") or ""
    for line in n6:gmatch("[^\r\n]+") do
      local v6, nmac = line:match("^([%x:]+)%s+dev%s+%S+%s+lladdr%s+([%x:]+)")
      if v6 and nmac and nmac:lower() == mac and not v6:lower():match("^fe80:") then add_ip(v6) end
    end
  end
  local ct_raw = readf("/proc/net/nf_conntrack")
  local dns_raw = readf("/tmp/lookout/dns.log")
  if ct_raw == nil and dns_raw == nil then
    return nil, "unreadable_conntrack_and_dns_log"
  end
  local flows = {}
  if ct_raw then
    for line in ct_raw:gmatch("[^\r\n]+") do
      local matched = false
      for _, cand in ipairs(ip_list) do
        if line:find("src=" .. cand .. " ", 1, true) then matched = true; break end
      end
      if matched then
        local proto = line:match("^%S+%s+%d+%s+(%S+)") or ""
        local dst = line:match("dst=([%d%.%x:]+)") or ""
        local dport = line:match("dport=(%d+)") or ""
        if dst ~= "" then flows[#flows + 1] = { proto = proto, dst = dst, dport = tonumber(dport) or 0 } end
        if #flows >= 120 then break end
      end
    end
  end
  local dns = {}
  if dns_raw then
    for line in dns_raw:gmatch("[^\r\n]+") do
      local matched = (mac and line:lower():find(mac, 1, true)) or false
      if not matched then
        for _, cand in ipairs(ip_list) do
          if line:find(cand, 1, true) then matched = true; break end
        end
      end
      if matched then
        local q = line:match("query%[[^%]]+%]%s+(%S+)")
        if q then dns[#dns + 1] = q end
        if #dns >= 150 then break end
      end
    end
  end
  return {
    ok = true,
    ts = os.time(),
    mac = mac,
    ip = ip or ip_list[1],
    ips = ip_list,
    ct_readable = ct_raw ~= nil,
    dns_readable = dns_raw ~= nil,
    flows = flows,
    dns = dns,
  }
end

-- Inline Settings -> Storage & Features save (NO Setup Wizard redirect!)
function M.storage_pref_save(cfg, a)
  local mode = tostring((a and a.mode) or "usb")
  local days = tonumber(a and a.history_days) or 31
  if mode ~= "usb" and mode ~= "ram" then return nil, "invalid_storage_mode" end
  local allowed_days = { [7] = true, [31] = true, [90] = true, [365] = true }
  if not allowed_days[days] then return nil, "invalid_history_days" end
  local target_dir = mode == "ram" and "/tmp/lookout" or "/srv/lookout/lookout"
  if mode == "usb" and not sys.exists("/srv/lookout") then return nil, "usb_not_mounted" end
  if mode == "usb" then sys.exec("mkdir -p " .. shq(target_dir)) end
  sys.exec("uci -q set lookout.storage=storage 2>/dev/null || uci add lookout storage >/dev/null 2>&1 || true")
  sys.exec("uci set lookout.storage.mode=" .. shq(mode))
  sys.exec("uci set lookout.storage.data_dir=" .. shq(target_dir))
  sys.exec("uci set lookout.storage.history_days=" .. math.floor(days))
  sys.exec("uci commit lookout")
  sys.exec("touch " .. shq(run_dir(cfg) .. "/reload") .. " 2>/dev/null || true")
  sys.exec("(/etc/init.d/lookout reload >/dev/null 2>&1 || /etc/init.d/lookout restart >/dev/null 2>&1) &")
  return { ok = true, mode = mode, data_dir = target_dir, history_days = math.floor(days) }
end

-- Live flash/RAM/opkg probe for Settings -> Lookout Mxv Diagnostics
function M.diag_probe()
  local dfs = parse_df()
  local ov = find_mount(dfs, "/overlay") or find_mount(dfs, "/rom/overlay")
  local si = M.system_info_get()
  local mi = readf("/proc/meminfo") or ""
  local mt = tonumber((mi:match("MemTotal:%s*(%d+)"))) or 0
  local has_opkg = sys.exists("/bin/opkg") or sys.exists("/usr/bin/opkg")
  return {
    ok = true,
    model = si.model,
    release = si.release,
    kernel = si.kernel,
    hostname = si.hostname,
    version = si.version,
    mem_total_kb = mt,
    free_flash_kb = ov and ov.avail_kb or 0,
    total_flash_kb = ov and ov.total_kb or 0,
    pkg_mgr = has_opkg and "opkg" or "apk",
  }
end

-- Inline Settings -> Interfaces & DNS: read/save Lookout interface roles (/etc/config/lookout)
local VALID_IF_ROLES = { wan = true, lan = true, guest = true, ignore = true }

function M.ifaces_roles_get(cfg)
  local secs, order = uci_parse("lookout")
  local saved, saved_label = {}, {}
  for _, id in ipairs(order) do
    local s = secs[id]
    if s._type == "interface" and s.name and s.name ~= "" then
      saved[s.name] = s.role or "ignore"
      if s.label and s.label ~= "" then saved_label[s.name] = s.label end
    end
  end

  local list, seen = {}, {}
  local function push_if(name, kind, dev, ip4, up, def_role)
    if not name or name == "" or seen[name] then return end
    if name == "loopback" or name == "lo" then return end
    seen[name] = true
    local role = saved[name] or def_role or "ignore"
    if not VALID_IF_ROLES[role] then role = "ignore" end
    list[#list + 1] = {
      name = name,
      kind = kind or "logical",
      device = dev or name,
      ip4 = ip4 or "",
      up = up == true,
      role = role,
      label = saved_label[name] or "",
    }
  end

  local dump = sys.ubus and sys.ubus("network.interface", "dump") or nil
  for _, iface in ipairs((dump and dump.interface) or {}) do
    local nm = iface.interface
    if nm and nm ~= "loopback" then
      local ip4 = ""
      if type(iface["ipv4-address"]) == "table" and iface["ipv4-address"][1] then
        ip4 = tostring(iface["ipv4-address"][1].address or "")
      end
      local dev = iface.l3_device or iface.device or ""
      local dr = (nm == "wan" or nm == "wwan" or nm == "wan6") and "wan"
        or (nm == "lan" and "lan")
        or (nm:find("guest", 1, true) and "guest")
        or "ignore"
      push_if(nm, "logical", dev, ip4, iface.up == true, dr)
    end
  end
  -- Fallback from UCI network config if ubus dump is empty/restricted
  if #list == 0 then
    local nsecs, norder = uci_parse("network")
    for _, nm in ipairs(norder) do
      local s = nsecs[nm]
      if s._type == "interface" and nm ~= "loopback" then
        local dev = s.device or s.ifname or nm
        local ip4 = s.ipaddr or ""
        local op = trim(readf("/sys/class/net/" .. dev .. "/operstate") or "")
        local dr = (nm == "wan" or nm == "wwan" or nm == "wan6") and "wan"
          or (nm == "lan" and "lan")
          or (nm:find("guest", 1, true) and "guest")
          or "ignore"
        push_if(nm, "logical", dev, ip4, op == "up" or ip4 ~= "", dr)
      end
    end
  end

  -- Also include active wireless AP netdevs (e.g. phy0-ap0, phy1-ap0)
  local wdevs = sys.run("ls -1 /sys/class/net 2>/dev/null | grep -E '^(phy[0-9]+-ap|wlan)[0-9]+' || true") or ""
  for dev in wdevs:gmatch("[^\n]+") do
    local d = trim(dev)
    if d ~= "" then
      local op = trim(readf("/sys/class/net/" .. d .. "/operstate") or "")
      push_if(d, "device", d, "", op == "up", "lan")
    end
  end
  return { ok = true, interfaces = list }
end

function M.ifaces_roles_save(cfg, a)
  local roles = a and a.roles
  if type(roles) ~= "table" then return nil, "invalid_roles" end
  local clean = {}
  for _, item in ipairs(roles) do
    if type(item) == "table" then
      local nm = trim(item.name or "")
      local role = trim(item.role or "ignore")
      local kind = (item.kind == "device") and "device" or "logical"
      local label = trim(tostring(item.label or "")):gsub("[^%w%s%-_./()]", ""):sub(1, 32)
      if nm ~= "" and not nm:find("[^%w%._%-]") and #nm <= 32 and VALID_IF_ROLES[role] then
        clean[#clean + 1] = { name = nm, role = role, kind = kind, label = label }
      end
    end
  end
  if #clean == 0 then return nil, "empty_roles" end

  -- Remove existing interface sections in lookout config cleanly and write validated ones
  local secs, order = uci_parse("lookout")
  for _, id in ipairs(order) do
    if secs[id]._type == "interface" then
      sys.exec("uci -q delete lookout." .. id)
    end
  end
  local wan_picked = false
  for _, it in ipairs(clean) do
    if it.role ~= "ignore" then
      local sid = trim(sys.run("uci add lookout interface 2>/dev/null") or "")
      if sid ~= "" and not sid:find("[^%w_]") then
        sys.exec("uci set lookout." .. sid .. ".name=" .. shq(it.name))
        sys.exec("uci set lookout." .. sid .. ".role=" .. shq(it.role))
        sys.exec("uci set lookout." .. sid .. ".kind=" .. shq(it.kind))
        if it.role == "wan" and not wan_picked then
          wan_picked = true
          sys.exec("uci set lookout." .. sid .. ".primary=1")
        end
        if it.label ~= "" then
          sys.exec("uci set lookout." .. sid .. ".label=" .. shq(it.label))
        end
      end
    end
  end
  sys.exec("uci commit lookout")
  sys.exec("touch " .. shq(run_dir(cfg) .. "/reload") .. " 2>/dev/null || true")
  sys.exec("(/etc/init.d/lookout reload >/dev/null 2>&1 || /etc/init.d/lookout restart >/dev/null 2>&1) &")
  return { ok = true, count = #clean }
end

-- Direct Dashboard Password change (root-privileged; mirrors setup.lua validation & 0640 root:lookout perms)
local function resolve_key_file(cfg)
  if cfg and cfg.key_file and cfg.key_file ~= "" then return cfg.key_file end
  if sys.exists("/etc/lookout/key") then return "/etc/lookout/key" end
  return data_dir(cfg) .. "/key"
end

function M.password_change(cfg, a)
  local np = a and a.new_password
  if type(np) ~= "string" or #np < 10 or #np > 128 or np:find("[^%w%p]") or np:find("[\"';,\\]") then
    return nil, "Password must be 10-128 printable characters (no spaces, quotes, ; , or \\)."
  end
  local kp = resolve_key_file(cfg)
  local cur_pw = trim(readf(kp) or "")
  if a and type(a.current_password) == "string" and a.current_password ~= "" then
    if cur_pw ~= "" and a.current_password ~= cur_pw then
      return nil, "Current password does not match."
    end
  end
  local kdir = kp:match("^(.*)/[^/]+$")
  if kdir and kdir ~= "" then sys.exec("mkdir -p " .. shq(kdir)) end
  if not sys.writef_private(kp, np) then return nil, "Cannot write key file: " .. kp end
  sys.exec("chgrp lookout " .. shq(kp) .. " 2>/dev/null || true")
  sys.exec("chmod 640 " .. shq(kp) .. " 2>/dev/null || true")
  return { ok = true, changed = true, path = kp }
end

return M
