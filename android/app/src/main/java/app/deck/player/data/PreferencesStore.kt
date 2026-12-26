package app.deck.player.data

import kotlinx.serialization.encodeToString
import java.io.File
import java.nio.charset.StandardCharsets

class PreferencesStore(private val prefsFile: File) {
    private val lock = Any()

    fun load(): AppPreferences = synchronized(lock) {
        if (!prefsFile.exists()) return AppPreferences()
        runCatching {
            SyncMerge.json.decodeFromString<AppPreferences>(prefsFile.readText(StandardCharsets.UTF_8))
        }.getOrDefault(AppPreferences())
    }

    fun save(prefs: AppPreferences) = synchronized(lock) {
        runCatching {
            prefsFile.parentFile?.mkdirs()
            val tmp = File(prefsFile.parentFile, prefsFile.name + ".tmp")
            tmp.writeText(SyncMerge.json.encodeToString(prefs), StandardCharsets.UTF_8)
            if (!tmp.renameTo(prefsFile)) {
                prefsFile.writeText(SyncMerge.json.encodeToString(prefs), StandardCharsets.UTF_8)
                tmp.delete()
            }
        }
    }
}
