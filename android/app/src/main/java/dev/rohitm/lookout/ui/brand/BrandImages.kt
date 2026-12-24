package dev.rohitm.lookout.ui.brand

import androidx.annotation.DrawableRes
import dev.rohitm.lookout.R

object BrandImages {
    private val byName: Map<String, Int> = mapOf(
        "Prime Video" to R.drawable.brandimg_prime_video,
        "JioHotstar" to R.drawable.brandimg_jiohotstar,
        "Xbox" to R.drawable.brandimg_xbox,
        "Microsoft" to R.drawable.brandimg_microsoft,
        "ChatGPT" to R.drawable.brandimg_chatgpt,
        "Amazon" to R.drawable.brandimg_amazon,
        "Tuya" to R.drawable.brandimg_tuya,
        "T3 Code" to R.drawable.brandimg_t3_code,
        "Disney+" to R.drawable.brandimg_disney,
        "SonyLIV" to R.drawable.brandimg_sonyliv,
        "ZEE5" to R.drawable.brandimg_zee5,
        "JioSaavn" to R.drawable.brandimg_jiosaavn,
        "LinkedIn" to R.drawable.brandimg_linkedin,
        "Truecaller" to R.drawable.brandimg_truecaller,
        "Slack" to R.drawable.brandimg_slack,
        "Teams" to R.drawable.brandimg_teams,
        "Outlook" to R.drawable.brandimg_outlook,
        "OneDrive" to R.drawable.brandimg_onedrive,
        "VS Code" to R.drawable.brandimg_vs_code,
        "Flipkart" to R.drawable.brandimg_flipkart,
        "Myntra" to R.drawable.brandimg_myntra,
        "Blinkit" to R.drawable.brandimg_blinkit,
        "Zepto" to R.drawable.brandimg_zepto,
        "Free Fire" to R.drawable.brandimg_free_fire,
        "Call of Duty" to R.drawable.brandimg_call_of_duty,
        "Minecraft" to R.drawable.brandimg_minecraft,
        "Nintendo" to R.drawable.brandimg_nintendo,
        "Alexa" to R.drawable.brandimg_alexa,
        "Edgio" to R.drawable.brandimg_edgio,
        "Oracle" to R.drawable.brandimg_oracle,
        "Tencent" to R.drawable.brandimg_tencent,
        "CDN77" to R.drawable.brandimg_cdn77,
        "Bunny" to R.drawable.brandimg_bunny,
        "Vodafone Idea" to R.drawable.brandimg_vodafone_idea,
        "ACT" to R.drawable.brandimg_act,
        "Linode" to R.drawable.brandimg_linode,
        "tcl" to R.drawable.brandimg_tcl,
        "airtel" to R.drawable.brandimg_airtel,
        "tuya" to R.drawable.brandimg_tuya,
    )

    @DrawableRes fun res(name: String?): Int? {
        if (name.isNullOrBlank()) return null
        byName[name]?.let { return it }
        return byName.entries.firstOrNull { it.key.equals(name, true) }?.value
    }
}