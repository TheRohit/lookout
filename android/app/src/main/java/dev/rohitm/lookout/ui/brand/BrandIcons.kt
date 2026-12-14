package dev.rohitm.lookout.ui.brand

import androidx.annotation.DrawableRes
import dev.rohitm.lookout.R

/** Brand marks embedded from the lookout web UI (Simple Icons, CC0). */
object BrandIcons {
    private val byName: Map<String, Int> = mapOf(
        "Airtel" to R.drawable.brand_airtel,
        "Akamai" to R.drawable.brand_akamai,
        "Alibaba" to R.drawable.brand_alibaba,
        "android" to R.drawable.brand_android,
        "App Store" to R.drawable.brand_app_store,
        "Apple" to R.drawable.brand_apple,
        "Apple Music" to R.drawable.brand_apple_music,
        "Apple TV" to R.drawable.brand_apple_tv,
        "Atlassian" to R.drawable.brand_atlassian,
        "Battle.net" to R.drawable.brand_battle_net,
        "BGMI" to R.drawable.brand_bgmi,
        "ByteDance" to R.drawable.brand_bytedance,
        "chrome" to R.drawable.brand_chrome,
        "Claude" to R.drawable.brand_claude,
        "Cloudflare" to R.drawable.brand_cloudflare,
        "Crunchyroll" to R.drawable.brand_crunchyroll,
        "Cursor" to R.drawable.brand_cursor,
        "DigitalOcean" to R.drawable.brand_digitalocean,
        "Discord" to R.drawable.brand_discord,
        "Docker" to R.drawable.brand_docker,
        "Dropbox" to R.drawable.brand_dropbox,
        "Duolingo" to R.drawable.brand_duolingo,
        "EA" to R.drawable.brand_ea,
        "Epic Games" to R.drawable.brand_epic_games,
        "espressif" to R.drawable.brand_espressif,
        "Facebook" to R.drawable.brand_facebook,
        "Fastly" to R.drawable.brand_fastly,
        "Figma" to R.drawable.brand_figma,
        "GeForce NOW" to R.drawable.brand_geforce_now,
        "Gemini" to R.drawable.brand_gemini,
        "GitHub" to R.drawable.brand_github,
        "Gmail" to R.drawable.brand_gmail,
        "Google Drive" to R.drawable.brand_google_drive,
        "Google Maps" to R.drawable.brand_google_maps,
        "Google Meet" to R.drawable.brand_google_meet,
        "Google Pay" to R.drawable.brand_google_pay,
        "Google Play" to R.drawable.brand_google_play,
        "Grammarly" to R.drawable.brand_grammarly,
        "Hetzner" to R.drawable.brand_hetzner,
        "iCloud" to R.drawable.brand_icloud,
        "Instagram" to R.drawable.brand_instagram,
        "Jio" to R.drawable.brand_jio,
        "Linear" to R.drawable.brand_linear,
        "Messenger" to R.drawable.brand_messenger,
        "Meta" to R.drawable.brand_meta,
        "Netflix" to R.drawable.brand_netflix,
        "Notion" to R.drawable.brand_notion,
        "npm" to R.drawable.brand_npm,
        "oneplus" to R.drawable.brand_oneplus,
        "OVH" to R.drawable.brand_ovh,
        "Paytm" to R.drawable.brand_paytm,
        "Perplexity" to R.drawable.brand_perplexity,
        "PhonePe" to R.drawable.brand_phonepe,
        "Pinterest" to R.drawable.brand_pinterest,
        "PlayStation" to R.drawable.brand_playstation,
        "Quora" to R.drawable.brand_quora,
        "Reddit" to R.drawable.brand_reddit,
        "Riot Games" to R.drawable.brand_riot_games,
        "Roblox" to R.drawable.brand_roblox,
        "Samsung" to R.drawable.brand_samsung,
        "Signal" to R.drawable.brand_signal,
        "Snapchat" to R.drawable.brand_snapchat,
        "Sony" to R.drawable.brand_sony,
        "SoundCloud" to R.drawable.brand_soundcloud,
        "Speedtest" to R.drawable.brand_speedtest,
        "Spotify" to R.drawable.brand_spotify,
        "Steam" to R.drawable.brand_steam,
        "Supercell" to R.drawable.brand_supercell,
        "Swiggy" to R.drawable.brand_swiggy,
        "Tata Comm." to R.drawable.brand_tata_comm,
        "Telegram" to R.drawable.brand_telegram,
        "Threads" to R.drawable.brand_threads,
        "TikTok" to R.drawable.brand_tiktok,
        "tplink" to R.drawable.brand_tplink,
        "Twitch" to R.drawable.brand_twitch,
        "Uber" to R.drawable.brand_uber,
        "Ubisoft" to R.drawable.brand_ubisoft,
        "Valve" to R.drawable.brand_valve,
        "Vercel" to R.drawable.brand_vercel,
        "Vimeo" to R.drawable.brand_vimeo,
        "WhatsApp" to R.drawable.brand_whatsapp,
        "Wikipedia" to R.drawable.brand_wikipedia,
        "windows" to R.drawable.brand_windows,
        "X" to R.drawable.brand_x,
        "Xiaomi" to R.drawable.brand_xiaomi,
        "YouTube" to R.drawable.brand_youtube,
        "Zomato" to R.drawable.brand_zomato,
        "Zoom" to R.drawable.brand_zoom,
    )

    @DrawableRes fun res(name: String?): Int? {
        if (name.isNullOrBlank()) return null
        byName[name]?.let { return it }
        val lower = name.lowercase()
        byName.entries.firstOrNull { it.key.lowercase() == lower }?.let { return it.value }
        byName.entries
            .filter { it.key.length >= 4 && lower.contains(it.key.lowercase()) }
            .maxByOrNull { it.key.length }
            ?.let { return it.value }
        return null
    }

    fun has(name: String?): Boolean = res(name) != null
}