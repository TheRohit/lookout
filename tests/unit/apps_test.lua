-- analytics/apps: which app a host name belongs to. Pins the host normalisation (mixed case,
-- root dots, host:port, whole http(s) URLs), the suffix tables themselves (one owner per
-- suffix, bare lower-case names only) and the media-CDN split, which the dashboard mirrors in
-- router/www/model.js (MEDIA_FLOW / NEEDS_MEDIA) for its "using now" card.
local T = ...
local A = require "lookout.analytics.apps"

T.test("apps: norm() takes any host shape down to the bare name", function()
  T.eq(A.norm("www.youtube.com"), "www.youtube.com", "a clean name is returned as it is")
  T.eq(A.norm("WWW.YouTube.COM"), "www.youtube.com", "mixed case")
  T.eq(A.norm("www.youtube.com."), "www.youtube.com", "root dot")
  T.eq(A.norm(".www.youtube.com"), "www.youtube.com", "leading dot")
  T.eq(A.norm("www.youtube.com:443"), "www.youtube.com", "host:port")
  T.eq(A.norm("  www.youtube.com  "), "www.youtube.com", "padding")
  T.eq(A.norm("https://www.youtube.com/watch?v=abc#t=30"), "www.youtube.com", "a whole URL")
  T.eq(A.norm("HTTP://WWW.YouTube.COM.:443/Feed"), "www.youtube.com", "scheme, case, port and dot together")
  T.eq(A.norm("user:pw@tv.apple.com:443"), "tv.apple.com", "userinfo")
  T.eq(A.norm("www.youtube.com:443/watch?x=1"), "www.youtube.com", "port then path, no scheme")
  T.eq(A.norm("www.youtube.com.:443"), "www.youtube.com", "root dot and port")
  T.eq(A.norm("_dmarc.example.com"), "_dmarc.example.com", "an odd but real label is left alone")
  T.eq(A.norm("a_b.example.com"), "a_b.example.com")
  T.eq(A.norm("ws://r1---sn-abc.googlevideo.com:443/stream"), "r1---sn-abc.googlevideo.com")
  T.eq(A.norm("192.168.1.1:53"), "192.168.1.1", "an address with a port is still not a name")
  T.eq(A.norm("2001:db8::1"), nil, "an IPv6 literal is never a host we map")
  T.eq(A.norm("[2001:db8::1]:443"), nil)
  T.eq(A.norm(""), nil)
  T.eq(A.norm("   "), nil)
  T.eq(A.norm(nil), nil)
  T.eq(A.norm(42), nil)
end)

T.test("apps: appof() is not fooled by case, root dots, ports or URLs", function()
  T.eq(A.appof("WWW.YOUTUBE.COM"), "YouTube")
  T.eq(A.appof("Api.Netflix.Net."), "Netflix")
  T.eq(A.appof("tv.apple.com:443"), "Apple TV", "longest suffix still wins after normalising")
  T.eq(A.appof("https://www.hotstar.com/in/shows"), "JioHotstar")
  T.eq(A.appof("Edge1.TB-CDN.PW."), "TorBox")
  for _, bad in ipairs({ "https://example.org./x", "https://other.example#@torbox.app", "https://other.example?name=@torbox.app",
    "https://torbox.app@other.example", "foo..torbox.app", "bad name.torbox.app", "torbox.app:65536",
    "random.gitlab.io", "random.hf.space", "not-torbox.app" }) do
    T.eq(A.appof(bad), nil, bad)
  end
  T.eq(A.appof("10.0.0.1:53"), nil)
end)

T.test("apps: TorBox (debrid) and the hosts it really serves from", function()
  for _, h in ipairs({ "torbox.app", "api.torbox.app", "speedtest.torbox.app", "torbox.cooking",
                       "edge1.tb-cdn.pw", "tb-cdn.io", "store.tb-cdn.io" }) do
    T.eq(A.appof(h), "TorBox", h .. " is TorBox")
  end
  T.eq(A.appof("not-torbox.example"), nil, "a name that merely contains the word is not TorBox")
  T.eq(A.appof("tb-cdn.pw.example.org"), nil, "the suffix must be the end of the name")
  T.eq(A.is_media("edge1.tb-cdn.pw"), "TorBox", "bulk data comes from the CDN")
  T.eq(A.is_media("https://TB-CDN.IO/file/1"), "TorBox", "a URL from a report still counts")
  T.eq(A.is_media("api.torbox.app"), nil, "the API is not bulk media")
  T.eq(A.is_media("torbox.cooking"), nil, "the web app is not bulk media")
  T.ok(A.has_media("TorBox"))
end)

T.test("apps: the popular apps added beside the debrid crowd", function()
  T.eq(A.appof("www.hulu.com"), "Hulu")
  T.eq(A.appof("cws-hulu.huluim.com"), "Hulu")
  T.eq(A.appof("www.hbomax.com"), "Max")
  T.eq(A.appof("www.paramountplus.com"), "Paramount+")
  T.eq(A.appof("www.peacocktv.com"), "Peacock")
  T.eq(A.appof("app.plex.tv"), "Plex")
  T.eq(A.appof("www.sunnxt.com"), "Sun NXT")
  T.eq(A.appof("listen.tidal.com"), "Tidal")
  T.eq(A.appof("api.deezer.com"), "Deezer")
  T.eq(A.appof("gaana.com"), "Gaana")
  T.eq(A.appof("mega.nz"), "MEGA")
  T.eq(A.appof("www.mediafire.com"), "MediaFire")
  T.eq(A.appof("mypikpak.com"), "PikPak")
  T.eq(A.appof("debrid-link.fr"), "Debrid-Link")
  T.eq(A.appof("api.deepseek.com"), "DeepSeek")
  T.eq(A.appof("huggingface.co"), "Hugging Face")
  T.eq(A.appof("gitlab.com"), "GitLab")
  T.eq(A.appof("files.pythonhosted.org"), "PyPI")
  T.eq(A.appof("bsky.app"), "Bluesky")
  T.eq(A.appof("github.com"), "GitHub", "a neighbour in the same table still resolves")
  T.eq(A.appof("unknown.example.net"), nil)
end)

T.test("apps: product subdomains beat broader platforms without claiming shared hosts", function()
  for host, app in pairs({
    ["music.youtube.com"] = "YouTube", ["tv.youtube.com"] = "YouTube TV",
    ["music.amazon.in"] = "Amazon Music", ["mail.yahoo.com"] = "Yahoo Mail",
    ["photos.google.com"] = "Google Photos", ["api.githubcopilot.com"] = "GitHub Copilot",
    ["copilot.microsoft.com"] = "Microsoft Copilot", ["console.aws.amazon.com"] = "AWS Console",
    ["edge.hoichoi.tv"] = "Hoichoi", ["api.fancode.com"] = "FanCode", ["roborock.com"] = "Roborock",
    ["dota2.com"] = "Dota 2", ["groww.in"] = "Groww", ["chat.google.com"] = "Google Chat"
  }) do T.eq(A.appof(host), app, host) end
  for _, host in ipairs({ "project.github.io", "foo.vercel.app", "edge.cloudfront.net", "other.akamaized.net",
    "www.nvidia.com", "cdn.example.com", "fakeopenrouter.ai", "stremio.com.example.org",
    "login.bamgrid.com", "inzoi.krafton.com", "codm.garena.com", "example.visualstudio.com", "other.byteoversea.com" }) do
    T.eq(A.appof(host), nil, host)
  end
  T.ok(A.SYSTEM["Google Photos"] and A.SYSTEM.Tailscale and A.SYSTEM.Roborock)
  T.ok(not A.SYSTEM["YouTube TV"] and not A.SYSTEM.DAZN)
end)

T.test("apps: background() sees through the same shapes", function()
  T.ok(A.background("LOGS.Netflix.com."))
  T.ok(A.background("connect.facebook.net"), "embedded login widget")
  T.ok(A.background("www.googletagmanager.com"))
  T.eq(A.appof("teams.cloud.microsoft"), "Teams", "a more specific product takes priority")
  T.eq(A.appof("loop.cloud.microsoft"), "Microsoft")
  T.ok(A.background("https://a.push.apple.com/3/device"))
  T.ok(A.background("stats.example.com:443"))
  T.eq(A.background("www.netflix.com"), false)
  T.eq(A.background("not-a-host"), false, "a name with no dot is not a background host")
end)

T.test("apps: every suffix has one owner, and is a bare lower-case name", function()
  local owner, dup, names = {}, {}, {}
  for _, a in ipairs(A.APPMAP) do
    T.eq(type(a[1]), "string")
    T.ok(not names[a[1]], "unique app: " .. a[1]); names[a[1]] = true
    T.ok(not a[3] or a[3]:match("^[vagcbs]$"), a[1] .. " has a valid activity class")
    T.ok(#a[2] > 0, a[1] .. " has domains")
    for _, s in ipairs(a[2]) do
      T.eq(s, A.norm(s), a[1] .. ": " .. s .. " is already in the form norm() produces")
      T.ok(s:match("^[a-z0-9][a-z0-9%.%-]*$"), a[1] .. ": " .. s .. " is a bare name")
      T.ok(s:find(".", 1, true), a[1] .. ": " .. s .. " has a dot (a bare TLD would catch everything)")
      T.eq(A.appof(s), a[1], s .. " resolves to its owner")
      T.eq(A.appof("edge." .. s), a[1], s .. " matches whole labels")
      if owner[s] then dup[#dup + 1] = s .. " (" .. owner[s] .. ", " .. a[1] .. ")" end
      owner[s] = owner[s] or a[1]
    end
  end
  T.same(dup, {}, "no suffix is claimed by two apps (the second would silently win)")
end)


T.test("apps: the dashboard's MEDIA_FLOW and NEEDS_MEDIA match this module", function()
  local path = (T.ROOT or ".") .. "/router/www/model.js"
  local f = io.open(path, "r")
  T.ok(f, "router/www/model.js is readable at " .. path)
  local js = f:read("*a"); f:close()

  local need = js:match("const NEEDS_MEDIA = new Set%(%[(.-)%]%)")
  T.ok(need, "model.js still has a NEEDS_MEDIA list")
  local js_need = {}
  for n in need:gmatch("'([^']+)'") do js_need[n] = true end

  local body = js:match("const MEDIA_FLOW = {(.-)\n};")
  T.ok(body, "model.js still has a MEDIA_FLOW table")
  local js_flow = {}
  for line in body:gmatch("[^\n]+") do
    local k = line:match("^%s*'([^']+)'%s*:") or line:match("^%s*([%w_]+)%s*:")
    if k then js_flow[k] = true end
  end

  local lua_media, names = {}, {}
  for app in pairs(A.MEDIA) do lua_media[app] = true; names[#names + 1] = app end
  table.sort(names)
  for _, app in ipairs(names) do
    T.ok(js_flow[app], "model.js MEDIA_FLOW has " .. app)
    T.ok(js_need[app], "model.js NEEDS_MEDIA has " .. app)
    T.ok(A.has_media(app), "has_media(" .. app .. ")")
  end
  for app in pairs(js_flow) do T.ok(lua_media[app], "MEDIA here has " .. app .. " (model.js gates on it)") end
  for app in pairs(js_need) do T.ok(lua_media[app], "MEDIA here has " .. app .. " (NEEDS_MEDIA lists it)") end
end)
