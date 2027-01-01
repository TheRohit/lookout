-- lib/lookout/update.lua: is a newer lookout out, and what changed (op=update, `lookout update`).
local T = ...
local U = require "lookout.update"
local CHANGELOG = T.readf(T.ROOT .. "/CHANGELOG.md")
local NOW = 1765000000

-- the changelog's release headings, newest first
local function versions(text)
  local l = {}
  for v in text:gmatch("\n## (%d+%.%d+%.%d+%.?%d*)") do l[#l + 1] = v end
  return l
end

T.test("versions compare as numbers; a package's release number and a v prefix are ignored", function()
  T.eq(U.cmp("0.9.10", "0.9.9"), 1)
  T.eq(U.cmp("0.9.8-r1", "0.9.8"), 0)
  T.eq(U.cmp("v1.0.0", "0.99.99"), 1)
  T.eq(U.cmp("0.9.7", "0.9.8-r2"), -1)
  T.eq(U.cmp("dev", "0.9.8"), nil)
  T.eq(U.cmp("0.9", "0.9.8"), nil)
  T.eq(U.ver("<html>"), nil)
end)

T.test("the real changelog: releases newer than this one, up to the latest, newest first", function()
  local v = versions(CHANGELOG)
  T.ok(#v >= 4, "the changelog has releases")
  local rel, more = U.parse(CHANGELOG, v[4], v[2])
  T.eq(#rel, 2); T.eq(more, 0)
  T.eq(rel[1].version, v[2]); T.eq(rel[2].version, v[3])
  for _, r in ipairs(rel) do
    T.ok(#r.sections > 0, r.version .. " has items")
    local n = 0
    for _, s in ipairs(r.sections) do
      T.ok(s.h ~= "Development", "no Development section")
      for _, it in ipairs(s.items) do n = n + 1; T.ok(#it <= U.CHARS + 3, "item length"); T.eq(it:find("\n"), nil) end
    end
    T.ok(n <= U.ITEMS, "at most ITEMS items")
  end
end)

T.test("caps: releases, items, characters; links become their text", function()
  local b = { "# Changelog", "" }
  for i = 20, 1, -1 do
    b[#b + 1] = "## 1.0." .. i .. ": release " .. i
    b[#b + 1] = ""
    b[#b + 1] = "Intro for " .. i .. "."
    b[#b + 1] = ""
    for j = 1, 15 do b[#b + 1] = "- item " .. j .. " see [the guide](https://x.test/g)" end
    b[#b + 1] = "- a long one " .. ("é"):rep(300)
    b[#b + 1] = "  continued"
    b[#b + 1] = ""
  end
  local rel, more = U.parse(table.concat(b, "\n"), "1.0.0", "1.0.20")
  T.eq(#rel, U.RELEASES); T.eq(more, 20 - U.RELEASES)
  T.eq(rel[1].version, "1.0.20"); T.eq(rel[1].title, "release 20"); T.eq(rel[1].intro, "Intro for 20.")
  T.eq(#rel[1].sections[1].items, U.ITEMS); T.eq(rel[1].more, 16 - U.ITEMS)
  T.eq(rel[1].sections[1].items[1], "item 1 see the guide")
  -- the long item: cut on a character boundary, the continuation line joined
  local rel2 = U.parse("## 2.0.0\n\n- a long one " .. ("é"):rep(300) .. "\n  continued\n", "1.0.0")
  local it = rel2[1].sections[1].items[1]
  T.ok(#it <= U.CHARS + 3); T.match(it, "…$"); T.ok(not it:find("[\192-\255]…$"), "no half character")
  T.eq(U.parse("## 2.0.0\n\n- one\n  two\n", "1.0.0")[1].sections[1].items[1], "one two")
end)

T.test("a section that starts after the item cap is left out whole; its items are counted", function()
  local b = { "## 2.0.0", "", "### First", "" }
  for i = 1, U.ITEMS do b[#b + 1] = "- a" .. i end
  b[#b + 1] = ""; b[#b + 1] = "### Later"; b[#b + 1] = ""; b[#b + 1] = "About it."; b[#b + 1] = ""; b[#b + 1] = "- b1"; b[#b + 1] = "- b2"
  local r = U.parse(table.concat(b, "\n"), "1.0.0")[1]
  T.eq(#r.sections, 1); T.eq(r.sections[1].h, "First"); T.eq(r.more, 2)
end)

T.test("sections: a heading, its paragraph and items; Development and empty ones left out", function()
  local rel = U.parse("## 1.1.0: things\n\nWhat this is.\n\n### Install\n\nAbout installing.\n\n- a\n- b\n\n### Development\n\n- tests\n\n### Empty\n\n## 1.0.0\n- old\n", "1.0.0")
  T.eq(#rel, 1)
  T.same(rel[1].sections, { { h = "Install", p = "About installing.", items = { "a", "b" } } })
  T.eq(rel[1].intro, "What this is.")
end)

-- a fake download site: url -> text
local function site(files, log)
  return function(url) if log then log[#log + 1] = url end; return files[url] end
end
local S, R = "https://s.test", "https://r.test"
local NOTES = "# Changelog\n\n## 0.9.9: next\n\n- new thing\n\n## 0.9.8: this one\n\n- old thing\n"

T.test("check: a newer release and its notes from the site", function()
  local log = {}
  local doc = U.check({ get = site({ [S .. "/latest/VERSION"] = "0.9.9\n", [S .. "/v0.9.9/CHANGELOG.md"] = NOTES }, log), current = "0.9.8-r1", now = NOW, site = S, raw = R })
  T.eq(doc.status, "ok"); T.eq(doc.latest, "0.9.9"); T.eq(doc.checked, NOW); T.eq(doc.tried, NOW)
  T.eq(#doc.notes, 1); T.eq(doc.notes[1].version, "0.9.9"); T.same(doc.notes[1].sections[1].items, { "new thing" })
  T.same(log, { S .. "/latest/VERSION", S .. "/v0.9.9/CHANGELOG.md" })
end)

T.test("check: up to date asks for the version only", function()
  local log = {}
  local doc = U.check({ get = site({ [S .. "/latest/VERSION"] = "0.9.8" }, log), current = "0.9.8", now = NOW, site = S, raw = R })
  T.eq(doc.status, "ok"); T.same(doc.notes, {}); T.eq(#log, 1)
end)

T.test("check: the dist branch when the site does not answer; its notes only for the same release", function()
  local doc = U.check({ get = site({ [R .. "/VERSION"] = "0.9.9", [R .. "/CHANGELOG.md"] = NOTES }), current = "0.9.8", now = NOW, site = S, raw = R })
  T.eq(doc.latest, "0.9.9"); T.eq(#doc.notes, 1)
  -- the site says 0.9.10, the branch still holds 0.9.9: the version shows, the notes don't
  doc = U.check({ get = site({ [S .. "/latest/VERSION"] = "0.9.10", [R .. "/VERSION"] = "0.9.9", [R .. "/CHANGELOG.md"] = NOTES }), current = "0.9.8", now = NOW, site = S, raw = R })
  T.eq(doc.latest, "0.9.10"); T.same(doc.notes, {}); T.eq(doc.notes_missing, true)
end)

T.test("check: a site that does not answer is asked once; the notes then come from the dist branch", function()
  local log = {}
  local doc = U.check({ get = site({ [R .. "/VERSION"] = "0.9.9", [R .. "/CHANGELOG.md"] = NOTES }, log), current = "0.9.8", now = NOW, site = S, raw = R })
  T.eq(doc.latest, "0.9.9"); T.eq(#doc.notes, 1)
  T.same(log, { S .. "/latest/VERSION", R .. "/VERSION", R .. "/CHANGELOG.md" })
end)

T.test("check: what changed in the update this install runs, when the last check had no notes for it", function()
  local prev = { status = "ok", latest = "0.9.9", was = { from = "0.9.7", to = "0.9.9", notes = {} } }
  local doc = U.check({ get = site({ [S .. "/latest/VERSION"] = "0.9.9", [S .. "/v0.9.9/CHANGELOG.md"] = NOTES }), current = "0.9.9-r1", now = NOW, prev = prev, site = S, raw = R })
  T.eq(doc.was.from, "0.9.7"); T.eq(#doc.was.notes, 2); T.eq(doc.was.notes[1].version, "0.9.9")
  -- complete already: kept as it is, no download
  local log = {}
  prev.was.notes = { { version = "0.9.9" } }
  doc = U.check({ get = site({ [S .. "/latest/VERSION"] = "0.9.9" }, log), current = "0.9.9", now = NOW, prev = prev, site = S, raw = R })
  T.eq(#log, 1); T.eq(#doc.was.notes, 1)
end)

T.test("check: a heading for 0.9.90 is not one for 0.9.9", function()
  local doc = U.check({ get = site({ [S .. "/latest/VERSION"] = "0.9.9", [S .. "/v0.9.9/CHANGELOG.md"] = "x\n## 0.9.90\n\n- no\n" }), current = "0.9.8", now = NOW, site = S, raw = R })
  T.eq(doc.notes_missing, true)
end)

T.test("failed: no download program; the last good answer stays", function()
  local d = U.failed({ now = NOW, current = "0.9.8", prev = { latest = "0.9.9", checked = NOW - 9, notes = {} } }, "no_tool")
  T.eq(d.status, "error"); T.eq(d.error, "no_tool"); T.eq(d.tried, NOW); T.eq(d.latest, "0.9.9")
  T.eq(U.due(d, NOW + 600, 0), false); T.eq(U.due(d, NOW + U.RETRY, 0), true)
end)

T.test("command: the package and the Airtel bundle update by the plain command; a standalone install names itself", function()
  T.eq(U.command("/usr/lib/lookout"), U.COMMAND); T.eq(U.command("/usr/lib/lookout/"), U.COMMAND); T.eq(U.command(nil), U.COMMAND)
  T.eq(U.command("/some/vendor/dir", true), U.COMMAND, "a profile whose router the installer finds by itself")
  T.eq(U.command("/opt/lookout"), "curl -fsSL https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | LOOKOUT_KIND=generic sh")
  T.eq(U.command("/mnt/usb/lookout"), "curl -fsSL https://raw.githubusercontent.com/rvcool5/Lookout-Mxv/dist/install.sh | LOOKOUT_KIND=generic LOOKOUT_DIR=/mnt/usb/lookout sh")
  T.eq(U.command("/mnt/my disk;reboot"), U.COMMAND, "never a folder the shell would read as more")
  T.eq(U.view({}, "0.9.8", { base = "/opt/lookout" }).command, U.command("/opt/lookout"))
end)

T.test("check: a captive portal's page or an error page is not a version; the last good answer stays", function()
  local prev = { status = "ok", checked = NOW - 86400, latest = "0.9.9", notes = { { version = "0.9.9", sections = {} } }, more = 0 }
  local doc = U.check({ get = site({ [S .. "/latest/VERSION"] = "<html><body>Sign in</body></html>", [R .. "/VERSION"] = ("x"):rep(200) }), current = "0.9.8", now = NOW, prev = prev, site = S, raw = R })
  T.eq(doc.status, "error"); T.eq(doc.error, "unreachable"); T.eq(doc.tried, NOW)
  T.eq(doc.checked, NOW - 86400); T.eq(doc.latest, "0.9.9"); T.eq(#doc.notes, 1)
  -- a changelog that does not hold the release is not its notes
  doc = U.check({ get = site({ [S .. "/latest/VERSION"] = "0.9.9", [S .. "/v0.9.9/CHANGELOG.md"] = "<html>404</html>" }), current = "0.9.8", now = NOW, site = S, raw = R })
  T.eq(doc.status, "ok"); T.eq(doc.notes_missing, true)
end)

T.test("due: first check after the delay, then every EVERY, an hour after a failure; never on an unset clock", function()
  T.eq(U.due(nil, NOW, NOW + 60), false)
  T.eq(U.due(nil, NOW + 60, NOW + 60), true)
  T.eq(U.due({ tried = NOW, status = "ok" }, NOW + 3600, 0), false)
  T.eq(U.due({ tried = NOW, status = "ok" }, NOW + U.EVERY, 0), true)
  T.eq(U.due({ tried = NOW, status = "ok" }, NOW + U.EVERY - 60, 0), false)
  T.eq(U.EVERY, 21600, "every 6 hours")
  T.eq(U.due({ tried = NOW, status = "error" }, NOW + 3599, 0), false)
  T.eq(U.due({ tried = NOW, status = "error" }, NOW + 3600, 0), true)
  T.eq(U.due({ tried = NOW, status = "ok" }, NOW - 86400 * 30, 0), true, "the clock stepped back")
  T.eq(U.due(nil, 946684800, 0), false, "year 2000: no NTP yet")
  for n = 0, 2000, 37 do local d = U.first_delay(NOW + n); T.ok(d >= U.FIRST_MIN and d <= U.FIRST_MAX) end
  T.ok(U.first_delay(NOW + 1) ~= U.first_delay(NOW + 2), "spread out")
end)

T.test("adopt: after an update the notes of what now runs become what changed", function()
  local doc = { current = "0.9.7", latest = "0.9.9", notes = { { version = "0.9.9" }, { version = "0.9.8" } } }
  local d, changed = U.adopt(doc, "0.9.8-r1")
  T.eq(changed, true); T.eq(d.current, "0.9.8-r1")
  T.eq(d.was.from, "0.9.7"); T.eq(d.was.to, "0.9.8"); T.eq(#d.was.notes, 1); T.eq(d.was.notes[1].version, "0.9.8")
  T.eq(#d.notes, 1); T.eq(d.notes[1].version, "0.9.9")
  T.eq(d.tried, nil, "checked again soon after an update")
  local _, again = U.adopt(d, "0.9.8-r1"); T.eq(again, false)
  T.eq(select(2, U.adopt(nil, "0.9.8")), false)
  T.eq(select(2, U.adopt({ current = "0.9.8" }, "dev")), false)
end)

T.test("view: what the dashboard gets", function()
  local doc = { status = "ok", tried = NOW, checked = NOW, latest = "0.9.9", notes = { { version = "0.9.9", sections = {} } }, more = 2 }
  local v = U.view(doc, "0.9.8-r1", { auto = true })
  T.eq(v.current, "0.9.8"); T.eq(v.newer, true); T.eq(v.latest, "0.9.9"); T.eq(#v.notes, 1); T.eq(v.more, 2)
  T.eq(v.link, U.LINK .. "/tag/v0.9.9"); T.eq(v.command, U.COMMAND); T.eq(v.auto, true); T.eq(v.notes_missing, nil)
  -- updated meanwhile (the collector not restarted yet): nothing newer, no old notes
  v = U.view(doc, "0.9.9")
  T.eq(v.newer, false); T.same(v.notes, {}); T.eq(v.link, U.LINK)
  T.eq(U.view(nil, "0.9.8", { auto = false }).status, "never"); T.eq(U.view(nil, "0.9.8", { auto = false }).auto, false)
  T.eq(U.view(doc, "dev").status, "dev"); T.eq(U.view(doc, nil).current, "dev")
  v = U.view({ status = "error", error = "unreachable", tried = NOW }, "0.9.8")
  T.eq(v.status, "error"); T.eq(v.error, "unreachable"); T.eq(v.latest, nil)
  v = U.view({ status = "ok", latest = "0.9.8", was = { from = "0.9.7", to = "0.9.8", notes = { { version = "0.9.8" } } } }, "0.9.8-r1")
  T.eq(v.was.from, "0.9.7"); T.eq(#v.was.notes, 1)
  T.eq(U.view({ status = "ok", latest = "0.9.9", was = { from = "0.9.7", to = "0.9.8" } }, "0.9.9").was, nil, "an older update's notes")
end)
