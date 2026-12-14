-- analytics/apps: which app a domain belongs to, and which lookups are background check-ins.
-- Public:
--   APPMAP                 { { app, { domain suffixes }, optional activity class } }
--   appof(domain)          app name or nil (longest suffix wins)
--   is_media(domain)       app name or nil (dedicated media/download CDN suffix)
--   has_media(app)         true when the app splits bulk media onto dedicated CDN domains
--   background(domain)     true for log / telemetry / push host names
--   norm(domain)           the bare host a name stands for: lower case, no scheme / userinfo /
--                          path / query / port / root dot; nil for something that is not a name
--   MEDIA                  { app = { suffixes } } (the map behind is_media; the dashboard's
--                          MEDIA_FLOW in router/www/model.js mirrors it)
--   SYSTEM                 apps that keep connections open in the background (never "time in apps")
local M = {}

-- Match only the host. Strip paths, queries and fragments *before* userinfo so
-- https://other.example/#@torbox.app cannot become TorBox. Never store a URL.
local function norm(dom)
  if type(dom) ~= "string" then return nil end
  local d = dom
  if not d:match("^[a-z0-9_.%-]+$") then
    d = d:gsub("^%s+", ""):gsub("%s+$", ""):lower()
    d = d:gsub("^https?://", ""):gsub("^wss?://", "")
    d = d:match("^[^/?#]*"):gsub("^.*@", "")
    if d:find(":", 1, true) then
      local host, port = d:match("^([^:]+):(%d+)$")
      if not host or tonumber(port) > 65535 then return nil end
      d = host
    end
    if not d:match("^[a-z0-9_.%-]+$") then return nil end
  end
  if d:find("..", 1, true) then return nil end
  if d:sub(-1) == "." then d = d:sub(1, -2) end
  if d:sub(1, 1) == "." then d = d:sub(2) end
  if d == "" or #d > 253 then return nil end
  return d
end

-- apps that keep connections open in the background; they never count as time in apps
M.SYSTEM = { Apple = true, ["App Store"] = true, iCloud = true, Samsung = true, Microsoft = true, Xiaomi = true, Tuya = true,
                      TCL = true, Google = true, ["Google Play"] = true, Speedtest = true, Alexa = true, OneDrive = true, Dropbox = true,
                      ["Google Drive"] = true, Truecaller = true }
-- apps phone home while closed (Netflix pings logs.netflix.com every ~30 s); such lookups
-- shouldn't make an app look "in use"
local function background(dom)
  local d = norm(dom)
  if not d then return false end
  if d == "connect.facebook.net" or d == "googletagmanager.com" or d:match("%.googletagmanager%.com$") then return true end
  local h = d:match("^([^%.]+)%.") or ""
  if h:match("^logs?$") or h:match("^telemetry") or h:match("^metrics") or h:match("^analytics") or h:match("^stats$")
     or h:match("^beacons?%d*$") or h:match("^push$") or h:match("^events?$") or h:match("^crash") or h:match("^diag") then return true end
  return d:find("%.logs?%.") or d:find("%.push%.") or d:find("%.telemetry%.") or d:find("%.metrics%.") or false
end
-- Longest suffix wins: tv.apple.com is Apple TV, plain apple.com is Apple.
-- The optional activity class is video, audio, games, calls, bulk or system (v/a/g/c/b/s).
local APPMAP = {
  -- video and music
  { "YouTube", { "youtube.com", "googlevideo.com", "ytimg.com", "yt3.ggpht.com", "yt4.ggpht.com", "youtubei.googleapis.com", "youtube.googleapis.com", "youtubeeducation.com", "youtube-nocookie.com", "youtu.be" } },
  { "Netflix", { "netflix.com", "netflix.net", "nflximg.com", "nflxvideo.net", "nflximg.net", "nflxso.net", "nflxext.com" } },
  { "Prime Video", { "primevideo.com", "primevideo.amazon.com", "aiv-cdn.net", "aiv-delivery.net", "pv-cdn.net" } },
  { "JioHotstar", { "hotstar.com", "hotstarext.com", "jiocinema.com", "jiohotstar.com", "jiocinema.net" } },
  { "Disney+", { "disneyplus.com", "disney-plus.net", "dssott.com" } },
  { "SonyLIV", { "sonyliv.com" } },
  { "ZEE5", { "zee5.com" } },
  { "Apple TV", { "tv.apple.com", "hls.itunes.apple.com", "play.itunes.apple.com", "uts-api.itunes.apple.com" } },
  { "Twitch", { "twitch.tv", "ttvnw.net", "live-video.net", "jtvnw.net" } },
  { "Crunchyroll", { "crunchyroll.com" } },
  { "Vimeo", { "vimeo.com", "vimeocdn.com" } },
  { "Hulu", { "hulu.com", "huluim.com" } },
  { "Max", { "hbomax.com", "hbomaxcdn.com", "max.com" } },
  { "Paramount+", { "paramountplus.com", "pplusstatic.com" } },
  { "Peacock", { "peacocktv.com" } },
  { "Plex", { "plex.tv", "plex.direct" } },
  { "Sun NXT", { "sunnxt.com" } },
  -- The two media suffixes are also used in the collector's measured-flow regression.
  -- Don't infer ownership from the spelling of any additional tb-cdn.* host.
  { "TorBox", { "torbox.app", "torbox.cooking", "tb-cdn.pw", "tb-cdn.io" } },
  { "Real-Debrid", { "real-debrid.com", "rdeb.io" } },
  { "AllDebrid", { "alldebrid.com", "alldebrid.fr" } },
  { "Premiumize", { "premiumize.me", "energycdn.com" } },
  { "Spotify", { "spotify.com", "spotify.link", "spoti.fi", "scdn.co", "spotifycdn.com", "spotifycdn.net" } },
  { "Apple Music", { "music.apple.com", "aod.itunes.apple.com", "aod-ssl.itunes.apple.com", "audio-ssl.itunes.apple.com", "mvod.itunes.apple.com" } },
  { "JioSaavn", { "jiosaavn.com", "saavn.com", "saavncdn.com" } },
  { "SoundCloud", { "soundcloud.com", "sndcdn.com" } },
  { "Tidal", { "tidal.com", "tidalhifi.com" } },
  { "Deezer", { "deezer.com", "dzcdn.net" } },
  { "Gaana", { "gaana.com" } },
  -- downloads and cloud storage
  { "MEGA", { "mega.nz", "mega.io", "mega.co.nz" }, "s" },
  { "MediaFire", { "mediafire.com" } },
  { "PikPak", { "mypikpak.com" } },
  { "Debrid-Link", { "debrid-link.com", "debrid-link.fr" } },
  -- social and chat
  { "Instagram", { "instagram.com", "cdninstagram.com", "instagr.am" } },
  { "WhatsApp", { "whatsapp.net", "whatsapp.com", "wa.me" } },
  { "Facebook", { "facebook.com", "fbcdn.net", "facebook.net", "fb.com" } },
  { "Messenger", { "messenger.com" } },
  { "Threads", { "threads.net", "threads.com" } },
  { "Bluesky", { "bsky.app", "bsky.social", "bsky.network" } },
  { "X", { "twitter.com", "x.com", "twimg.com", "t.co" } },
  { "Snapchat", { "snapchat.com", "snap.com", "sc-cdn.net", "snap-dev.net" } },
  { "TikTok", { "tiktok.com", "tiktokcdn.com", "tiktokv.com", "tiktokcdn-us.com" } },
  { "Telegram", { "telegram.org", "telegram.me", "telegram-cdn.org", "t.me" } },
  { "Signal", { "signal.org", "whispersystems.org" } },
  { "Discord", { "discord.gg", "discord.com", "discordapp.com", "discordapp.net", "discord.media" } },
  { "Reddit", { "reddit.com", "redditspace.com", "redd.it", "redditmedia.com", "redditstatic.com" } },
  { "Pinterest", { "pinterest.com", "pinimg.com" } },
  { "LinkedIn", { "linkedin.com", "licdn.com" } },
  { "Quora", { "quora.com", "quoracdn.net" } },
  { "Truecaller", { "truecaller.com" } },
  { "Wikipedia", { "wikipedia.org", "wikimedia.org" } },
  -- work and dev
  { "GitHub", { "github.com", "githubusercontent.com", "githubassets.com" } },
  { "Claude", { "anthropic.com", "claude.ai", "claude.com", "claudeusercontent.com" } },
  { "ChatGPT", { "openai.com", "chatgpt.com", "oaistatic.com", "oaiusercontent.com" } },
  { "Gemini", { "gemini.google.com", "bard.google.com" } },
  { "Perplexity", { "perplexity.ai" } },
  { "DeepSeek", { "deepseek.com" } },
  { "Hugging Face", { "huggingface.co", "hf.co" } },
  { "GitLab", { "gitlab.com" } },
  { "PyPI", { "pypi.org", "pythonhosted.org" } },
  { "T3 Code", { "t3.codes", "t3coderelay.com" } },
  { "Cursor", { "cursor.sh", "cursor.com", "cursorapi.com" } },
  { "VS Code", { "vscode.dev", "vscode-cdn.net", "code.visualstudio.com", "vscode-unpkg.net" } },
  { "npm", { "npmjs.org", "npmjs.com" } },
  { "Docker", { "docker.com", "docker.io" } },
  { "Vercel", { "vercel.com" } },
  { "Slack", { "slack.com", "slack-edge.com", "slack-msgs.com", "slack-imgs.com", "slackb.com" } },
  { "Teams", { "teams.microsoft.com", "teams.live.com", "teams.cloud.microsoft" } },
  { "Outlook", { "outlook.com", "outlook.office.com", "outlook.office365.com", "outlook.live.com" } },
  { "OneDrive", { "onedrive.com", "onedrive.live.com", "1drv.com", "1drv.ms" } },
  { "Zoom", { "zoom.us", "zoom.com", "zoomcdn.net" } },
  { "Google Meet", { "meet.google.com", "meet.googleapis.com" } },
  { "Gmail", { "mail.google.com", "gmail.com", "gmail.googleapis.com", "googlemail.com" } },
  { "Google Drive", { "drive.google.com", "docs.google.com", "drive.usercontent.google.com", "drive.googleapis.com", "docs.googleapis.com", "sheets.googleapis.com", "slides.googleapis.com", "forms.gle" } },
  { "Google Maps", { "maps.google.com", "maps.googleapis.com", "maps.gstatic.com" } },
  { "Google Play", { "play.google.com", "play.googleapis.com", "play-fe.googleapis.com", "play-lh.googleusercontent.com" } },
  { "Dropbox", { "dropbox.com", "dropboxapi.com", "dropboxusercontent.com" } },
  { "Notion", { "notion.so", "notion.com", "notion-static.com", "notionusercontent.com" } },
  { "Figma", { "figma.com", "figmausercontent.com" } },
  { "Linear", { "linear.app" } },
  { "Atlassian", { "atlassian.com", "atlassian.net", "jira.com" } },
  { "Grammarly", { "grammarly.com", "grammarly.io" } },
  { "Duolingo", { "duolingo.com" } },
  -- gaming
  { "Steam", { "steamcontent.com", "steampipe.akamaized.net", "steampowered.com", "steamstatic.com", "steamserver.net", "steamcommunity.com", "steam-chat.com", "steamgames.com", "steamusercontent.com" } },
  { "PlayStation", { "playstation.net", "playstation.com", "sonyentertainmentnetwork.com" } },
  { "Xbox", { "xboxlive.com", "xbox.com" } },
  { "Epic Games", { "epicgames.com", "unrealengine.com", "epicgames.dev" } },
  { "Riot Games", { "riotgames.com", "riotcdn.net", "leagueoflegends.com", "playvalorant.com", "pvp.net" } },
  { "BGMI", { "battlegroundsmobileindia.com", "pubgmobile.com" } },
  { "Free Fire", { "freefiremobile.com", "ff.garena.com" } },
  { "Call of Duty", { "callofduty.com", "activision.com", "demonware.net" } },
  { "Battle.net", { "battle.net", "blizzard.com" } },
  { "EA", { "ea.com", "origin.com" } },
  { "Roblox", { "roblox.com", "rbxcdn.com" } },
  { "Minecraft", { "minecraft.net", "mojang.com", "minecraftservices.com" } },
  { "Ubisoft", { "ubisoft.com", "ubi.com" } },
  { "Nintendo", { "nintendo.net", "nintendo.com" } },
  { "Supercell", { "supercell.com", "supercell.net", "clashofclans.com", "clashroyale.com", "brawlstars.com" } },
  { "GeForce NOW", { "geforcenow.com", "nvidiagrid.net" } },
  -- shopping, food, payments, rides
  { "Amazon", { "amazon.in", "amazon.com", "media-amazon.com", "ssl-images-amazon.com" } },
  { "Flipkart", { "flipkart.com", "flixcart.com", "fkrt.it" } },
  { "Myntra", { "myntra.com", "myntassets.com" } },
  { "Swiggy", { "swiggy.com", "swiggy.in" } },
  { "Zomato", { "zomato.com", "zmtcdn.com" } },
  { "Blinkit", { "blinkit.com", "grofers.com" } },
  { "Zepto", { "zeptonow.com", "zepto.com" } },
  { "PhonePe", { "phonepe.com" } },
  { "Paytm", { "paytm.com", "paytm.in" } },
  { "Google Pay", { "pay.google.com" } },
  { "Uber", { "uber.com", "ubercdn.net" } },
  { "Ola", { "olacabs.com" } },
  -- devices and platforms
  { "Apple", { "apple.com", "mzstatic.com", "apple-dns.net", "aaplimg.com", "cdn-apple.com", "itunes.apple.com" } },
  { "App Store", { "apps.apple.com", "iosapps.itunes.apple.com", "osxapps.itunes.apple.com" } },
  { "iCloud", { "icloud.com", "icloud-content.com", "apple-cloudkit.com", "icloud.net", "icloud.com.cn" } },
  { "Alexa", { "alexa.amazon.com", "alexa.amazon.in", "amazonalexa.com" } },
  { "Samsung", { "samsung.com", "samsungcloud.com", "samsungapps.com", "samsungosp.com" } },
  { "Microsoft", { "microsoft.com", "cloud.microsoft", "windows.com", "windowsupdate.com", "live.com", "office.com", "office.net", "msftconnecttest.com", "bing.com", "msn.com", "azure.com", "skype.com", "microsoftonline.com" } },
  { "Xiaomi", { "mi.com", "xiaomi.com", "miui.com", "xiaomi.net" } },
  { "Tuya", { "tuya.com", "tuyaeu.com", "tuyain.com", "tuyaus.com", "tuyacn.com" } },
  { "TCL", { "leiniao.com", "tcllauncher.com", "cedock.com" } },
  { "Speedtest", { "speedtest.net", "ookla.com", "fast.com" } },
  { "Google", { "google.com", "gstatic.com", "googleapis.com", "gvt1.com", "gvt2.com", "googleusercontent.com", "google.co.in", "google.co.uk", "google.ca", "google.de", "google.com.au", "google.fr", "google.co.jp", "googletagmanager.com" } },
  -- Streaming, live TV and sports
  -- Music uses the same API and media hosts as YouTube. Keep those sessions together.
  { "YouTube TV", { "tv.youtube.com" }, "v" },
  { "YouTube Kids", { "youtubekids.com" }, "v" },
  { "Stremio", { "stremio.com", "strem.io" }, "v" },
  { "Kodi", { "kodi.tv" } },
  { "Jellyfin", { "jellyfin.org" } },
  { "Emby", { "emby.media" } },
  { "MUBI", { "mubi.com" }, "v" },
  { "Dailymotion", { "dailymotion.com", "dai.ly", "dmcdn.net" }, "v" },
  { "Tubi", { "tubitv.com" }, "v" },
  { "Pluto TV", { "pluto.tv" }, "v" },
  { "Channel 4", { "channel4.com" }, "v" },
  { "NOW TV", { "nowtv.com" }, "v" },
  { "Discovery+", { "discoveryplus.com", "discoveryplus.in" }, "v" },
  { "BritBox", { "britbox.com" }, "v" },
  { "Viki", { "viki.com", "viki.io" }, "v" },
  { "iQIYI", { "iq.com", "iqiyi.com" }, "v" },
  { "Bilibili", { "bilibili.com", "bilibili.tv", "bilivideo.com", "hdslb.com" }, "v" },
  { "Nebula", { "nebula.tv" }, "v" },
  { "Rumble", { "rumble.com" }, "v" },
  { "Kick", { "kick.com" }, "v" },
  { "DAZN", { "dazn.com", "daznservices.com" }, "v" },
  { "ESPN", { "espn.com", "espn.in", "espncdn.com" }, "v" },
  { "ESPNcricinfo", { "espncricinfo.com", "espncricinfo.net" } },
  { "Cricbuzz", { "cricbuzz.com" } },
  { "F1 TV", { "f1tv.formula1.com" }, "v" },
  { "NBA", { "nba.com" }, "v" },
  { "MLB", { "mlb.com" }, "v" },
  { "NFL", { "nfl.com" }, "v" },
  { "FanCode", { "fancode.com" }, "v" },
  { "aha", { "aha.video" }, "v" },
  { "Hoichoi", { "hoichoi.tv" }, "v" },
  { "JioTV", { "jiotv.com" }, "v" },
  { "YuppTV", { "yupptv.com" }, "v" },
  { "ManoramaMAX", { "manoramamax.com" }, "v" },
  -- Music, radio, books and podcasts
  { "Amazon Music", { "music.amazon.com", "music.amazon.in", "music.amazon.co.uk", "music.amazon.de", "music.amazon.co.jp", "music.amazon.ca", "music.amazon.com.au" }, "a" },
  { "Apple Podcasts", { "podcasts.apple.com" }, "a" },
  { "Audible", { "audible.com", "audible.in", "audible.co.uk", "audible.de", "audible.ca", "audible.com.au" }, "a" },
  { "Bandcamp", { "bandcamp.com", "bcbits.com" }, "a" },
  { "Last.fm", { "last.fm" }, "a" },
  { "TuneIn", { "tunein.com" }, "a" },
  { "iHeartRadio", { "iheart.com", "iheartradio.com" }, "a" },
  { "Pandora", { "pandora.com" }, "a" },
  { "Mixcloud", { "mixcloud.com", "mixcloud.co" }, "a" },
  { "Qobuz", { "qobuz.com" }, "a" },
  { "Shazam", { "shazam.com" }, "a" },
  { "Pocket Casts", { "pocketcasts.com" }, "a" },
  { "Audiomack", { "audiomack.com" }, "a" },
  { "Kuku FM", { "kukufm.com" }, "a" },
  { "Goodreads", { "goodreads.com" } },
  { "Kindle", { "read.amazon.com", "read.amazon.in", "kindle.amazon.com" } },
  { "Wattpad", { "wattpad.com" } },
  { "Webtoon", { "webtoons.com" } },
  -- Messaging, communities and publishing
  { "Google Chat", { "chat.google.com", "chat.googleapis.com" } },
  { "Google Messages", { "messages.google.com" } },
  { "Google Voice", { "voice.google.com" } },
  { "WeChat", { "wechat.com", "weixin.qq.com", "wechatapp.com" } },
  { "LINE", { "line.me", "line-apps.com", "line-scdn.net" } },
  { "Viber", { "viber.com" } },
  { "KakaoTalk", { "kakaotalk.com", "talk.kakao.com" } },
  { "Element", { "app.element.io", "element.io" } },
  { "Mastodon", { "mastodon.social", "mastodon.online" } },
  { "Tumblr", { "tumblr.com" } },
  { "Medium", { "medium.com" } },
  { "Substack", { "substack.com", "substackcdn.com" } },
  { "Patreon", { "patreon.com", "patreonusercontent.com" } },
  { "ShareChat", { "sharechat.com" } },
  { "Moj", { "mojapp.in" } },
  { "BeReal", { "bereal.com", "bere.al" } },
  { "Nextdoor", { "nextdoor.com" } },
  { "Meetup", { "meetup.com" } },
  { "Strava", { "strava.com" } },
  { "Garmin Connect", { "connect.garmin.com", "connectapi.garmin.com" } },
  { "Fitbit", { "fitbit.com" } },
  { "Tinder", { "tinder.com", "gotinder.com" } },
  { "Bumble", { "bumble.com" } },
  { "Hinge", { "hinge.co" } },
  { "Imgur", { "imgur.com" } },
  { "Flickr", { "flickr.com", "staticflickr.com" } },
  { "Unsplash", { "unsplash.com" } },
  { "GIPHY", { "giphy.com" } },
  { "Tenor", { "tenor.com", "tenor.googleapis.com" } },
  -- Productivity, meetings and design
  { "Google Calendar", { "calendar.google.com", "calendar.googleapis.com" } },
  { "Google Photos", { "photos.google.com", "photoslibrary.googleapis.com" }, "s" },
  { "Google Keep", { "keep.google.com", "keep.googleapis.com" } },
  { "Google Translate", { "translate.google.com", "translate.googleapis.com", "translate.google.co.in" } },
  { "Google News", { "news.google.com", "news.google.co.in" } },
  { "Google Classroom", { "classroom.google.com", "classroom.googleapis.com" } },
  { "Google Earth", { "earth.google.com" } },
  { "Google Colab", { "colab.research.google.com" } },
  { "Google Scholar", { "scholar.google.com", "scholar.google.co.in" } },
  { "Microsoft 365", { "microsoft365.com", "office.live.com" } },
  { "OneNote", { "onenote.com", "onenote.live.com" } },
  { "SharePoint", { "sharepoint.com" } },
  { "Microsoft To Do", { "to-do.live.com", "todo.microsoft.com" } },
  { "Proton Mail", { "mail.proton.me", "protonmail.com", "protonmail.ch" } },
  { "Yahoo Mail", { "mail.yahoo.com" } },
  { "Zoho Mail", { "mail.zoho.com", "mail.zoho.in", "mail.zoho.eu" } },
  { "Webex", { "webex.com" }, "c" },
  { "Jitsi Meet", { "meet.jit.si" }, "c" },
  { "Whereby", { "whereby.com" }, "c" },
  { "GoTo Meeting", { "gotomeeting.com" }, "c" },
  { "Calendly", { "calendly.com" } },
  { "Trello", { "trello.com", "trello.services.atlassian.com" } },
  { "Asana", { "asana.com" } },
  { "ClickUp", { "clickup.com" } },
  { "monday.com", { "monday.com" } },
  { "Todoist", { "todoist.com" } },
  { "Airtable", { "airtable.com", "airtableusercontent.com" } },
  { "Miro", { "miro.com" } },
  { "Basecamp", { "basecamp.com", "basecampapi.com" } },
  { "Evernote", { "evernote.com" } },
  { "Obsidian", { "obsidian.md" } },
  { "Canva", { "canva.com", "canva.me" } },
  { "Google AI Studio", { "aistudio.google.com" } },
  { "Adobe Express", { "express.adobe.com" } },
  { "Behance", { "behance.net" } },
  { "Dribbble", { "dribbble.com" } },
  { "Sketch", { "sketch.com" } },
  { "Loom", { "loom.com", "loomcdn.com" } },
  { "DocuSign", { "docusign.com", "docusign.net" } },
  { "Dropbox Sign", { "hellosign.com", "sign.dropbox.com" } },
  { "Typeform", { "typeform.com" } },
  { "SurveyMonkey", { "surveymonkey.com" } },
  { "HubSpot", { "hubspot.com" } },
  { "Salesforce", { "salesforce.com" } },
  { "Zendesk", { "zendesk.com" } },
  { "Freshdesk", { "freshdesk.com" } },
  -- AI tools and software development
  { "Microsoft Copilot", { "copilot.microsoft.com", "copilot.cloud.microsoft" } },
  { "GitHub Copilot", { "githubcopilot.com", "copilot.github.com" } },
  { "NotebookLM", { "notebooklm.google.com", "notebooklm.google" } },
  { "Grok", { "grok.com", "grok.x.com", "x.ai" } },
  { "Mistral", { "mistral.ai" } },
  { "OpenRouter", { "openrouter.ai" } },
  { "Groq", { "groq.com" } },
  { "Meta AI", { "meta.ai" } },
  { "Poe", { "poe.com" } },
  { "Midjourney", { "midjourney.com" } },
  { "Runway", { "runwayml.com" } },
  { "Leonardo AI", { "leonardo.ai" } },
  { "ElevenLabs", { "elevenlabs.io" } },
  { "Suno", { "suno.com", "suno.ai" } },
  { "Ollama", { "ollama.com", "ollama.ai" } },
  { "Replicate", { "replicate.com" } },
  { "Cohere", { "cohere.com", "cohere.ai" } },
  { "Kimi", { "kimi.com", "kimi.moonshot.cn" } },
  { "Qwen", { "qwen.ai" } },
  { "Replit", { "replit.com" } },
  { "CodePen", { "codepen.io" } },
  { "CodeSandbox", { "codesandbox.io" } },
  { "Stack Overflow", { "stackoverflow.com", "stackoverflow.co" } },
  { "Stack Exchange", { "stackexchange.com" } },
  { "Hacker News", { "news.ycombinator.com" } },
  { "Bitbucket", { "bitbucket.org", "bitbucket.com" } },
  { "SourceForge", { "sourceforge.net" }, "b" },
  { "Codeberg", { "codeberg.org" } },
  { "Postman", { "postman.com", "getpostman.com" } },
  { "JetBrains", { "jetbrains.com", "jetbrains.net" } },
  { "Android Developers", { "developer.android.com" } },
  { "Apple Developer", { "developer.apple.com" } },
  { "AWS Console", { "console.aws.amazon.com" } },
  { "Google Cloud Console", { "console.cloud.google.com" } },
  { "Azure Portal", { "portal.azure.com" } },
  { "Supabase", { "supabase.com" } },
  { "Firebase Console", { "console.firebase.google.com" } },
  { "DigitalOcean", { "cloud.digitalocean.com" } },
  { "Homebrew", { "brew.sh" }, "b" },
  { "Rust", { "rust-lang.org", "crates.io" }, "b" },
  { "Go", { "go.dev", "golang.org" }, "b" },
  { "RubyGems", { "rubygems.org" }, "b" },
  { "Maven Central", { "repo.maven.apache.org", "repo1.maven.org", "search.maven.org" }, "b" },
  { "NuGet", { "nuget.org" }, "b" },
  { "Yarn", { "yarnpkg.com" }, "b" },
  { "Packagist", { "packagist.org" }, "b" },
  { "Anaconda", { "anaconda.com", "anaconda.org" }, "b" },
  { "Flathub", { "flathub.org" }, "b" },
  { "Snapcraft", { "snapcraft.io" }, "b" },
  { "Debian", { "debian.org" }, "b" },
  { "Ubuntu", { "ubuntu.com" }, "b" },
  -- Games
  { "GOG", { "gog.com", "gog-statics.com" }, "g" },
  { "itch.io", { "itch.io", "itch.zone" }, "g" },
  { "Rockstar Games", { "rockstargames.com" }, "g" },
  { "Fortnite", { "fortnite.com" }, "g" },
  { "Genshin Impact", { "genshin.hoyoverse.com", "genshin.mihoyo.com" }, "g" },
  { "HoYoverse", { "hoyoverse.com", "hoyolab.com", "mihoyo.com" }, "g" },
  { "Pokémon GO", { "pokemongolive.com", "pgorelease.nianticlabs.com" }, "g" },
  { "Pokémon", { "pokemon.com", "pokemon.co.jp" }, "g" },
  { "World of Warcraft", { "worldofwarcraft.com", "worldofwarcraft.blizzard.com" }, "g" },
  { "Overwatch", { "overwatch.blizzard.com", "playoverwatch.com" }, "g" },
  { "Dota 2", { "dota2.com" }, "g" },
  { "Counter-Strike", { "counter-strike.net" }, "g" },
  { "Chess.com", { "chess.com", "chesscomfiles.com" }, "g" },
  { "Lichess", { "lichess.org", "lichess1.org" }, "g" },
  { "FACEIT", { "faceit.com" }, "g" },
  { "Warframe", { "warframe.com" }, "g" },
  { "War Thunder", { "warthunder.com" }, "g" },
  { "RuneScape", { "runescape.com" }, "g" },
  { "Minecraft Education", { "education.minecraft.net" }, "g" },
  -- Shopping, travel, payments and delivery
  { "Meesho", { "meesho.com" } },
  { "AJIO", { "ajio.com" } },
  { "Nykaa", { "nykaa.com", "nykaacdn.com" } },
  { "Tata CLiQ", { "tatacliq.com" } },
  { "Croma", { "croma.com" } },
  { "Reliance Digital", { "reliancedigital.in" } },
  { "JioMart", { "jiomart.com" } },
  { "BigBasket", { "bigbasket.com", "bbassets.com" } },
  { "FirstCry", { "firstcry.com" } },
  { "BookMyShow", { "bookmyshow.com", "bmscdn.com" } },
  { "District", { "district.in" } },
  { "Rapido", { "rapido.bike" } },
  { "Urban Company", { "urbancompany.com" } },
  { "MakeMyTrip", { "makemytrip.com", "mmtcdn.com" } },
  { "Goibibo", { "goibibo.com" } },
  { "redBus", { "redbus.in", "redbus.com" } },
  { "ixigo", { "ixigo.com" } },
  { "IndiGo", { "goindigo.in" } },
  { "Air India", { "airindia.com" } },
  { "CRED", { "cred.club" } },
  { "Groww", { "groww.in" } },
  { "Zerodha", { "zerodha.com", "kite.trade" } },
  { "Upstox", { "upstox.com" } },
  { "Razorpay", { "razorpay.com" }, "s" },
  { "PayPal", { "paypal.com", "paypalobjects.com" }, "s" },
  { "Stripe", { "stripe.com" }, "s" },
  { "Wise", { "wise.com", "transferwise.com" } },
  { "Revolut", { "revolut.com" } },
  { "eBay", { "ebay.com", "ebay.co.uk", "ebay.in", "ebayimg.com" } },
  { "Etsy", { "etsy.com", "etsystatic.com" } },
  { "AliExpress", { "aliexpress.com", "aliexpress.us" } },
  { "Temu", { "temu.com" } },
  { "SHEIN", { "shein.com" } },
  { "Walmart", { "walmart.com", "walmartimages.com" } },
  { "Target", { "target.com" } },
  { "Best Buy", { "bestbuy.com", "bestbuy.ca" } },
  { "Shopee", { "shopee.com", "shopee.sg", "shopee.com.my", "shopee.co.id" } },
  { "DoorDash", { "doordash.com" } },
  { "Uber Eats", { "ubereats.com", "eats.uber.com" } },
  { "Instacart", { "instacart.com" } },
  { "Deliveroo", { "deliveroo.co.uk", "deliveroo.com" } },
  { "Airbnb", { "airbnb.com", "airbnb.co.in", "airbnb.co.uk", "muscache.com" } },
  { "Booking.com", { "booking.com", "bstatic.com" } },
  { "Expedia", { "expedia.com", "expedia.co.in" } },
  { "Tripadvisor", { "tripadvisor.com", "tripadvisor.in" } },
  { "Skyscanner", { "skyscanner.net", "skyscanner.com", "skyscanner.co.in" } },
  { "Waze", { "waze.com" } },
  { "Lyft", { "lyft.com" } },
  -- Learning, news and search
  { "Khan Academy", { "khanacademy.org", "kastatic.org", "kasandbox.org" } },
  { "Coursera", { "coursera.org", "coursera-apps.org" } },
  { "Udemy", { "udemy.com", "udemycdn.com" } },
  { "edX", { "edx.org" } },
  { "Skillshare", { "skillshare.com" } },
  { "Udacity", { "udacity.com" } },
  { "Quizlet", { "quizlet.com" } },
  { "Brilliant", { "brilliant.org" } },
  { "LeetCode", { "leetcode.com", "leetcode.cn" } },
  { "HackerRank", { "hackerrank.com" } },
  { "GeeksforGeeks", { "geeksforgeeks.org" } },
  { "freeCodeCamp", { "freecodecamp.org" } },
  { "Codecademy", { "codecademy.com" } },
  { "W3Schools", { "w3schools.com" } },
  { "Unacademy", { "unacademy.com" } },
  { "Physics Wallah", { "pw.live" } },
  { "Vedantu", { "vedantu.com" } },
  { "DuckDuckGo", { "duckduckgo.com", "duck.com" } },
  { "Brave Search", { "search.brave.com" } },
  { "Yahoo", { "yahoo.com" } },
  { "BBC", { "bbc.com", "bbc.co.uk", "bbci.co.uk" } },
  { "Reuters", { "reuters.com" } },
  { "CNN", { "cnn.com" } },
  { "The Guardian", { "theguardian.com", "guim.co.uk" } },
  { "The New York Times", { "nytimes.com", "nyt.com" } },
  { "The Verge", { "theverge.com" } },
  { "TechCrunch", { "techcrunch.com" } },
  { "Wired", { "wired.com" } },
  { "NDTV", { "ndtv.com", "ndtvimg.com" } },
  { "The Hindu", { "thehindu.com" } },
  { "Times of India", { "timesofindia.indiatimes.com" } },
  { "Economic Times", { "economictimes.indiatimes.com" } },
  { "Indian Express", { "indianexpress.com" } },
  { "Hindustan Times", { "hindustantimes.com" } },
  -- Cloud storage, remote access and smart home
  { "Box", { "box.com", "box.net" }, "s" },
  { "Proton Drive", { "drive.proton.me" }, "s" },
  { "pCloud", { "pcloud.com", "pcloud.link" }, "s" },
  { "Backblaze", { "backblaze.com" }, "s" },
  { "Syncthing", { "syncthing.net" }, "s" },
  { "WeTransfer", { "wetransfer.com", "we.tl" }, "b" },
  { "Tailscale", { "tailscale.com", "tailscale.io" }, "s" },
  { "ZeroTier", { "zerotier.com" }, "s" },
  { "TeamViewer", { "teamviewer.com" } },
  { "AnyDesk", { "anydesk.com" } },
  { "Chrome Remote Desktop", { "remotedesktop.google.com" } },
  { "NordVPN", { "nordvpn.com", "nordaccount.com" }, "s" },
  { "Proton VPN", { "protonvpn.com", "protonvpn.net" }, "s" },
  { "Mullvad", { "mullvad.net" }, "s" },
  { "Surfshark", { "surfshark.com" }, "s" },
  { "ExpressVPN", { "expressvpn.com" }, "s" },
  { "Bitwarden", { "bitwarden.com", "bitwarden.eu" }, "s" },
  { "1Password", { "1password.com", "1password.eu", "1password.ca" }, "s" },
  { "LastPass", { "lastpass.com" }, "s" },
  { "Home Assistant", { "home-assistant.io", "nabucasa.com" }, "s" },
  { "Google Home", { "home.google.com", "homegraph.googleapis.com" }, "s" },
  { "Nest", { "nest.com", "dropcam.com" }, "s" },
  { "Ring", { "ring.com" }, "s" },
  { "Arlo", { "arlo.com" }, "s" },
  { "Wyze", { "wyze.com" }, "s" },
  { "Philips Hue", { "meethue.com", "philips-hue.com" }, "s" },
  { "Roborock", { "roborock.com" }, "s" },
  { "Sonos", { "sonos.com" }, "s" },
  { "Roku", { "roku.com" }, "s" },
  { "SmartThings", { "smartthings.com" }, "s" },
  { "TP-Link", { "tplinkcloud.com", "tplinkra.com", "tp-link.com" }, "s" },
  { "UniFi", { "unifi.ui.com" }, "s" },
  { "Synology", { "synology.com", "quickconnect.to" }, "s" },
  { "QNAP", { "qnap.com", "myqnapcloud.com" }, "s" },
}
local SUFFIX = {}
for _, a in ipairs(APPMAP) do
  for _, s in ipairs(a[2]) do SUFFIX[s] = a[1] end
  if a[3] == "s" then M.SYSTEM[a[1]] = true end  -- sync, infrastructure and background services
end
local function lookup(tbl, dom)
  local d = dom
  while d do
    if tbl[d] then return tbl[d] end
    d = d:match("^[^%.]+%.(.+)$")
  end
  return nil
end
local function appof(dom)
  local d = norm(dom)
  if not d then return nil end
  return lookup(SUFFIX, d)
end
-- apps that deliver bulk video/audio/game data from dedicated CDN domains while keeping
-- idle control/API sockets open on their main domains in the background
local MEDIA = {
  Netflix = { "nflxvideo.net" },
  YouTube = { "googlevideo.com" },
  ["Prime Video"] = { "aiv-cdn.net", "aiv-delivery.net", "pv-cdn.net" },
  ["Disney+"] = { "dssott.com" },
  ["Apple TV"] = { "hls.itunes.apple.com", "tv.apple.com" },
  Twitch = { "ttvnw.net", "live-video.net" },
  Vimeo = { "vimeocdn.com" },
  ["Apple Music"] = { "aod.itunes.apple.com", "aod-ssl.itunes.apple.com", "audio-ssl.itunes.apple.com", "mvod.itunes.apple.com" },
  Steam = { "steamcontent.com", "steampipe.akamaized.net" },
  TorBox = { "tb-cdn.pw", "tb-cdn.io" },
}
local MEDIA_SUFFIX, HAS_MEDIA = {}, {}
for app, list in pairs(MEDIA) do
  HAS_MEDIA[app] = true
  for _, s in ipairs(list) do MEDIA_SUFFIX[s] = app end
end
local function is_media(dom)
  local d = norm(dom)
  if not d then return nil end
  local app = lookup(MEDIA_SUFFIX, d)
  -- googlevideo.com carries non-video TV telemetry (e.g. eligibility-panelresearch.googlevideo.com);
  -- real YouTube video edge nodes start with r<digits> or rr<digits>
  if app == "YouTube" and not d:match("^r+%d") then return nil end
  -- tv.apple.com hosts both UI/catalog and video edges (vod-*.tv.apple.com, hls-*.tv.apple.com)
  if app == "Apple TV" and d:match("%.tv%.apple%.com$") and not d:match("^vod[%-%.]") and not d:match("^hls[%-%.]") then return nil end
  if app == "Apple TV" and d == "tv.apple.com" then return nil end
  return app
end
local function has_media(app) return HAS_MEDIA[app] == true end
M.APPMAP, M.appof, M.background, M.is_media, M.has_media, M.norm, M.MEDIA =
  APPMAP, appof, background, is_media, has_media, norm, MEDIA

return M
