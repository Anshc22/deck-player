package app.deck.player.crypto

import org.bouncycastle.crypto.generators.SCrypt
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * 100% wire-compatible with Desktop Deck's `main-modules/supabase-sync.js` and `main-modules/lan-media.js`.
 *
 * Format:
 *   - KDF: scrypt(N=16384, r=8, p=1, dkLen=32)
 *   - Payload: JSON UTF-8 -> GZIP -> AES-256-GCM (12-byte random IV, 128-bit auth tag)
 *   - Encoding: "e2e:v1:<iv_b64>.<tag_b64>.<ciphertext_b64>"
 */
object DeckCrypto {
    const val ENC_PREFIX = "e2e:v1:"
    const val VERIFY_SENTINEL = "deck-cloud-sync-v1"
    private const val GCM_IV_LEN = 12
    private const val GCM_TAG_BITS = 128
    private const val GCM_TAG_BYTES = 16
    private val secureRandom = SecureRandom()

    data class EncryptedResult(
        val ciphertext: String,
        val byteSize: Int
    )

    fun deriveKey(
        passphrase: String,
        saltB64: String,
        n: Int = 16384,
        r: Int = 8,
        p: Int = 1
    ): ByteArray {
        val pw = passphrase.toByteArray(StandardCharsets.UTF_8)
        val salt = Base64.getDecoder().decode(saltB64)
        return SCrypt.generate(pw, salt, n, r, p, 32)
    }

    fun randomSaltB64(bytes: Int = 16): String {
        val buf = ByteArray(bytes)
        secureRandom.nextBytes(buf)
        return Base64.getEncoder().encodeToString(buf)
    }

    fun randomHex(bytes: Int = 6): String {
        val buf = ByteArray(bytes)
        secureRandom.nextBytes(buf)
        return bytesToHex(buf)
    }

    fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(input.toByteArray(StandardCharsets.UTF_8))
        return bytesToHex(digest)
    }

    /**
     * Exact match to `main-modules/lan-media.js`:
     *   crypto.createHash('sha256').update('deck-lan-v1:' + userId).digest('hex').slice(0, 24)
     */
    fun lanAccountTag(userId: String): String {
        val clean = userId.trim()
        if (clean.isEmpty()) return ""
        return sha256Hex("deck-lan-v1:$clean").take(24)
    }

    fun encryptJsonString(jsonString: String, keyBuf: ByteArray): EncryptedResult {
        require(keyBuf.size == 32) { "AES-256 key must be 32 bytes" }
        val rawBytes = jsonString.toByteArray(StandardCharsets.UTF_8)
        val gzOut = ByteArrayOutputStream()
        GZIPOutputStream(gzOut).use { it.write(rawBytes) }
        val gzBytes = gzOut.toByteArray()

        val iv = ByteArray(GCM_IV_LEN)
        secureRandom.nextBytes(iv)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(keyBuf, "AES"), GCMParameterSpec(GCM_TAG_BITS, iv))
        val ctAndTag = cipher.doFinal(gzBytes)
        val ctLen = ctAndTag.size - GCM_TAG_BYTES
        val ct = ctAndTag.copyOfRange(0, ctLen)
        val tag = ctAndTag.copyOfRange(ctLen, ctAndTag.size)

        val enc = Base64.getEncoder()
        val encoded = ENC_PREFIX +
            enc.encodeToString(iv) + "." +
            enc.encodeToString(tag) + "." +
            enc.encodeToString(ct)
        return EncryptedResult(
            ciphertext = encoded,
            byteSize = encoded.toByteArray(StandardCharsets.UTF_8).size
        )
    }

    fun decryptToJsonString(encoded: String, keyBuf: ByteArray): String {
        require(keyBuf.size == 32) { "AES-256 key must be 32 bytes" }
        if (!encoded.startsWith(ENC_PREFIX)) {
            throw IllegalArgumentException("Unsupported encrypted sync format")
        }
        val parts = encoded.substring(ENC_PREFIX.length).split('.')
        if (parts.size != 3) {
            throw IllegalArgumentException("Corrupt encrypted sync payload")
        }
        val dec = Base64.getDecoder()
        val iv = dec.decode(parts[0])
        val tag = dec.decode(parts[1])
        val ct = dec.decode(parts[2])

        val ctAndTag = ByteArray(ct.size + tag.size)
        System.arraycopy(ct, 0, ctAndTag, 0, ct.size)
        System.arraycopy(tag, 0, ctAndTag, ct.size, tag.size)

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBuf, "AES"), GCMParameterSpec(GCM_TAG_BITS, iv))
        val gzBytes = cipher.doFinal(ctAndTag)

        GZIPInputStream(ByteArrayInputStream(gzBytes)).use { gis ->
            return gis.readBytes().toString(StandardCharsets.UTF_8)
        }
    }

    fun bytesToHex(bytes: ByteArray): String {
        val hexChars = CharArray(bytes.size * 2)
        val digits = "0123456789abcdef"
        for (i in bytes.indices) {
            val v = bytes[i].toInt() and 0xFF
            hexChars[i * 2] = digits[v ushr 4]
            hexChars[i * 2 + 1] = digits[v and 0x0F]
        }
        return String(hexChars)
    }
}
