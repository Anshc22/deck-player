package app.deck.player.ui

import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CleaningServices
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.player.VideoPlayerActivity
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckAmber
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckRed
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import kotlinx.coroutines.launch
import java.io.File

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AccountSyncScreen(
    state: DeckUiState,
    repository: DeckRepository
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val st = state.syncStatus
    val prefs = state.prefs

    var projectUrl by rememberSaveable(st.url) { mutableStateOf(st.url) }
    var anonKey by rememberSaveable { mutableStateOf("") }
    var quickJson by remember { mutableStateOf("") }
    var showQuickPaste by remember { mutableStateOf(false) }

    var email by rememberSaveable(st.email) { mutableStateOf(st.email) }
    var password by remember { mutableStateOf("") }
    var otpCode by remember { mutableStateOf("") }
    var useOtpMode by remember { mutableStateOf(false) }
    var passphrase by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    val badgeLabel = when {
        st.paused -> "Paused (7d)"
        st.offline -> "Offline"
        !st.configured -> "Step 1: Project"
        !st.signedIn -> "Step 2: Sign in"
        !st.unlocked -> "Step 3: Passphrase"
        st.syncing -> "Syncing…"
        else -> "Connected"
    }
    val badgeColor = when {
        st.paused || st.offline -> DeckAmber
        st.signedIn && st.unlocked -> DeckGreen
        else -> DeckAccent
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item(key = "sync_hdr") {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Account, Sync & Settings", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = DeckText)
                    Text("Encrypted Supabase sync · identical to Desktop Deck", fontSize = 12.sp, color = DeckTextMuted)
                }
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = badgeColor.copy(alpha = 0.16f),
                    modifier = Modifier.border(1.dp, badgeColor.copy(alpha = 0.45f), RoundedCornerShape(20.dp))
                ) {
                    Text(
                        badgeLabel,
                        color = badgeColor,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                    )
                }
            }
        }

        if (st.lastError.isNotBlank()) {
            item(key = "sync_err") {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = DeckRed.copy(alpha = 0.14f),
                    modifier = Modifier.fillMaxWidth().border(1.dp, DeckRed.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                ) {
                    Text(st.lastError, color = Color(0xFFFCA5A5), fontSize = 12.sp, modifier = Modifier.padding(12.dp))
                }
            }
        }

        if (st.signedIn && st.unlocked) {
            item(key = "connected_card") {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = DeckSurface,
                    modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(16.dp))
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Signed in as ${st.email}", fontWeight = FontWeight.SemiBold, color = DeckText)
                        val ago = if (st.lastSyncedAt > 0L) {
                            val sec = ((System.currentTimeMillis() - st.lastSyncedAt) / 1000L).coerceAtLeast(0L)
                            when {
                                sec < 15L -> "just now"
                                sec < 60L -> "${sec}s ago"
                                sec < 3600L -> "${sec / 60}m ago"
                                else -> "${sec / 3600}h ago"
                            }
                        } else "never"
                        Text("Last synced: $ago", fontSize = 12.sp, color = DeckTextMuted)
                        Text(
                            "Month (${st.stats.monthKey}): ↑ ${formatBytes(st.stats.bytesUp)} · ↓ ${formatBytes(st.stats.bytesDown)} of 5 GB cap",
                            fontSize = 12.sp,
                            color = DeckTextMuted
                        )

                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Button(
                                enabled = !st.syncing && !busy,
                                onClick = {
                                    scope.launch {
                                        repository.syncNow()
                                        repository.probeLanPeers()
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = DeckAccent, contentColor = Color(0xFF06131D))
                            ) {
                                if (st.syncing) {
                                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = Color(0xFF06131D))
                                } else {
                                    Icon(Icons.Default.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                                }
                                Spacer(Modifier.width(6.dp))
                                Text("Sync Now", fontWeight = FontWeight.SemiBold)
                            }
                            OutlinedButton(
                                enabled = !busy,
                                onClick = { scope.launch { repository.signOut() } }
                            ) {
                                Text("Sign Out", color = DeckText)
                            }
                        }

                        if (st.buckets.isNotEmpty()) {
                            Spacer(Modifier.height(2.dp))
                            Text("Synced Buckets", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = DeckTextMuted)
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                st.buckets.entries.sortedBy { it.key }.forEach { (name, meta) ->
                                    Surface(shape = RoundedCornerShape(8.dp), color = DeckSurfaceHigh) {
                                        Text("$name · r${meta.revision}", fontSize = 11.sp, color = DeckText, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else {
            item(key = "step1") {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = DeckSurface,
                    modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(16.dp))
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("1. Supabase Project", fontWeight = FontWeight.SemiBold, color = DeckText, modifier = Modifier.weight(1f))
                            TextButton(onClick = { showQuickPaste = !showQuickPaste }) {
                                Text(if (showQuickPaste) "Manual fields" else "Paste JSON", color = DeckAccent, fontSize = 12.sp)
                            }
                        }

                        if (showQuickPaste) {
                            OutlinedTextField(
                                value = quickJson,
                                onValueChange = { quickJson = it },
                                label = { Text("{\"url\":\"https://...\",\"anonKey\":\"...\"}") },
                                minLines = 2,
                                maxLines = 4,
                                colors = fieldColors(),
                                modifier = Modifier.fillMaxWidth()
                            )
                            Button(
                                onClick = {
                                    val r = repository.applyQuickConfig(quickJson)
                                    if (r.ok) showQuickPaste = false
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = DeckAccent, contentColor = Color(0xFF06131D))
                            ) { Text("Apply Setup JSON") }
                        } else {
                            OutlinedTextField(
                                value = projectUrl,
                                onValueChange = { projectUrl = it },
                                label = { Text("Project URL (https://xxxx.supabase.co)") },
                                singleLine = true,
                                colors = fieldColors(),
                                modifier = Modifier.fillMaxWidth()
                            )
                            OutlinedTextField(
                                value = anonKey,
                                onValueChange = { anonKey = it },
                                label = { Text(if (st.anonKeySet) "Anon Key (saved — enter to replace)" else "Supabase Anon Key") },
                                singleLine = true,
                                colors = fieldColors(),
                                modifier = Modifier.fillMaxWidth()
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = {
                                        if (anonKey.isNotBlank()) {
                                            repository.configureSupabase(projectUrl, anonKey)
                                            anonKey = ""
                                        }
                                    },
                                    enabled = projectUrl.isNotBlank() && anonKey.isNotBlank(),
                                    colors = ButtonDefaults.buttonColors(containerColor = DeckAccent, contentColor = Color(0xFF06131D))
                                ) { Text("Save Project") }
                                OutlinedButton(
                                    enabled = st.configured && !busy,
                                    onClick = {
                                        scope.launch {
                                            busy = true
                                            repository.testConnection()
                                            busy = false
                                        }
                                    }
                                ) { Text("Test", color = DeckText) }
                            }
                        }
                    }
                }
            }

            if (st.configured && !st.signedIn) {
                item(key = "step2") {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = DeckSurface,
                        modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(16.dp))
                    ) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("2. Sign In", fontWeight = FontWeight.SemiBold, color = DeckText, modifier = Modifier.weight(1f))
                                TextButton(onClick = { useOtpMode = !useOtpMode }) {
                                    Text(if (useOtpMode) "Use Password" else "Use Email Code", color = DeckAccent, fontSize = 12.sp)
                                }
                            }
                            OutlinedTextField(
                                value = email,
                                onValueChange = { email = it },
                                label = { Text("Email") },
                                singleLine = true,
                                colors = fieldColors(),
                                modifier = Modifier.fillMaxWidth()
                            )
                            if (useOtpMode) {
                                OutlinedTextField(
                                    value = otpCode,
                                    onValueChange = { otpCode = it },
                                    label = { Text("6-digit Email Code") },
                                    singleLine = true,
                                    colors = fieldColors(),
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(
                                        enabled = !busy && email.isNotBlank(),
                                        onClick = { scope.launch { busy = true; repository.sendOtp(email); busy = false } }
                                    ) { Text("Send Code", color = DeckText) }
                                    Button(
                                        enabled = !busy && email.isNotBlank() && otpCode.isNotBlank(),
                                        onClick = { scope.launch { busy = true; repository.verifyOtp(email, otpCode); busy = false } },
                                        colors = ButtonDefaults.buttonColors(containerColor = DeckAccent, contentColor = Color(0xFF06131D))
                                    ) { Text("Verify") }
                                }
                            } else {
                                OutlinedTextField(
                                    value = password,
                                    onValueChange = { password = it },
                                    label = { Text("Password") },
                                    visualTransformation = PasswordVisualTransformation(),
                                    singleLine = true,
                                    colors = fieldColors(),
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(
                                        enabled = !busy && email.isNotBlank() && password.length >= 6,
                                        onClick = { scope.launch { busy = true; repository.signInPassword(email, password, create = false); busy = false } },
                                        colors = ButtonDefaults.buttonColors(containerColor = DeckAccent, contentColor = Color(0xFF06131D))
                                    ) { Text("Sign In") }
                                    OutlinedButton(
                                        enabled = !busy,
                                        onClick = {
                                            val authUrl = repository.syncClient.buildGoogleAuthUrl()
                                            if (!authUrl.isNullOrBlank()) {
                                                CustomTabsIntent.Builder().build().launchUrl(context, Uri.parse(authUrl))
                                            }
                                        }
                                    ) { Text("Google", color = DeckText) }
                                }
                            }
                        }
                    }
                }
            }

            if (st.signedIn && !st.unlocked) {
                item(key = "step3") {
                    Surface(
                        shape = RoundedCornerShape(16.dp),
                        color = DeckSurface,
                        modifier = Modifier.fillMaxWidth().border(1.dp, DeckGreen.copy(alpha = 0.45f), RoundedCornerShape(16.dp))
                    ) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            Text("3. Unlock Encrypted Vault", fontWeight = FontWeight.SemiBold, color = DeckText)
                            Text("Signed in as ${st.email}. Enter the same sync passphrase you use on Desktop Deck.", fontSize = 12.sp, color = DeckTextMuted)
                            OutlinedTextField(
                                value = passphrase,
                                onValueChange = { passphrase = it },
                                label = { Text("Sync Passphrase") },
                                visualTransformation = PasswordVisualTransformation(),
                                singleLine = true,
                                colors = fieldColors(),
                                modifier = Modifier.fillMaxWidth()
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    enabled = !busy && passphrase.length >= 8,
                                    onClick = {
                                        scope.launch {
                                            busy = true
                                            val r = repository.unlockPassphrase(passphrase)
                                            if (r.ok) passphrase = ""
                                            busy = false
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = DeckGreen, contentColor = Color(0xFF041A0C))
                                ) {
                                    if (busy) {
                                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = Color(0xFF041A0C))
                                        Spacer(Modifier.width(6.dp))
                                    }
                                    Text("Unlock & Sync", fontWeight = FontWeight.SemiBold)
                                }
                                OutlinedButton(enabled = !busy, onClick = { scope.launch { repository.signOut() } }) {
                                    Text("Sign Out", color = DeckText)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Network Health & Speed Probe card (matching Desktop `145-net-health.js`)
        item(key = "net_health") {
            val nh = state.networkHealth
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = DeckSurface,
                modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(16.dp))
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Network Health", fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = DeckText)
                            Text(
                                when {
                                    state.testingNetwork -> "Running bulk speed & latency probe…"
                                    nh == null -> "Tap Speed Test to measure real link capacity"
                                    nh.error.isNotBlank() -> nh.error
                                    else -> "${"%.1f".format(nh.mbps)} Mbps · ${nh.latencyMs} ms · ${nh.streams1080p}× 1080p capacity"
                                },
                                fontSize = 12.sp,
                                color = if (nh != null && nh.error.isBlank() && nh.mbps >= 15.0) DeckGreen else DeckTextMuted
                            )
                        }
                        OutlinedButton(
                            enabled = !state.testingNetwork,
                            onClick = { scope.launch { repository.runNetworkHealthProbe("Mobile / Wi-Fi") } }
                        ) {
                            if (state.testingNetwork) {
                                CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = DeckAccent)
                                Spacer(Modifier.width(6.dp))
                            }
                            Text(if (state.testingNetwork) "Testing…" else "Speed Test", color = DeckAccent, fontSize = 12.sp)
                        }
                    }
                    if (nh != null && nh.error.isBlank()) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            MetricPill("SPEED NOW", "${"%.1f".format(nh.mbps)} Mbps", Modifier.weight(1f))
                            MetricPill("LATENCY", "${nh.latencyMs} ms", Modifier.weight(1f))
                            MetricPill("1080P CAP", "${nh.streams1080p} streams", Modifier.weight(1f))
                        }
                    }
                }
            }
        }

        // Playback & App Settings card
        item(key = "app_settings") {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = DeckSurface,
                modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(16.dp))
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Playback & App Settings", fontWeight = FontWeight.SemiBold, fontSize = 15.sp, color = DeckText)

                    SettingToggleRow("Auto-Next Episode (10s countdown)", prefs.autoNextEpisode) { v ->
                        repository.updatePreferences { it.copy(autoNextEpisode = v) }
                    }
                    SettingToggleRow("Auto-Skip TV Intro (per-show memory)", prefs.autoSkipIntro) { v ->
                        repository.updatePreferences { it.copy(autoSkipIntro = v) }
                    }
                    SettingToggleRow("Wi-Fi Only Downloads", prefs.wifiOnlyDownloads) { v ->
                        repository.updatePreferences { it.copy(wifiOnlyDownloads = v) }
                    }
                    SettingToggleRow("Background Audio Playback", prefs.backgroundAudio) { v ->
                        repository.updatePreferences { it.copy(backgroundAudio = v) }
                    }

                    Text("Theme Preset", fontSize = 12.sp, color = DeckTextMuted)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("studio" to "Deck Studio", "amoled" to "AMOLED Black", "midnight" to "Midnight", "crimson" to "Crimson").forEach { (id, lbl) ->
                            FilterChip(
                                selected = prefs.themePreset == id,
                                onClick = { repository.updatePreferences { it.copy(themePreset = id) } },
                                label = { Text(lbl, fontSize = 11.sp) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                            )
                        }
                    }

                    Text("Dialogue Boost (Native Player)", fontSize = 12.sp, color = DeckTextMuted)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(0 to "Off", 600 to "+6 dB", 1200 to "+12 dB").forEach { (mb, lbl) ->
                            FilterChip(
                                selected = prefs.dialogueBoostDb == mb,
                                onClick = { repository.updatePreferences { it.copy(dialogueBoostDb = mb) } },
                                label = { Text(lbl, fontSize = 11.sp) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                            )
                        }
                    }

                    Text("Default Speed", fontSize = 12.sp, color = DeckTextMuted)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(0.75f, 1.0f, 1.25f, 1.5f, 2.0f).forEach { sp ->
                            FilterChip(
                                selected = kotlin.math.abs(prefs.defaultSpeed - sp) < 0.05f,
                                onClick = { repository.updatePreferences { it.copy(defaultSpeed = sp) } },
                                label = { Text("${sp}x", fontSize = 11.sp) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                            )
                        }
                    }

                    Text("Auto-Sync Interval", fontSize = 12.sp, color = DeckTextMuted)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(30 to "30s", 60 to "60s", 90 to "90s", 300 to "5m", 0 to "Manual").forEach { (sec, lbl) ->
                            FilterChip(
                                selected = prefs.autoSyncSec == sec,
                                onClick = { repository.updatePreferences { it.copy(autoSyncSec = sec) } },
                                label = { Text(lbl, fontSize = 11.sp) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                            )
                        }
                    }

                    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Image & Poster Cache", fontSize = 13.sp, color = DeckText)
                            Text(formatBytes(state.cacheBytes), fontSize = 11.sp, color = DeckTextMuted)
                        }
                        OutlinedButton(onClick = { repository.clearAppCaches() }) {
                            Icon(Icons.Default.CleaningServices, contentDescription = null, tint = DeckAccent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Clear Cache", color = DeckText, fontSize = 12.sp)
                        }
                    }
                }
            }
        }

        // Offline Downloads Storage Manager
        item(key = "dl_hdr") {
            Text(
                "Offline Downloads (${state.downloadedFiles.size} · ${formatBytes(state.downloadedBytesTotal)})",
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                color = DeckText
            )
        }
        if (state.downloadedFiles.isEmpty()) {
            item(key = "dl_empty") {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = DeckSurface,
                    modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                ) {
                    Text(
                        "No episodes saved on this phone yet. Open TV & PCs and tap Download on any episode.",
                        fontSize = 12.sp,
                        color = DeckTextMuted,
                        modifier = Modifier.padding(14.dp)
                    )
                }
            }
        } else {
            items(state.downloadedFiles, key = { it.localPath }, contentType = { "dl_row" }) { f ->
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = DeckSurface,
                    modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                ) {
                    Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(f.title, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text("${f.show.ifBlank { "Video" }} · ${formatBytes(f.size)}", fontSize = 11.sp, color = DeckTextMuted)
                        }
                        IconButton(onClick = {
                            VideoPlayerActivity.launchDirect(
                                context,
                                Uri.fromFile(File(f.localPath)).toString(),
                                f.originUrl.ifBlank { "file://${f.localPath}" },
                                f.title,
                                "Offline on phone"
                            )
                        }) {
                            Icon(Icons.Default.PlayArrow, contentDescription = "Play", tint = DeckGreen)
                        }
                        IconButton(onClick = { scope.launch { repository.deleteDownload(f.localPath) } }) {
                            Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = DeckTextMuted)
                        }
                    }
                }
            }
        }

        item(key = "sync_bottom") { Spacer(Modifier.height(12.dp)) }
    }
}

@Composable
private fun MetricPill(label: String, value: String, modifier: Modifier = Modifier) {
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = DeckSurfaceHigh,
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp)) {
            Text(label, fontSize = 9.sp, color = DeckTextMuted, fontWeight = FontWeight.SemiBold)
            Text(value, fontSize = 13.sp, color = DeckText, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun SettingToggleRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontSize = 13.sp, color = DeckText, modifier = Modifier.weight(1f))
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(checkedThumbColor = Color(0xFF06131D), checkedTrackColor = DeckAccent)
        )
    }
}

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = DeckAccent,
    unfocusedBorderColor = DeckBorder,
    focusedContainerColor = app.deck.player.ui.theme.DeckInset,
    unfocusedContainerColor = app.deck.player.ui.theme.DeckInset
)
