package app.deck.player.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.time.Instant

/**
 * Exact Kotlin port of Desktop Deck's `renderer/src/js/290-cloud-sync.js` bucket mapping,
 * local-media stripping, tombstone pruning, and conflict merging.
 *
 * Guarantees that Android syncing with Supabase NEVER clobbers desktop-only keys,
 * never uploads Android local file paths into cloud buckets, and resolves library/queue/
 * watched/resume/peer merges identically to Desktop Deck.
 */
object SyncMerge {
    val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        encodeDefaults = true
    }

    private const val TOMBSTONE_TTL_MS = 30L * 24L * 3600L * 1000L
    private const val TOMBSTONE_MAX = 1000

    val TOMBSTONE_MAP = mapOf(
        "deck_play_queue_v1" to "deck_cs_del_queue_v1",
        "deck_favorites_v1" to "deck_cs_del_favorites_v1",
        "deck_watchlater_v1" to "deck_cs_del_watchlater_v1"
    )
    private val TOMBSTONE_KEYS = TOMBSTONE_MAP.values.toSet()

    private val URL_ARRAY_KEYS = setOf(
        "deck_yt_queue_v1", "deck_play_queue_v1", "deck_favorites_v1",
        "deck_watchlater_v1", "deck_recent_v1"
    )

    private val TS_MAP_KEYS = setOf(
        "deck_resume_v1", "deck_watched_v1", "deck_series_pos_v1",
        "deck_speed_mem_v1", "deck_viewed_channels_v1"
    )

    private val LOCAL_MEDIA_MAP_KEYS = setOf(
        "deck_resume_v1", "deck_watched_v1", "deck_series_pos_v1", "deck_speed_mem_v1"
    )

    private val LOCAL_MEDIA_FILTER_KEYS = setOf(
        "deck_yt_queue_v1", "deck_play_queue_v1", "deck_favorites_v1",
        "deck_watchlater_v1", "deck_recent_v1", "deck_playlists_v1",
        "deck_resume_v1", "deck_watched_v1", "deck_series_pos_v1", "deck_speed_mem_v1"
    )

    private val LOCAL_PROTO_RE = Regex("^(file|blob|local|content):", RegexOption.IGNORE_CASE)
    private val WIN_PATH_RE = Regex("^[A-Za-z]:[\\\\/]|^\\\\\\\\")
    private val LOCAL_MEDIA_HTTP_RE = Regex("^https?://(127\\.0\\.0\\.1|localhost)(:\\d+)?/__media/|^/__media/", RegexOption.IGNORE_CASE)
    private val LAN_STREAM_RE = Regex("^https?://[^/]+/lan/(?:stream|sub)/", RegexOption.IGNORE_CASE)
    private val UNIX_ANDROID_PATH_RE = Regex("^/(storage|data|sdcard)/")

    fun bucketForKey(key: String): String = when {
        key == "deck_yt_queue_v1" || key == "deck_cs_del_library_v1" -> "library"
        key == "deck_play_queue_v1" || key == "deck_cs_del_queue_v1" -> "queue"
        key == "deck_favorites_v1" || key == "deck_cs_del_favorites_v1" ||
            key.startsWith("deck_fav_", true) || key.startsWith("deck_groups", true) -> "favorites"
        key == "deck_watchlater_v1" || key == "deck_cs_del_watchlater_v1" ||
            key == "deck_playlists_v1" || key == "deck_recent_v1" ||
            key == "deck_moments_v1" -> "playlists"
        key == "deck_watched_v1" || key == "deck_viewed_channels_v1" ||
            key == "deck_local_device_map_v1" || key == "deck_lan_peers_v1" ||
            key == "deck_device_aliases_v1" || Regex("(^|_)hist", RegexOption.IGNORE_CASE).containsMatchIn(key) -> "history"
        key == "deck_resume_v1" || key == "deck_series_pos_v1" ||
            key == "deck_speed_mem_v1" || key == "deck_speed_defaults_v1" ||
            key == "deck_watched_pct" || key == "deck_finish_overrides_v1" -> "resume"
        key == "deck_layout_presets_v1" || key == "deck_resident_workspaces_v2" ||
            key == "deck_crash_layout_v1" || key == "deck_global_hotkeys" ||
            Regex("^deck_(shortcut|pin|theme|custom_theme)", RegexOption.IGNORE_CASE).containsMatchIn(key) -> "layouts"
        else -> "ai_meta"
    }

    fun isLocalMediaUrl(raw: String?): Boolean {
        val s = raw?.trim().orEmpty()
        if (s.isEmpty()) return false
        return LOCAL_PROTO_RE.containsMatchIn(s) ||
            WIN_PATH_RE.containsMatchIn(s) ||
            LOCAL_MEDIA_HTTP_RE.containsMatchIn(s) ||
            LAN_STREAM_RE.containsMatchIn(s) ||
            UNIX_ANDROID_PATH_RE.containsMatchIn(s)
    }

    fun isLocalMediaItem(el: JsonElement?): Boolean {
        if (el == null) return false
        if (el is JsonPrimitive && el.isString) return isLocalMediaUrl(el.content)
        if (el is JsonObject) {
            if (el["blobUrl"]?.jsonPrimitive?.contentOrNull?.isNotEmpty() == true) return true
            if (el["localPath"]?.jsonPrimitive?.contentOrNull?.isNotEmpty() == true) return true
            if (el["filePath"]?.jsonPrimitive?.contentOrNull?.isNotEmpty() == true) return true
            val kind = el["kind"]?.jsonPrimitive?.contentOrNull.orEmpty()
            if (kind.startsWith("local", ignoreCase = true)) return true
            val parsed = el["parsed"] as? JsonObject
            if (parsed != null) {
                if (parsed["blobUrl"]?.jsonPrimitive?.contentOrNull?.isNotEmpty() == true) return true
                if (parsed["kind"]?.jsonPrimitive?.contentOrNull.orEmpty().startsWith("local", ignoreCase = true)) return true
            }
            return isLocalMediaUrl(
                el["url"]?.jsonPrimitive?.contentOrNull ?: el["src"]?.jsonPrimitive?.contentOrNull
            )
        }
        return false
    }

    fun itemKey(el: JsonElement?): String {
        if (el == null) return ""
        if (el is JsonPrimitive && el.isString) return el.content
        if (el is JsonObject) {
            return el["url"]?.jsonPrimitive?.contentOrNull
                ?: el["id"]?.jsonPrimitive?.contentOrNull
                ?: el["key"]?.jsonPrimitive?.contentOrNull
                ?: ""
        }
        return ""
    }

    fun itemTs(el: JsonElement?): Long {
        val obj = el as? JsonObject ?: return 0L
        for (k in listOf("updatedAt", "last", "at", "ts", "addedAt", "watchedAt", "t")) {
            val v = obj[k]?.jsonPrimitive?.doubleOrNull
            if (v != null && v > 0) return v.toLong()
        }
        return 0L
    }

    fun stripLocalItems(key: String, raw: String): String {
        if (key !in LOCAL_MEDIA_FILTER_KEYS) return raw
        return try {
            val parsed = json.parseToJsonElement(raw)
            when {
                (key == "deck_yt_queue_v1" || key == "deck_play_queue_v1") && parsed is JsonObject && parsed["items"] is JsonArray -> {
                    val items = parsed["items"]!!.jsonArray.filterNot { isLocalMediaItem(it) }
                    if (key == "deck_yt_queue_v1") {
                        val map = linkedMapOf<String, JsonElement>(
                            "items" to JsonArray(items),
                            "index" to JsonPrimitive(0)
                        )
                        val upd = parsed["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L
                        if (upd > 0L) map["updatedAt"] = JsonPrimitive(upd)
                        JsonObject(map).toString()
                    } else {
                        val maxIdx = if (items.isNotEmpty()) items.size - 1 else -1
                        val idx = (parsed["index"]?.jsonPrimitive?.longOrNull?.toInt() ?: -1).coerceAtMost(maxIdx)
                        val map = LinkedHashMap(parsed)
                        map["items"] = JsonArray(items)
                        map["index"] = JsonPrimitive(idx)
                        JsonObject(map).toString()
                    }
                }
                parsed is JsonArray -> JsonArray(parsed.filterNot { isLocalMediaItem(it) }).toString()
                key == "deck_playlists_v1" && parsed is JsonObject -> {
                    val out = LinkedHashMap<String, JsonElement>()
                    for ((name, v) in parsed) {
                        out[name] = if (v is JsonArray) JsonArray(v.filterNot { isLocalMediaItem(it) }) else v
                    }
                    JsonObject(out).toString()
                }
                key in LOCAL_MEDIA_MAP_KEYS && parsed is JsonObject -> {
                    val out = LinkedHashMap<String, JsonElement>()
                    for ((k, v) in parsed) {
                        if (isLocalMediaUrl(k) || isLocalMediaItem(v)) continue
                        out[k] = v
                    }
                    JsonObject(out).toString()
                }
                else -> raw
            }
        } catch (_: Throwable) {
            raw
        }
    }

    fun preserveLocalItems(key: String, localRaw: String?, incomingRaw: String): String {
        if (key !in LOCAL_MEDIA_FILTER_KEYS || localRaw.isNullOrBlank()) return incomingRaw
        return try {
            val inc = json.parseToJsonElement(incomingRaw)
            val cur = json.parseToJsonElement(localRaw)
            fun appendUnique(cleanList: List<JsonElement>, localList: List<JsonElement>): JsonArray {
                val seen = cleanList.mapNotNull { itemKey(it).takeIf(String::isNotEmpty) }.toMutableSet()
                val out = cleanList.toMutableList()
                for (it in localList) {
                    val k = itemKey(it)
                    if (k.isNotEmpty() && !seen.add(k)) continue
                    out.add(it)
                }
                return JsonArray(out)
            }
            when {
                (key == "deck_yt_queue_v1" || key == "deck_play_queue_v1") && inc is JsonObject && inc["items"] is JsonArray -> {
                    val clean = inc["items"]!!.jsonArray.filterNot { isLocalMediaItem(it) }
                    val localOnly = ((cur as? JsonObject)?.get("items") as? JsonArray)
                        ?.filter { isLocalMediaItem(it) }
                        .orEmpty()
                    val merged = appendUnique(clean, localOnly)
                    val out = LinkedHashMap(inc)
                    out["items"] = merged
                    JsonObject(out).toString()
                }
                inc is JsonArray -> {
                    val clean = inc.filterNot { isLocalMediaItem(it) }
                    val localOnly = (cur as? JsonArray)?.filter { isLocalMediaItem(it) }.orEmpty()
                    appendUnique(clean, localOnly).toString()
                }
                key in LOCAL_MEDIA_MAP_KEYS && inc is JsonObject -> {
                    val out = LinkedHashMap<String, JsonElement>()
                    for ((k, v) in inc) {
                        if (isLocalMediaUrl(k) || isLocalMediaItem(v)) continue
                        out[k] = v
                    }
                    if (cur is JsonObject) {
                        for ((k, v) in cur) {
                            if (isLocalMediaUrl(k) || isLocalMediaItem(v)) out[k] = v
                        }
                    }
                    JsonObject(out).toString()
                }
                else -> incomingRaw
            }
        } catch (_: Throwable) {
            incomingRaw
        }
    }

    fun mergeTombstonesRaw(localRaw: String?, remoteRaw: String?, nowMs: Long = System.currentTimeMillis()): String {
        val merged = LinkedHashMap<String, Long>()
        fun ingest(raw: String?) {
            if (raw.isNullOrBlank()) return
            val obj = runCatching { json.parseToJsonElement(raw) as? JsonObject }.getOrNull() ?: return
            for ((k, v) in obj) {
                val ts = v.jsonPrimitive.longOrNull ?: 0L
                if (ts > (merged[k] ?: 0L)) merged[k] = ts
            }
        }
        ingest(localRaw)
        ingest(remoteRaw)
        val filtered = merged.entries
            .filter { it.key.isNotEmpty() && it.value > 0L && (nowMs - it.value) <= TOMBSTONE_TTL_MS }
            .sortedByDescending { it.value }
            .take(TOMBSTONE_MAX)
        val out = LinkedHashMap<String, JsonElement>()
        for ((k, ts) in filtered) out[k] = JsonPrimitive(ts)
        return JsonObject(out).toString()
    }

    fun mergeLocalValue(
        key: String,
        localRaw: String?,
        remoteRaw: String?,
        tombstones: Map<String, Long>? = null,
        remoteUpdatedAtIso: String? = null,
        nowMs: Long = System.currentTimeMillis()
    ): String {
        if (key in TOMBSTONE_KEYS) return mergeTombstonesRaw(localRaw, remoteRaw, nowMs)
        if (localRaw == null) return remoteRaw ?: ""
        if (remoteRaw == null) return localRaw
        if (localRaw == remoteRaw && tombstones.isNullOrEmpty()) return localRaw

        return try {
            val l = json.parseToJsonElement(localRaw)
            val r = json.parseToJsonElement(remoteRaw)

            // Library (deck_yt_queue_v1): authoritative latest-updatedAt wins
            if (key == "deck_yt_queue_v1" && l is JsonObject && r is JsonObject &&
                l["items"] is JsonArray && r["items"] is JsonArray
            ) {
                val localTs = l["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L
                val remoteMetaTs = parseIsoMs(remoteUpdatedAtIso)
                val remoteTs = r["updatedAt"]?.jsonPrimitive?.longOrNull ?: remoteMetaTs
                val winner = if (localTs > remoteTs) l else r
                val items = winner["items"]!!.jsonArray.filterNot { isLocalMediaItem(it) }
                return JsonObject(
                    mapOf(
                        "items" to JsonArray(items),
                        "index" to JsonPrimitive(0),
                        "updatedAt" to JsonPrimitive(maxOf(localTs, remoteTs).takeIf { it > 0 } ?: nowMs)
                    )
                ).toString()
            }

            fun isDeleted(item: JsonElement): Boolean {
                val delMap = tombstones ?: return false
                val k = itemKey(item)
                if (k.isEmpty()) return false
                val delTs = delMap[k] ?: return false
                val obj = item as? JsonObject
                val itemTs = obj?.let {
                    it["addedAt"]?.jsonPrimitive?.longOrNull
                        ?: it["updatedAt"]?.jsonPrimitive?.longOrNull
                        ?: it["at"]?.jsonPrimitive?.longOrNull
                        ?: 0L
                } ?: 0L
                return itemTs <= delTs
            }

            fun mergeUrlArr(la: JsonArray, ra: JsonArray): JsonArray {
                val byKey = LinkedHashMap<String, JsonElement>()
                fun add(item: JsonElement, fromRemote: Boolean) {
                    if (isDeleted(item)) return
                    val k = itemKey(item)
                    if (k.isEmpty()) return
                    val prev = byKey[k]
                    if (prev == null) {
                        byKey[k] = item
                        return
                    }
                    val newTs = itemTs(item)
                    val oldTs = itemTs(prev)
                    if (newTs > oldTs || (fromRemote && newTs == oldTs)) {
                        byKey[k] = item
                    }
                }
                ra.forEach { add(it, true) }
                la.forEach { add(it, false) }
                return JsonArray(byKey.values.toList())
            }

            if (key in URL_ARRAY_KEYS && l is JsonArray && r is JsonArray) {
                return mergeUrlArr(l, r).toString()
            }

            if (key == "deck_play_queue_v1" && l is JsonObject && r is JsonObject &&
                l["items"] is JsonArray && r["items"] is JsonArray
            ) {
                val items = mergeUrlArr(l["items"]!!.jsonArray, r["items"]!!.jsonArray)
                val maxIdx = if (items.isNotEmpty()) items.size - 1 else -1
                val rawIdx = r["index"]?.jsonPrimitive?.longOrNull?.toInt()
                    ?: l["index"]?.jsonPrimitive?.longOrNull?.toInt()
                    ?: -1
                val out = LinkedHashMap<String, JsonElement>()
                out.putAll(l)
                out.putAll(r)
                out["items"] = items
                out["index"] = JsonPrimitive(rawIdx.coerceAtMost(maxIdx))
                return JsonObject(out).toString()
            }

            if (key == "deck_watched_v1" && l is JsonObject && r is JsonObject) {
                val out = LinkedHashMap<String, JsonElement>(l)
                for ((k, rv) in r) {
                    val lv = out[k]
                    if (lv == null) {
                        out[k] = rv
                        continue
                    }
                    if (lv is JsonObject && rv is JsonObject) {
                        val lt = lv["last"]?.jsonPrimitive?.longOrNull ?: lv["updatedAt"]?.jsonPrimitive?.longOrNull ?: lv["at"]?.jsonPrimitive?.longOrNull ?: 0L
                        val rt = rv["last"]?.jsonPrimitive?.longOrNull ?: rv["updatedAt"]?.jsonPrimitive?.longOrNull ?: rv["at"]?.jsonPrimitive?.longOrNull ?: 0L
                        val winner = if (rt >= lt) rv else lv
                        val other = if (rt >= lt) lv else rv
                        val merged = LinkedHashMap<String, JsonElement>()
                        merged.putAll(other)
                        merged.putAll(winner)
                        val manualUnwatched = winner["manualUnwatched"]?.jsonPrimitive?.booleanOrNull == true
                        if (!manualUnwatched) {
                            val maxPos = maxOf(
                                lv["max"]?.jsonPrimitive?.doubleOrNull ?: 0.0,
                                rv["max"]?.jsonPrimitive?.doubleOrNull ?: 0.0
                            )
                            if (maxPos > 0.0) merged["max"] = JsonPrimitive(maxPos.toLong())
                            val dur = winner["dur"]?.jsonPrimitive?.longOrNull ?: other["dur"]?.jsonPrimitive?.longOrNull ?: 0L
                            if (dur > 0L) merged["dur"] = JsonPrimitive(dur)
                            if (lv["done"]?.jsonPrimitive?.booleanOrNull == true || rv["done"]?.jsonPrimitive?.booleanOrNull == true) {
                                merged["done"] = JsonPrimitive(true)
                            }
                        }
                        val firsts = listOfNotNull(
                            lv["first"]?.jsonPrimitive?.longOrNull?.takeIf { it > 0 },
                            rv["first"]?.jsonPrimitive?.longOrNull?.takeIf { it > 0 }
                        )
                        if (firsts.isNotEmpty()) merged["first"] = JsonPrimitive(firsts.min())
                        val last = maxOf(lt, rt)
                        if (last > 0L) merged["last"] = JsonPrimitive(last)
                        out[k] = JsonObject(merged)
                    } else {
                        out[k] = rv
                    }
                }
                return JsonObject(out).toString()
            }

            if (key == "deck_lan_peers_v1" && l is JsonObject && r is JsonObject) {
                val out = LinkedHashMap<String, JsonElement>()
                val ids = LinkedHashSet<String>()
                ids.addAll(l.keys)
                ids.addAll(r.keys)
                for (pid in ids) {
                    val lv = l[pid] as? JsonObject
                    val rv = r[pid] as? JsonObject
                    val lt = lv?.get("updatedAt")?.jsonPrimitive?.longOrNull ?: 0L
                    val rt = rv?.get("updatedAt")?.jsonPrimitive?.longOrNull ?: 0L
                    val pick = when {
                        lv == null -> rv
                        rv == null -> lv
                        rt >= lt -> rv
                        else -> lv
                    } ?: continue
                    val ts = pick["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L
                    if (ts > 0L && (nowMs - ts) > TOMBSTONE_TTL_MS) continue
                    out[pid] = pick
                }
                return JsonObject(out).toString()
            }

            if (key == "deck_device_aliases_v1" && l is JsonObject && r is JsonObject) {
                val out = LinkedHashMap<String, JsonElement>(l)
                for ((k, rv) in r) {
                    val lv = out[k] as? JsonObject
                    val rObj = rv as? JsonObject
                    if (lv == null) {
                        out[k] = rv
                    } else if (rObj != null) {
                        val lt = lv["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L
                        val rt = rObj["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L
                        if (rt >= lt) out[k] = rObj
                    }
                }
                return JsonObject(out).toString()
            }

            if (key == "deck_local_device_map_v1" && l is JsonObject && r is JsonObject) {
                val out = LinkedHashMap<String, JsonElement>(l)
                for ((k, rv) in r) {
                    val lv = out[k] as? JsonObject
                    val rObj = rv as? JsonObject
                    if (lv == null) {
                        out[k] = rv
                    } else if (rObj != null) {
                        val devs = LinkedHashSet<String>()
                        (lv["devices"] as? JsonArray)?.forEach { it.jsonPrimitive.contentOrNull?.takeIf(String::isNotBlank)?.let(devs::add) }
                        (rObj["devices"] as? JsonArray)?.forEach { it.jsonPrimitive.contentOrNull?.takeIf(String::isNotBlank)?.let(devs::add) }
                        val lt = lv["lastPlayedAt"]?.jsonPrimitive?.longOrNull ?: 0L
                        val rt = rObj["lastPlayedAt"]?.jsonPrimitive?.longOrNull ?: 0L
                        val seen = LinkedHashMap<String, JsonElement>()
                        (lv["lastSeenByDevice"] as? JsonObject)?.let { seen.putAll(it) }
                        (rObj["lastSeenByDevice"] as? JsonObject)?.let { seen.putAll(it) }
                        out[k] = JsonObject(
                            mapOf(
                                "devices" to JsonArray(devs.map { JsonPrimitive(it) }),
                                "lastDevice" to JsonPrimitive(
                                    if (rt >= lt) (rObj["lastDevice"]?.jsonPrimitive?.contentOrNull ?: lv["lastDevice"]?.jsonPrimitive?.contentOrNull ?: "")
                                    else (lv["lastDevice"]?.jsonPrimitive?.contentOrNull ?: rObj["lastDevice"]?.jsonPrimitive?.contentOrNull ?: "")
                                ),
                                "lastPlayedAt" to JsonPrimitive(maxOf(lt, rt)),
                                "lastSeenByDevice" to JsonObject(seen)
                            )
                        )
                    }
                }
                return JsonObject(out).toString()
            }

            if (key in TS_MAP_KEYS && l is JsonObject && r is JsonObject) {
                val out = LinkedHashMap<String, JsonElement>(l)
                for ((k, rv) in r) {
                    val lv = out[k]
                    if (lv == null) {
                        out[k] = rv
                        continue
                    }
                    if (lv is JsonObject && rv is JsonObject) {
                        val lt = itemTs(lv)
                        val rt = itemTs(rv)
                        val lvPos = lv["t"]?.jsonPrimitive?.doubleOrNull ?: lv["max"]?.jsonPrimitive?.doubleOrNull ?: 0.0
                        val rvPos = rv["t"]?.jsonPrimitive?.doubleOrNull ?: rv["max"]?.jsonPrimitive?.doubleOrNull ?: 0.0
                        val pickRemote = rt > lt || (rt == lt && rvPos > lvPos)
                        val winner = if (pickRemote) rv else lv
                        val other = if (pickRemote) lv else rv
                        if (key == "deck_resume_v1" && (winner["dur"]?.jsonPrimitive?.longOrNull ?: 0L) <= 0L && (other["dur"]?.jsonPrimitive?.longOrNull ?: 0L) > 0L) {
                            val m = LinkedHashMap(winner)
                            m["dur"] = other["dur"]!!
                            out[k] = JsonObject(m)
                        } else {
                            out[k] = winner
                        }
                    } else {
                        out[k] = rv
                    }
                }
                return JsonObject(out).toString()
            }

            remoteRaw
        } catch (_: Throwable) {
            remoteRaw
        }
    }

    private fun parseIsoMs(iso: String?): Long {
        if (iso.isNullOrBlank()) return 0L
        return runCatching { Instant.parse(iso).toEpochMilli() }.getOrDefault(0L)
    }
}
