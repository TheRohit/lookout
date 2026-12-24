package dev.rohitm.lookout

import android.app.Application
import android.content.Context
import dev.rohitm.lookout.data.LookoutClient
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.SecureStore
import dev.rohitm.lookout.data.SessionStore
import dev.rohitm.lookout.data.UiPrefs

class AppContainer(context: Context) {
    private val secureStore = SecureStore(context)
    val sessionStore = SessionStore(secureStore)
    val uiPrefs = UiPrefs(context.getSharedPreferences("lookout_ui", Context.MODE_PRIVATE))
    val client = LookoutClient()
    val repository = LookoutRepository(client, sessionStore, uiPrefs)
}

class LookoutApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}