package app.deck.player.data

import android.webkit.CookieManager
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Locale

data class SyncedBrowserCookie(
    val name: String,
    val value: String,
    val domain: String,
    val path: String = "/",
    val secure: Boolean = true,
    val httpOnly: Boolean = false,
    val sameSite: String = "unspecified",
    val expirationDate: Long? = null
)

data class SyncedOAuthAccount(
    val provider: String,
    val accessToken: String = "",
    val refreshToken: String = "",
    val clientId: String = "",
    val userId: String = "",
    val displayName: String = "",
    val expiresAt: Long = 0L
)

/**
 * Parses E2EE-synced Desktop browser cookie buckets (`yt_cookies`, `twitch_cookies`, `kick_cookies`)
 * and `secrets_oauth`, and injects browser sessions into Android WebView's CookieManager so
 * YouTube, Twitch, and Kick playback + live chat are signed in automatically.
 */
object WebCookieSync {
    private val rfc1123 = DateTimeFormatter.RFC_1123_DATE_TIME.withZone(ZoneOffset.UTC)

    fun parseCookieBucket(rawJson: String?): List<SyncedBrowserCookie> {
        if (rawJson.isNullOrBlank()) return emptyList()
        return runCatching {
            val root = SyncMerge.json.parseToJsonElement(rawJson).jsonObject
            val signedIn = root["signedIn"]?.jsonPrimitive?.booleanOrNull == true
            if (!signedIn) return emptyList()
            val arr = root["cookies"] as? JsonArray ?: return emptyList()
            arr.mapNotNull { el ->
                val obj = el as? JsonObject ?: return@mapNotNull null
                val name = obj["name"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
                val domain = obj["domain"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
                if (name.isBlank() || domain.isBlank()) return@mapNotNull null
                SyncedBrowserCookie(
                    name = name,
                    value = obj["value"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    domain = domain,
                    path = obj["path"]?.jsonPrimitive?.contentOrNull?.ifBlank { "/" } ?: "/",
                    secure = obj["secure"]?.jsonPrimitive?.booleanOrNull ?: true,
                    httpOnly = obj["httpOnly"]?.jsonPrimitive?.booleanOrNull ?: false,
                    sameSite = obj["sameSite"]?.jsonPrimitive?.contentOrNull ?: "unspecified",
                    expirationDate = obj["expirationDate"]?.jsonPrimitive?.longOrNull
                )
            }
        }.getOrDefault(emptyList())
    }

    fun buildSetCookieEntry(
        cookie: SyncedBrowserCookie,
        nowSec: Long = System.currentTimeMillis() / 1000L
    ): Pair<String, String>? {
        if (cookie.name.isBlank() || cookie.domain.isBlank()) return null
        val exp = cookie.expirationDate
        if (exp != null && exp > 0L && exp <= nowSec) return null

        val cleanDomain = cookie.domain.trimStart('.')
        val path = cookie.path.ifBlank { "/" }
        val url = "${if (cookie.secure) "https" else "http"}://$cleanDomain$path"

        val sb = StringBuilder()
        sb.append(cookie.name).append('=').append(cookie.value)
        sb.append("; Path=").append(path)
        if (cookie.domain.startsWith(".") && !cookie.name.startsWith("__Host-")) {
            sb.append("; Domain=").append(cleanDomain)
        }
        if (cookie.secure) sb.append("; Secure")
        if (cookie.httpOnly) sb.append("; HttpOnly")
        when (cookie.sameSite.lowercase(Locale.US)) {
            "no_restriction", "none" -> sb.append("; SameSite=None")
            "lax" -> sb.append("; SameSite=Lax")
            "strict" -> sb.append("; SameSite=Strict")
        }
        if (exp != null && exp > nowSec) {
            sb.append("; Expires=").append(rfc1123.format(Instant.ofEpochSecond(exp)))
        }
        return Pair(url, sb.toString())
    }

    fun hasCompleteYouTubeAuth(cookies: List<SyncedBrowserCookie>): Boolean {
        val ytNames = cookies
            .filter { it.domain.equals("youtube.com", ignoreCase = true) || it.domain.endsWith(".youtube.com", ignoreCase = true) }
            .map { it.name }
            .toSet()
        val hasLogin = "LOGIN_INFO" in ytNames || "SID" in ytNames || "SAPISID" in ytNames
        val hasSecure = "__Secure-1PSID" in ytNames || "__Secure-3PSID" in ytNames || "__Secure-3PAPISID" in ytNames
        return hasLogin && hasSecure
    }

    fun applyCookiesToWebView(
        cookies: List<SyncedBrowserCookie>,
        nowSec: Long = System.currentTimeMillis() / 1000L
    ): Int {
        if (cookies.isEmpty()) return 0
        val hasYtCookie = cookies.any { it.domain.equals("youtube.com", ignoreCase = true) || it.domain.endsWith(".youtube.com", ignoreCase = true) }
        val filtered = if (hasYtCookie && !hasCompleteYouTubeAuth(cookies)) {
            cookies.filterNot {
                val d = it.domain.lowercase(Locale.US)
                d == "youtube.com" || d.endsWith(".youtube.com") || d == "google.com" || d.endsWith(".google.com")
            }
        } else {
            cookies
        }
        if (filtered.isEmpty()) return 0
        return runCatching {
            val cm = CookieManager.getInstance()
            cm.setAcceptCookie(true)
            var count = 0
            for (c in filtered) {
                val entry = buildSetCookieEntry(c, nowSec) ?: continue
                cm.setCookie(entry.first, entry.second)
                count++
            }
            if (count > 0) cm.flush()
            count
        }.getOrDefault(0)
    }

    fun parseOAuthBucket(rawJson: String?): Map<String, SyncedOAuthAccount> {
        if (rawJson.isNullOrBlank()) return emptyMap()
        return runCatching {
            val root = SyncMerge.json.parseToJsonElement(rawJson).jsonObject
            val out = LinkedHashMap<String, SyncedOAuthAccount>()
            for (prov in listOf("youtube", "twitch", "kick", "spotify")) {
                val obj = root[prov] as? JsonObject ?: continue
                val access = obj["access_token"]?.jsonPrimitive?.contentOrNull
                    ?: obj["accessToken"]?.jsonPrimitive?.contentOrNull
                    ?: ""
                val refresh = obj["refresh_token"]?.jsonPrimitive?.contentOrNull
                    ?: obj["refreshToken"]?.jsonPrimitive?.contentOrNull
                    ?: ""
                if (access.isBlank() && refresh.isBlank()) continue
                val name = obj["display_name"]?.jsonPrimitive?.contentOrNull
                    ?: obj["displayName"]?.jsonPrimitive?.contentOrNull
                    ?: obj["login"]?.jsonPrimitive?.contentOrNull
                    ?: obj["username"]?.jsonPrimitive?.contentOrNull
                    ?: obj["channelTitle"]?.jsonPrimitive?.contentOrNull
                    ?: obj["email"]?.jsonPrimitive?.contentOrNull
                    ?: ""
                val clientId = obj["client_id"]?.jsonPrimitive?.contentOrNull
                    ?: obj["clientId"]?.jsonPrimitive?.contentOrNull
                    ?: ""
                val userId = obj["user_id"]?.jsonPrimitive?.contentOrNull
                    ?: obj["userId"]?.jsonPrimitive?.contentOrNull
                    ?: ""
                val exp = obj["expires_at"]?.jsonPrimitive?.longOrNull
                    ?: obj["expiresAt"]?.jsonPrimitive?.longOrNull
                    ?: 0L
                out[prov] = SyncedOAuthAccount(
                    provider = prov,
                    accessToken = access,
                    refreshToken = refresh,
                    clientId = clientId,
                    userId = userId,
                    displayName = name,
                    expiresAt = exp
                )
            }
            out
        }.getOrDefault(emptyMap())
    }

    fun extractDisplayNameFromCookies(provider: String, cookies: List<SyncedBrowserCookie>): String {
        if (cookies.isEmpty()) return ""
        return when (provider) {
            "twitch" -> cookies.firstOrNull { it.name.equals("login", ignoreCase = true) || it.name.equals("name", ignoreCase = true) }
                ?.value?.trim().orEmpty()
            else -> ""
        }
    }
}
