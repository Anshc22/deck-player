package app.deck.player.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import app.deck.player.crypto.DeckCrypto
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import java.io.File
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@Serializable
data class PersistedSyncState(
    val url: String = "",
    val anonKey: String = "",
    val deviceId: String = "",
    val email: String = "",
    val userId: String = "",
    val enabled: Boolean = false,
    val accessToken: String = "",
    val refreshToken: String = "",
    val expiresAt: Long = 0,
    val derivedKeyB64: String = "",
    val kdfSalt: String = "",
    val kdfN: Int = 16384,
    val kdfR: Int = 8,
    val kdfP: Int = 1,
    val lastSyncedAt: Long = 0,
    val lastError: String = "",
    val paused: Boolean = false,
    val offline: Boolean = false,
    val buckets: Map<String, BucketMeta> = emptyMap(),
    val dirtyBuckets: Set<String> = emptySet(),
    val stats: BandwidthStats = BandwidthStats()
)

interface SyncStorage {
    fun loadSyncState(): PersistedSyncState
    fun saveSyncState(state: PersistedSyncState)
    fun loadBucketMap(bucket: String): Map<String, String>
    fun saveBucketMap(bucket: String, entries: Map<String, String>)
    fun listStoredBuckets(): Set<String>
    fun clearSyncedData()
}

/**
 * Stores Supabase sync credentials & derived E2EE key encrypted at rest via AndroidKeyStore
 * (AES-256-GCM hardware-backed key), and stores synced bucket snapshots as atomic JSON files
 * inside app-private filesDir so reads/writes stay fast and off the UI thread.
 */
class AndroidSecureStore(private val context: Context) : SyncStorage {
    private val keyAlias = "deck_android_sync_master_v1"
    private val encPrefix = "aks:v1:"
    private val rootDir = File(context.filesDir, "deck_sync").apply { mkdirs() }
    private val stateFile = File(rootDir, "sync_state.json")
    private val bucketsDir = File(rootDir, "buckets").apply { mkdirs() }
    private val lock = Any()

    private fun getOrCreateKey(): SecretKey? {
        return runCatching {
            val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            (ks.getKey(keyAlias, null) as? SecretKey) ?: run {
                val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
                val spec = KeyGenParameterSpec.Builder(
                    keyAlias,
                    KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
                )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build()
                kg.init(spec)
                kg.generateKey()
            }
        }.getOrNull()
    }

    private fun protectSecret(plain: String): String {
        if (plain.isEmpty()) return ""
        val key = getOrCreateKey() ?: return plain
        return runCatching {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key)
            val iv = cipher.iv
            val ct = cipher.doFinal(plain.toByteArray(StandardCharsets.UTF_8))
            val enc = Base64.getEncoder()
            encPrefix + enc.encodeToString(iv) + "." + enc.encodeToString(ct)
        }.getOrDefault(plain)
    }

    private fun unprotectSecret(stored: String): String {
        if (!stored.startsWith(encPrefix)) return stored
        val key = getOrCreateKey() ?: return ""
        return runCatching {
            val parts = stored.substring(encPrefix.length).split('.')
            if (parts.size != 2) return ""
            val dec = Base64.getDecoder()
            val iv = dec.decode(parts[0])
            val ct = dec.decode(parts[1])
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
            String(cipher.doFinal(ct), StandardCharsets.UTF_8)
        }.getOrDefault("")
    }

    private fun writeAtomic(file: File, text: String) {
        val tmp = File(file.parentFile, file.name + ".tmp")
        tmp.writeText(text, StandardCharsets.UTF_8)
        if (!tmp.renameTo(file)) {
            file.writeText(text, StandardCharsets.UTF_8)
            tmp.delete()
        }
    }

    override fun loadSyncState(): PersistedSyncState = synchronized(lock) {
        val base = if (stateFile.exists()) {
            runCatching {
                SyncMerge.json.decodeFromString<PersistedSyncState>(stateFile.readText(StandardCharsets.UTF_8))
            }.getOrDefault(PersistedSyncState())
        } else {
            PersistedSyncState()
        }
        val devId = base.deviceId.ifBlank { "deck-android-" + DeckCrypto.randomHex(6) }
        val mk = currentMonthKey()
        val stats = if (base.stats.monthKey == mk) base.stats else BandwidthStats(monthKey = mk)
        base.copy(
            deviceId = devId,
            accessToken = unprotectSecret(base.accessToken),
            refreshToken = unprotectSecret(base.refreshToken),
            derivedKeyB64 = unprotectSecret(base.derivedKeyB64),
            stats = stats
        )
    }

    override fun saveSyncState(state: PersistedSyncState) = synchronized(lock) {
        val protectedState = state.copy(
            accessToken = protectSecret(state.accessToken),
            refreshToken = protectSecret(state.refreshToken),
            derivedKeyB64 = protectSecret(state.derivedKeyB64)
        )
        writeAtomic(stateFile, SyncMerge.json.encodeToString(protectedState))
    }

    override fun loadBucketMap(bucket: String): Map<String, String> = synchronized(lock) {
        val safe = bucket.replace(Regex("[^a-zA-Z0-9_-]"), "")
        val f = File(bucketsDir, "$safe.json")
        if (!f.exists()) return emptyMap()
        runCatching {
            SyncMerge.json.decodeFromString<Map<String, String>>(f.readText(StandardCharsets.UTF_8))
        }.getOrDefault(emptyMap())
    }

    override fun saveBucketMap(bucket: String, entries: Map<String, String>) = synchronized(lock) {
        val safe = bucket.replace(Regex("[^a-zA-Z0-9_-]"), "")
        val f = File(bucketsDir, "$safe.json")
        writeAtomic(f, SyncMerge.json.encodeToString(entries))
    }

    override fun listStoredBuckets(): Set<String> = synchronized(lock) {
        bucketsDir.listFiles()
            ?.filter { it.isFile && it.name.endsWith(".json") }
            ?.map { it.name.removeSuffix(".json") }
            ?.toSet()
            ?: emptySet()
    }

    override fun clearSyncedData() {
        synchronized(lock) {
            bucketsDir.listFiles()?.forEach { it.delete() }
        }
    }

    companion object {
        fun currentMonthKey(): String {
            val now = ZonedDateTime.now(ZoneOffset.UTC)
            return "%04d-%02d".format(now.year, now.monthValue)
        }
    }
}
