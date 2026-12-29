package app.deck.player.data

import app.deck.player.crypto.DeckCrypto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.net.URI
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.time.Instant
import java.util.Base64
import java.util.concurrent.TimeUnit

data class OpResult(
    val ok: Boolean,
    val message: String = "",
    val error: String = "",
    val status: SyncStatus? = null,
    val pulledBuckets: Set<String> = emptySet(),
    val pushedBuckets: Set<String> = emptySet()
)

/**
 * Full Supabase Auth + E2EE Delta Sync client for Android.
 * Wire-identical to `main-modules/supabase-sync.js`.
 */
class SupabaseSyncClient(
    private val storage: SyncStorage,
    private val http: OkHttpClient = defaultHttpClient(),
    private val nowFn: () -> Long = { System.currentTimeMillis() }
) {
    private val syncMutex = Mutex()
    private val localWriteLock = Any()
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val maxBucketBytes = 15 * 1024 * 1024
    private val bucketPushCooldownMs = mapOf(
        "history" to 3 * 60_000L,
        "resume" to 2 * 60_000L,
        "layouts" to 5 * 60_000L
    )

    // Android syncs all user-facing collection buckets + settings + layouts (theme),
    // and pulls E2EE account/browser-session buckets read-only so Desktop's rotating
    // OAuth tokens and desktop cookie jars are never clobbered.
    private val rawAccountBuckets = setOf(
        "secrets_oauth", "yt_cookies", "twitch_cookies", "kick_cookies"
    )
    private val readableBuckets = setOf(
        "library", "queue", "favorites", "playlists", "history", "resume", "settings", "layouts",
        "secrets_oauth", "yt_cookies", "twitch_cookies", "kick_cookies"
    )
    private val writableBuckets = setOf(
        "library", "queue", "favorites", "playlists", "history", "resume", "settings", "layouts"
    )

    @Volatile
    private var state: PersistedSyncState = storage.loadSyncState()

    fun currentStatus(syncing: Boolean = false): SyncStatus {
        val s = state
        return SyncStatus(
            configured = s.url.isNotBlank() && s.anonKey.isNotBlank(),
            signedIn = s.accessToken.isNotBlank() && s.userId.isNotBlank(),
            unlocked = getKeyBytes() != null,
            enabled = s.enabled,
            syncing = syncing,
            url = s.url,
            anonKeySet = s.anonKey.isNotBlank(),
            email = s.email,
            userId = s.userId,
            deviceId = s.deviceId,
            lastSyncedAt = s.lastSyncedAt,
            lastError = s.lastError,
            paused = s.paused,
            offline = s.offline,
            buckets = s.buckets,
            stats = s.stats
        )
    }

    fun getLocalBucket(bucket: String): Map<String, String> = storage.loadBucketMap(bucket)

    fun readRawBucketJson(bucket: String): String? = storage.loadBucketMap(bucket)["raw"]

    fun readLocalKey(key: String): String? = storage.loadBucketMap(SyncMerge.bucketForKey(key))[key]

    fun writeLocalKey(key: String, value: String) = synchronized(localWriteLock) {
        val bucket = SyncMerge.bucketForKey(key)
        val cur = storage.loadBucketMap(bucket).toMutableMap()
        cur[key] = value
        storage.saveBucketMap(bucket, cur)
        if (bucket in writableBuckets) {
            state = state.copy(dirtyBuckets = state.dirtyBuckets + bucket)
            storage.saveSyncState(state)
        }
    }

    fun writeSettingKeys(updates: Map<String, String>) = synchronized(localWriteLock) {
        if (updates.isEmpty()) return@synchronized
        val cur = storage.loadBucketMap("settings").toMutableMap()
        cur.putAll(updates)
        storage.saveBucketMap("settings", cur)
        state = state.copy(dirtyBuckets = state.dirtyBuckets + "settings")
        storage.saveSyncState(state)
    }

    fun configure(rawUrl: String, rawAnonKey: String): OpResult {
        val normalized = try {
            normalizeProjectUrl(rawUrl)
        } catch (e: Throwable) {
            return OpResult(false, error = e.message ?: "Invalid Supabase URL")
        }
        val key = rawAnonKey.trim()
        if (normalized.isBlank() || key.isBlank()) {
            return OpResult(false, error = "Enter both Supabase Project URL and Anon Key.")
        }
        val switched = normalized != state.url
        state = if (switched) {
            state.copy(
                url = normalized,
                anonKey = key,
                accessToken = "",
                refreshToken = "",
                expiresAt = 0,
                userId = "",
                derivedKeyB64 = "",
                kdfSalt = "",
                buckets = emptyMap(),
                dirtyBuckets = emptySet(),
                lastError = ""
            )
        } else {
            state.copy(url = normalized, anonKey = key, lastError = "")
        }
        storage.saveSyncState(state)
        return OpResult(true, message = "Supabase project saved.", status = currentStatus())
    }

    /**
     * Supports pasting a compact JSON setup payload from Desktop or notes:
     *   {"url":"https://xxx.supabase.co","anonKey":"...","email":"..."}
     */
    fun applyQuickConfigJson(rawJson: String): OpResult {
        return runCatching {
            val obj = SyncMerge.json.parseToJsonElement(rawJson.trim()).jsonObject
            val url = obj["url"]?.jsonPrimitive?.contentOrNull.orEmpty()
            val anon = obj["anonKey"]?.jsonPrimitive?.contentOrNull
                ?: obj["anon_key"]?.jsonPrimitive?.contentOrNull
                ?: ""
            val email = obj["email"]?.jsonPrimitive?.contentOrNull.orEmpty()
            val res = configure(url, anon)
            if (res.ok && email.isNotBlank()) {
                state = state.copy(email = email.trim().lowercase())
                storage.saveSyncState(state)
            }
            res.copy(status = currentStatus())
        }.getOrElse {
            OpResult(false, error = "Invalid setup JSON. Paste {\"url\":\"...\",\"anonKey\":\"...\"}.")
        }
    }

    suspend fun testConnection(): OpResult = withContext(Dispatchers.IO) {
        if (state.url.isBlank() || state.anonKey.isBlank()) {
            return@withContext OpResult(false, error = "Configure your Supabase Project URL and Anon Key first.")
        }
        runCatching {
            sbRequest("/auth/v1/settings", method = "GET", requireAuth = false)
            state = state.copy(lastError = "", paused = false, offline = false)
            storage.saveSyncState(state)
            OpResult(true, message = "Connected to Supabase project.", status = currentStatus())
        }.getOrElse { e ->
            OpResult(false, error = e.message ?: "Connection failed", status = currentStatus())
        }
    }

    suspend fun signInPassword(email: String, password: String, createAccount: Boolean = false): OpResult =
        withContext(Dispatchers.IO) {
            val clean = email.trim().lowercase()
            if (!Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$").matches(clean)) {
                return@withContext OpResult(false, error = "Enter a valid email address.")
            }
            if (password.length < 6) {
                return@withContext OpResult(false, error = "Password must be at least 6 characters.")
            }
            runCatching {
                val path = if (createAccount) "/auth/v1/signup" else "/auth/v1/token?grant_type=password"
                val body = buildJsonObject {
                    put("email", clean)
                    put("password", password)
                }.toString()
                val res = sbRequest(path, method = "POST", body = body, requireAuth = false)
                val obj = res.jsonObject
                val access = obj["access_token"]?.jsonPrimitive?.contentOrNull.orEmpty()
                if (access.isNotBlank()) {
                    applyAuthSession(obj)
                    OpResult(true, message = "Signed in as $clean", status = currentStatus())
                } else if (createAccount) {
                    state = state.copy(email = clean)
                    storage.saveSyncState(state)
                    OpResult(true, message = "Account created — check your email to confirm.", status = currentStatus())
                } else {
                    OpResult(false, error = "Sign-in returned no session token.")
                }
            }.getOrElse { e ->
                OpResult(false, error = e.message ?: "Sign-in failed", status = currentStatus())
            }
        }

    suspend fun sendOtp(email: String): OpResult = withContext(Dispatchers.IO) {
        val clean = email.trim().lowercase()
        if (!Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$").matches(clean)) {
            return@withContext OpResult(false, error = "Enter a valid email address.")
        }
        runCatching {
            val body = buildJsonObject {
                put("email", clean)
                put("create_user", true)
            }.toString()
            sbRequest("/auth/v1/otp", method = "POST", body = body, requireAuth = false)
            state = state.copy(email = clean, lastError = "")
            storage.saveSyncState(state)
            OpResult(true, message = "Check your email for the 6-digit Supabase sign-in code.", status = currentStatus())
        }.getOrElse { e ->
            OpResult(false, error = e.message ?: "Could not send code", status = currentStatus())
        }
    }

    suspend fun verifyOtp(email: String, code: String): OpResult = withContext(Dispatchers.IO) {
        val clean = email.trim().lowercase().ifBlank { state.email }
        val tok = code.trim()
        if (clean.isBlank() || tok.isBlank()) {
            return@withContext OpResult(false, error = "Enter both your email and the 6-digit code.")
        }
        runCatching {
            val body = buildJsonObject {
                put("email", clean)
                put("token", tok)
                put("type", "email")
            }.toString()
            val res = sbRequest("/auth/v1/verify", method = "POST", body = body, requireAuth = false)
            val obj = res.jsonObject
            if (obj["access_token"]?.jsonPrimitive?.contentOrNull.isNullOrBlank()) {
                return@withContext OpResult(false, error = "Verification succeeded without a session token.")
            }
            applyAuthSession(obj)
            OpResult(true, message = "Signed in as $clean", status = currentStatus())
        }.getOrElse { e ->
            OpResult(false, error = e.message ?: "Code verification failed", status = currentStatus())
        }
    }

    fun buildGoogleAuthUrl(): String? {
        if (state.url.isBlank() || state.anonKey.isBlank()) return null
        val redirect = URLEncoder.encode("deckandroid://auth-callback", "UTF-8")
        return "${state.url}/auth/v1/authorize?provider=google&redirect_to=$redirect"
    }

    suspend fun completeOAuthCallback(uriString: String): OpResult = withContext(Dispatchers.IO) {
        runCatching {
            val uri = URI(uriString)
            val params = LinkedHashMap<String, String>()
            fun parsePairs(part: String?) {
                if (part.isNullOrBlank()) return
                part.split('&').forEach { pair ->
                    val idx = pair.indexOf('=')
                    if (idx > 0) {
                        val k = java.net.URLDecoder.decode(pair.substring(0, idx), "UTF-8")
                        val v = java.net.URLDecoder.decode(pair.substring(idx + 1), "UTF-8")
                        params[k] = v
                    }
                }
            }
            parsePairs(uri.rawQuery)
            parsePairs(uri.rawFragment)
            val err = params["error_description"] ?: params["error"]
            if (!err.isNullOrBlank()) return@withContext OpResult(false, error = err)
            val access = params["access_token"].orEmpty()
            if (access.isBlank()) return@withContext OpResult(false, error = "Google sign-in returned no token.")
            val refresh = params["refresh_token"].orEmpty()
            val expiresIn = params["expires_in"]?.toLongOrNull() ?: 3600L

            // Verify token via /auth/v1/user before mutating state
            val userReq = Request.Builder()
                .url("${state.url}/auth/v1/user")
                .addHeader("apikey", state.anonKey)
                .addHeader("Authorization", "Bearer $access")
                .addHeader("Accept", "application/json")
                .get()
                .build()
            val userObj = http.newCall(userReq).execute().use { resp ->
                val text = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    throw IllegalStateException("Failed to verify Google session (HTTP ${resp.code})")
                }
                SyncMerge.json.parseToJsonElement(text).jsonObject
            }
            val uid = userObj["id"]?.jsonPrimitive?.contentOrNull.orEmpty()
            if (uid.isBlank()) throw IllegalStateException("Google user verification returned no ID.")
            val email = userObj["email"]?.jsonPrimitive?.contentOrNull ?: state.email
            state = state.copy(
                accessToken = access,
                refreshToken = refresh,
                expiresAt = nowFn() + expiresIn * 1000L,
                userId = uid,
                email = email,
                lastError = ""
            )
            storage.saveSyncState(state)
            OpResult(true, message = "Signed in as $email", status = currentStatus())
        }.getOrElse { e ->
            OpResult(false, error = e.message ?: "Google sign-in failed", status = currentStatus())
        }
    }

    suspend fun unlockPassphrase(passphrase: String): OpResult {
        if (passphrase.length < 8) {
            return OpResult(false, error = "Sync passphrase must be at least 8 characters.")
        }
        return withContext(Dispatchers.IO) {
            runCatching {
                ensureAuthToken()
                val rows = sbRequest(
                    "/rest/v1/deck_sync_meta?select=user_id,kdf_salt,kdf_params,enc_check&limit=1",
                    method = "GET"
                ).jsonArray
                val meta = rows.firstOrNull()?.jsonObject
                if (meta != null && !meta["kdf_salt"]?.jsonPrimitive?.contentOrNull.isNullOrBlank()) {
                    val salt = meta["kdf_salt"]!!.jsonPrimitive.content
                    val encCheck = meta["enc_check"]!!.jsonPrimitive.content
                    val kp = meta["kdf_params"] as? JsonObject
                    val n = kp?.get("n")?.jsonPrimitive?.intOrNull ?: 16384
                    val r = kp?.get("r")?.jsonPrimitive?.intOrNull ?: 8
                    val p = kp?.get("p")?.jsonPrimitive?.intOrNull ?: 1

                    val keyBuf = withContext(Dispatchers.Default) {
                        DeckCrypto.deriveKey(passphrase, salt, n, r, p)
                    }
                    val decrypted = runCatching {
                        DeckCrypto.decryptToJsonString(encCheck, keyBuf)
                    }.getOrNull() ?: return@withContext OpResult(
                        false,
                        error = "Wrong sync passphrase — could not unlock your cloud vault."
                    )
                    val checkVal = runCatching {
                        SyncMerge.json.parseToJsonElement(decrypted).jsonObject["check"]?.jsonPrimitive?.contentOrNull
                    }.getOrNull()
                    if (checkVal != DeckCrypto.VERIFY_SENTINEL) {
                        return@withContext OpResult(false, error = "Wrong sync passphrase — verification failed.")
                    }
                    state = state.copy(
                        kdfSalt = salt,
                        kdfN = n,
                        kdfR = r,
                        kdfP = p,
                        derivedKeyB64 = Base64.getEncoder().encodeToString(keyBuf),
                        enabled = true,
                        lastError = ""
                    )
                    storage.saveSyncState(state)
                    OpResult(true, message = "Cloud vault unlocked!", status = currentStatus())
                } else {
                    val salt = DeckCrypto.randomSaltB64(16)
                    val keyBuf = withContext(Dispatchers.Default) {
                        DeckCrypto.deriveKey(passphrase, salt, 16384, 8, 1)
                    }
                    val checkJson = buildJsonObject {
                        put("check", DeckCrypto.VERIFY_SENTINEL)
                        put("createdAt", nowFn())
                    }.toString()
                    val encCheck = DeckCrypto.encryptJsonString(checkJson, keyBuf).ciphertext
                    val body = buildJsonObject {
                        put("user_id", state.userId)
                        put("kdf_salt", salt)
                        put("kdf_params", buildJsonObject {
                            put("n", 16384)
                            put("r", 8)
                            put("p", 1)
                        })
                        put("enc_check", encCheck)
                        put("updated_at", Instant.ofEpochMilli(nowFn()).toString())
                    }.toString()
                    sbRequest(
                        "/rest/v1/deck_sync_meta",
                        method = "POST",
                        body = body,
                        extraHeaders = mapOf("Prefer" to "resolution=merge-duplicates,return=minimal")
                    )
                    state = state.copy(
                        kdfSalt = salt,
                        kdfN = 16384,
                        kdfR = 8,
                        kdfP = 1,
                        derivedKeyB64 = Base64.getEncoder().encodeToString(keyBuf),
                        enabled = true,
                        lastError = ""
                    )
                    storage.saveSyncState(state)
                    OpResult(true, message = "Created new encrypted cloud vault.", status = currentStatus())
                }
            }.getOrElse { e ->
                OpResult(false, error = e.message ?: "Failed to unlock vault", status = currentStatus())
            }
        }
    }

    suspend fun signOut(): OpResult = withContext(Dispatchers.IO) {
        if (state.accessToken.isNotBlank() && state.url.isNotBlank() && state.anonKey.isNotBlank()) {
            runCatching { sbRequest("/auth/v1/logout", method = "POST", body = "{}") }
        }
        state = state.copy(
            accessToken = "",
            refreshToken = "",
            expiresAt = 0,
            userId = "",
            derivedKeyB64 = "",
            enabled = false,
            buckets = emptyMap(),
            dirtyBuckets = emptySet(),
            lastError = ""
        )
        storage.saveSyncState(state)
        storage.clearSyncedData()
        OpResult(true, message = "Signed out.", status = currentStatus())
    }

    suspend fun syncNow(force: Boolean = false): OpResult = syncMutex.withLock {
        val keyBuf = getKeyBytes()
        if (state.url.isBlank() || state.anonKey.isBlank()) {
            return@withLock OpResult(false, error = "Configure Supabase URL and Anon Key first.", status = currentStatus())
        }
        if (state.accessToken.isBlank() || state.userId.isBlank()) {
            return@withLock OpResult(false, error = "Sign in to Supabase first.", status = currentStatus())
        }
        if (keyBuf == null) {
            return@withLock OpResult(false, error = "Enter your sync passphrase to unlock cloud sync.", status = currentStatus())
        }

        withContext(Dispatchers.IO) {
            val pulled = LinkedHashSet<String>()
            val pushed = LinkedHashSet<String>()
            runCatching {
                ensureAuthToken()
                val remoteMeta = listRemoteMeta()
                val bucketNames = LinkedHashSet<String>().apply {
                    addAll(remoteMeta.keys.filter { it in readableBuckets })
                    addAll(state.dirtyBuckets.filter { it in writableBuckets })
                }

                val nextBuckets = state.buckets.toMutableMap()
                val nextDirty = state.dirtyBuckets.toMutableSet()

                for (bucket in bucketNames) {
                    val rem = remoteMeta[bucket]
                    val last = nextBuckets[bucket]
                    val localDirty = bucket in nextDirty && bucket in writableBuckets
                    val remoteChanged = rem != null && (last == null || last.hash != rem.hash || force)

                    if (remoteChanged && !localDirty) {
                        val fetched = pullBucket(bucket, keyBuf) ?: continue
                        applyPulledBucket(bucket, fetched.data, fetched.updatedAt, mergeWithLocal = false)
                        nextBuckets[bucket] = BucketMeta(
                            revision = fetched.revision,
                            hash = fetched.hash,
                            byteSize = fetched.byteSize,
                            updatedAt = fetched.updatedAt
                        )
                        pulled.add(bucket)
                    } else if (localDirty && !remoteChanged) {
                        val cooldownMs = bucketPushCooldownMs[bucket] ?: 0L
                        val lastMs = last?.updatedAt?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() } ?: 0L
                        if (!force && cooldownMs > 0L && lastMs > 0L && (nowFn() - lastMs) < cooldownMs) {
                            continue
                        }
                        val localObj = buildCleanLocalBucketObject(bucket)
                        val jsonStr = localObj.toString()
                        val localHash = DeckCrypto.sha256Hex(jsonStr)
                        if (rem != null && rem.hash == localHash) {
                            nextBuckets[bucket] = rem
                            nextDirty.remove(bucket)
                        } else {
                            val pushedMeta = pushBucket(bucket, jsonStr, keyBuf, rem?.revision ?: last?.revision ?: 0L)
                            nextBuckets[bucket] = pushedMeta
                            nextDirty.remove(bucket)
                            pushed.add(bucket)
                        }
                    } else if (localDirty && remoteChanged && rem != null) {
                        val fetched = pullBucket(bucket, keyBuf)
                        if (fetched == null) {
                            val localObj = buildCleanLocalBucketObject(bucket)
                            val pushedMeta = pushBucket(bucket, localObj.toString(), keyBuf, rem.revision)
                            nextBuckets[bucket] = pushedMeta
                            nextDirty.remove(bucket)
                            pushed.add(bucket)
                        } else {
                            val mergedObj = applyPulledBucket(bucket, fetched.data, fetched.updatedAt, mergeWithLocal = true)
                            val mergedStr = mergedObj.toString()
                            val mergedHash = DeckCrypto.sha256Hex(mergedStr)
                            if (mergedHash != fetched.hash) {
                                val pushedMeta = pushBucket(bucket, mergedStr, keyBuf, fetched.revision)
                                nextBuckets[bucket] = pushedMeta
                                pushed.add(bucket)
                            } else {
                                nextBuckets[bucket] = BucketMeta(
                                    revision = fetched.revision,
                                    hash = fetched.hash,
                                    byteSize = fetched.byteSize,
                                    updatedAt = fetched.updatedAt
                                )
                            }
                            nextDirty.remove(bucket)
                            pulled.add(bucket)
                        }
                    }
                }

                // Store metadata for any other desktop buckets (for display in Sync screen)
                for ((b, meta) in remoteMeta) {
                    if (b !in nextBuckets) nextBuckets[b] = meta
                }

                state = state.copy(
                    buckets = nextBuckets,
                    dirtyBuckets = nextDirty,
                    lastSyncedAt = nowFn(),
                    lastError = "",
                    paused = false,
                    offline = false
                )
                storage.saveSyncState(state)
                OpResult(
                    ok = true,
                    message = "Synced (${pulled.size} pulled, ${pushed.size} pushed).",
                    status = currentStatus(),
                    pulledBuckets = pulled,
                    pushedBuckets = pushed
                )
            }.getOrElse { e ->
                OpResult(false, error = e.message ?: "Sync failed", status = currentStatus())
            }
        }
    }

    private fun buildCleanLocalBucketObject(bucket: String): JsonObject {
        val local = storage.loadBucketMap(bucket)
        val out = LinkedHashMap<String, JsonElement>()
        if (bucket == "settings") {
            for ((k, v) in local) {
                out[k] = when {
                    v == "true" -> JsonPrimitive(true)
                    v == "false" -> JsonPrimitive(false)
                    v.toLongOrNull() != null -> JsonPrimitive(v.toLong())
                    v.toDoubleOrNull() != null -> JsonPrimitive(v.toDouble())
                    else -> JsonPrimitive(v)
                }
            }
            return JsonObject(out)
        }
        for ((k, v) in local) {
            out[k] = JsonPrimitive(SyncMerge.stripLocalItems(k, v))
        }
        return JsonObject(out)
    }

    private fun applyPulledBucket(
        bucket: String,
        remoteObj: JsonObject,
        remoteUpdatedAt: String,
        mergeWithLocal: Boolean
    ): JsonObject {
        if (bucket in rawAccountBuckets) {
            storage.saveBucketMap(bucket, mapOf("raw" to remoteObj.toString()))
            return remoteObj
        }
        if (bucket == "settings") {
            val map = if (mergeWithLocal) storage.loadBucketMap(bucket).toMutableMap() else LinkedHashMap()
            val mergedObj = LinkedHashMap<String, JsonElement>()
            if (mergeWithLocal) {
                for ((k, v) in buildCleanLocalBucketObject("settings")) mergedObj[k] = v
            }
            for ((k, v) in remoteObj) {
                map[k] = if (v is JsonPrimitive && v.isString) v.content else v.toString()
                mergedObj[k] = v
            }
            storage.saveBucketMap(bucket, map)
            return JsonObject(mergedObj)
        }

        val localMap = storage.loadBucketMap(bucket).toMutableMap()
        val remoteStrings = LinkedHashMap<String, String>()
        for ((k, v) in remoteObj) {
            if (v is JsonPrimitive && v.isString) {
                remoteStrings[k] = v.content
            }
        }

        val mergedTombstones = HashMap<String, Map<String, Long>>()
        if (mergeWithLocal) {
            for ((listKey, delKey) in SyncMerge.TOMBSTONE_MAP) {
                if (delKey in localMap || delKey in remoteStrings) {
                    val mDel = SyncMerge.mergeTombstonesRaw(localMap[delKey], remoteStrings[delKey], nowFn())
                    localMap[delKey] = mDel
                    val delObj = runCatching { SyncMerge.json.parseToJsonElement(mDel).jsonObject }.getOrNull()
                    if (delObj != null) {
                        mergedTombstones[listKey] = delObj.mapValues { it.value.jsonPrimitive.longOrNull ?: 0L }
                    }
                }
            }
        }

        val allKeys = LinkedHashSet<String>().apply {
            addAll(remoteStrings.keys)
            if (mergeWithLocal) addAll(localMap.keys)
        }

        val cloudOut = LinkedHashMap<String, JsonElement>()
        for (k in allKeys) {
            if (!k.startsWith("deck_")) continue
            val rVal = remoteStrings[k]
            val lVal = localMap[k]
            val merged = if (mergeWithLocal || k == "deck_lan_peers_v1" || k == "deck_device_aliases_v1" || k == "deck_local_device_map_v1") {
                SyncMerge.mergeLocalValue(
                    key = k,
                    localRaw = lVal?.let { SyncMerge.stripLocalItems(k, it) },
                    remoteRaw = rVal,
                    tombstones = mergedTombstones[k],
                    remoteUpdatedAtIso = remoteUpdatedAt,
                    nowMs = nowFn()
                )
            } else {
                rVal ?: lVal ?: continue
            }
            val stripped = SyncMerge.stripLocalItems(k, merged)
            cloudOut[k] = JsonPrimitive(stripped)
            localMap[k] = SyncMerge.preserveLocalItems(k, lVal, merged)
        }

        storage.saveBucketMap(bucket, localMap)
        return JsonObject(cloudOut)
    }

    private data class PulledBucket(
        val revision: Long,
        val hash: String,
        val byteSize: Int,
        val updatedAt: String,
        val data: JsonObject
    )

    private fun listRemoteMeta(): Map<String, BucketMeta> {
        val arr = sbRequest(
            "/rest/v1/deck_sync_items?select=bucket,revision,content_hash,byte_size,updated_at,updated_by",
            method = "GET"
        ).jsonArray
        val out = LinkedHashMap<String, BucketMeta>()
        for (el in arr) {
            val obj = el as? JsonObject ?: continue
            val bucket = obj["bucket"]?.jsonPrimitive?.contentOrNull ?: continue
            out[bucket] = BucketMeta(
                revision = obj["revision"]?.jsonPrimitive?.longOrNull ?: 0L,
                hash = obj["content_hash"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                byteSize = obj["byte_size"]?.jsonPrimitive?.intOrNull ?: 0,
                updatedAt = obj["updated_at"]?.jsonPrimitive?.contentOrNull.orEmpty()
            )
        }
        return out
    }

    private suspend fun pullBucket(bucket: String, keyBuf: ByteArray): PulledBucket? {
        val enc = URLEncoder.encode(bucket, "UTF-8")
        val arr = sbRequest(
            "/rest/v1/deck_sync_items?select=bucket,revision,content_hash,ciphertext,byte_size,updated_at&bucket=eq.$enc&limit=1",
            method = "GET"
        ).jsonArray
        val row = arr.firstOrNull()?.jsonObject ?: return null
        val ct = row["ciphertext"]?.jsonPrimitive?.contentOrNull.orEmpty()
        if (ct.isBlank()) return null
        val jsonStr = withContext(Dispatchers.Default) {
            DeckCrypto.decryptToJsonString(ct, keyBuf)
        }
        val dataObj = SyncMerge.json.parseToJsonElement(jsonStr).jsonObject
        return PulledBucket(
            revision = row["revision"]?.jsonPrimitive?.longOrNull ?: 1L,
            hash = row["content_hash"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            byteSize = row["byte_size"]?.jsonPrimitive?.intOrNull ?: ct.length,
            updatedAt = row["updated_at"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            data = dataObj
        )
    }

    private suspend fun pushBucket(bucket: String, jsonStr: String, keyBuf: ByteArray, prevRev: Long): BucketMeta {
        val contentHash = DeckCrypto.sha256Hex(jsonStr)
        val encrypted = withContext(Dispatchers.Default) {
            DeckCrypto.encryptJsonString(jsonStr, keyBuf)
        }
        if (encrypted.byteSize > maxBucketBytes) {
            throw IllegalStateException("Bucket \"$bucket\" exceeds 15 MB limit.")
        }
        val rev = prevRev + 1L
        val updatedAt = Instant.ofEpochMilli(nowFn()).toString()
        val body = buildJsonObject {
            put("user_id", state.userId)
            put("bucket", bucket)
            put("revision", rev)
            put("content_hash", contentHash)
            put("ciphertext", encrypted.ciphertext)
            put("byte_size", encrypted.byteSize)
            put("updated_by", state.deviceId)
            put("updated_at", updatedAt)
        }.toString()
        sbRequest(
            "/rest/v1/deck_sync_items",
            method = "POST",
            body = body,
            extraHeaders = mapOf("Prefer" to "resolution=merge-duplicates,return=minimal")
        )
        return BucketMeta(revision = rev, hash = contentHash, byteSize = encrypted.byteSize, updatedAt = updatedAt)
    }

    private fun ensureAuthToken(): String {
        if (state.accessToken.isBlank()) throw IllegalStateException("Sign in to Supabase first.")
        if (state.expiresAt > 0L && nowFn() < state.expiresAt - 60_000L) return state.accessToken
        if (state.refreshToken.isBlank()) return state.accessToken
        val body = buildJsonObject { put("refresh_token", state.refreshToken) }.toString()
        val obj = sbRequest("/auth/v1/token?grant_type=refresh_token", method = "POST", body = body, requireAuth = false).jsonObject
        applyAuthSession(obj)
        return state.accessToken
    }

    private fun applyAuthSession(obj: JsonObject) {
        val access = obj["access_token"]?.jsonPrimitive?.contentOrNull.orEmpty()
        if (access.isBlank()) return
        val refresh = obj["refresh_token"]?.jsonPrimitive?.contentOrNull ?: state.refreshToken
        val expiresIn = obj["expires_in"]?.jsonPrimitive?.longOrNull ?: 3600L
        val user = obj["user"] as? JsonObject
        val uid = user?.get("id")?.jsonPrimitive?.contentOrNull ?: state.userId
        val email = user?.get("email")?.jsonPrimitive?.contentOrNull ?: state.email
        state = state.copy(
            accessToken = access,
            refreshToken = refresh,
            expiresAt = nowFn() + expiresIn * 1000L,
            userId = uid,
            email = email,
            lastError = ""
        )
        storage.saveSyncState(state)
    }

    private fun sbRequest(
        relPath: String,
        method: String = "GET",
        body: String? = null,
        requireAuth: Boolean = true,
        extraHeaders: Map<String, String> = emptyMap()
    ): JsonElement {
        if (state.url.isBlank() || state.anonKey.isBlank()) {
            throw IllegalStateException("Configure Supabase Project URL and Anon Key first.")
        }
        val builder = Request.Builder()
            .url(state.url + relPath)
            .addHeader("apikey", state.anonKey)
            .addHeader("Accept", "application/json")
        if (requireAuth && state.accessToken.isNotBlank()) {
            builder.addHeader("Authorization", "Bearer ${state.accessToken}")
        }
        for ((k, v) in extraHeaders) builder.addHeader(k, v)

        if (body != null) {
            val bytes = body.toByteArray(StandardCharsets.UTF_8)
            addBandwidth(bytes.size.toLong(), 0L)
            builder.method(method, body.toRequestBody(jsonMedia))
        } else {
            builder.method(method, null)
        }

        val resp = try {
            http.newCall(builder.build()).execute()
        } catch (e: Throwable) {
            val msg = "Offline or Supabase unreachable. Changes are queued locally."
            state = state.copy(offline = true, lastError = msg)
            storage.saveSyncState(state)
            throw IllegalStateException(msg, e)
        }

        resp.use { r ->
            val text = r.body?.string().orEmpty()
            addBandwidth(0L, text.toByteArray(StandardCharsets.UTF_8).size.toLong())
            if (!r.isSuccessful) {
                val parsedErr = runCatching {
                    val j = SyncMerge.json.parseToJsonElement(text).jsonObject
                    j["msg"]?.jsonPrimitive?.contentOrNull
                        ?: j["error_description"]?.jsonPrimitive?.contentOrNull
                        ?: j["message"]?.jsonPrimitive?.contentOrNull
                        ?: j["error"]?.jsonPrimitive?.contentOrNull
                }.getOrNull() ?: text.take(200)
                val msg = when {
                    r.code == 540 || parsedErr.contains("paused", ignoreCase = true) -> {
                        state = state.copy(paused = true, lastError = "Supabase project is paused (7d inactivity). Wake it at supabase.com/dashboard.")
                        storage.saveSyncState(state)
                        state.lastError
                    }
                    r.code == 401 || r.code == 403 -> {
                        state = state.copy(lastError = "Supabase session expired or unauthorized. Sign in again.")
                        storage.saveSyncState(state)
                        state.lastError
                    }
                    else -> {
                        val m = parsedErr.ifBlank { "Supabase HTTP ${r.code}" }
                        state = state.copy(lastError = m)
                        storage.saveSyncState(state)
                        m
                    }
                }
                throw IllegalStateException(msg)
            }
            state = state.copy(paused = false, offline = false)
            return if (text.isBlank()) JsonObject(emptyMap()) else SyncMerge.json.parseToJsonElement(text)
        }
    }

    private fun addBandwidth(up: Long, down: Long) {
        val mk = AndroidSecureStore.currentMonthKey()
        val cur = if (state.stats.monthKey == mk) state.stats else BandwidthStats(monthKey = mk)
        state = state.copy(
            stats = cur.copy(
                bytesUp = cur.bytesUp + up.coerceAtLeast(0L),
                bytesDown = cur.bytesDown + down.coerceAtLeast(0L)
            )
        )
    }

    private fun getKeyBytes(): ByteArray? {
        val b64 = state.derivedKeyB64
        if (b64.isBlank()) return null
        return runCatching {
            val bytes = Base64.getDecoder().decode(b64)
            if (bytes.size == 32) bytes else null
        }.getOrNull()
    }

    companion object {
        fun normalizeProjectUrl(raw: String): String {
            val s = raw.trim().trimEnd('/')
            if (s.isEmpty()) return ""
            val uri = URI(s)
            val scheme = uri.scheme?.lowercase().orEmpty()
            val host = uri.host?.lowercase().orEmpty()
            val isLocal = host == "127.0.0.1" || host == "localhost"
            if (scheme != "https" && !(isLocal && scheme == "http")) {
                throw IllegalArgumentException("Supabase Project URL must use https://")
            }
            val portPart = if (uri.port > 0) ":${uri.port}" else ""
            return "$scheme://$host$portPart"
        }

        fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(25, TimeUnit.SECONDS)
            .build()
    }
}
