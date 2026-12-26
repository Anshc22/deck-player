package app.deck.player.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import app.deck.player.DeckApp
import app.deck.player.MainActivity
import app.deck.player.data.DownloadTaskState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Foreground Service keeping single and batch season LAN downloads alive when the screen locks,
 * respecting the Wi-Fi-only preference, with live progress, MB/s speed, ETA, and Cancel action.
 */
class LanDownloadService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannel(this)
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "deck:lan-download")?.apply {
            setReferenceCounted(false)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action.orEmpty()
        val app = application as? DeckApp ?: return START_NOT_STICKY

        if (action == ACTION_CANCEL) {
            val tid = intent?.getStringExtra(EXTRA_TRANSFER_ID).orEmpty()
            if (tid.isNotBlank()) app.downloadManager.cancel(tid)
            if (!app.downloadManager.hasActiveDownloads()) stopSelfGracefully()
            return START_NOT_STICKY
        }

        if (app.repository.uiState.value.prefs.wifiOnlyDownloads && !isOnWifiOrEthernet(this)) {
            app.repository.postSnack("Wi-Fi only downloads enabled — connect to Wi-Fi or change in Sync settings.")
            if (!app.downloadManager.hasActiveDownloads()) stopSelfGracefully()
            return START_NOT_STICKY
        }

        val episodeIds = intent?.getStringArrayListExtra(EXTRA_EPISODE_IDS)
            ?: intent?.getStringExtra(EXTRA_EPISODE_ID)?.takeIf { it.isNotBlank() }?.let { arrayListOf(it) }
            ?: arrayListOf()

        val episodes = episodeIds.mapNotNull { app.repository.findEpisodeById(it) }
            .filter { it.localPath == null && !it.streamUrl.isNullOrBlank() }

        if (episodes.isEmpty()) {
            if (!app.downloadManager.hasActiveDownloads()) stopSelfGracefully()
            return START_NOT_STICKY
        }

        val firstTitle = episodes.first().title
        val initNotif = buildNotification(
            if (episodes.size > 1) "Downloading ${episodes.size} episodes…" else "Downloading $firstTitle",
            "Connecting to ${episodes.first().peerName ?: "PC"}…",
            0,
            true,
            ""
        )
        startForegroundCompat(initNotif)
        runCatching { wakeLock?.acquire(60 * 60 * 1000L) }

        serviceScope.launch {
            for (ep in episodes) {
                var lastNotifMs = 0L
                app.downloadManager.downloadEpisode(ep) { st ->
                    val now = System.currentTimeMillis()
                    val isFinal = st.status in setOf("done", "cancelled", "error")
                    if (isFinal || now - lastNotifMs >= 450L) {
                        lastNotifMs = now
                        updateNotification(st)
                    }
                }
                app.repository.refreshDownloadedFiles()
            }
            if (!app.downloadManager.hasActiveDownloads()) {
                stopSelfGracefully()
            }
        }
        return START_NOT_STICKY
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID, notification)
        }
    }

    private fun updateNotification(st: DownloadTaskState) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        when (st.status) {
            "downloading", "starting" -> {
                val speed = formatSpeed(st.speedBps)
                val eta = formatEta(st.etaSec)
                val detail = listOf("${st.pct}%", speed, eta).filter { it.isNotBlank() }.joinToString(" · ")
                nm.notify(NOTIF_ID, buildNotification(st.title, detail, st.pct, st.totalBytes <= 0L, st.transferId))
            }
            "done" -> {
                val doneNotif = NotificationCompat.Builder(this, CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle("Saved for offline playback")
                    .setContentText(st.title)
                    .setAutoCancel(true)
                    .setContentIntent(openAppIntent())
                    .build()
                nm.notify(NOTIF_DONE_BASE + (st.fileId.hashCode() and 0xFF), doneNotif)
            }
            "error" -> {
                val errNotif = NotificationCompat.Builder(this, CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.stat_notify_error)
                    .setContentTitle("Download paused: ${st.title}")
                    .setContentText(st.error.ifBlank { "Tap Save again to resume." })
                    .setAutoCancel(true)
                    .setContentIntent(openAppIntent())
                    .build()
                nm.notify(NOTIF_DONE_BASE + (st.fileId.hashCode() and 0xFF), errNotif)
            }
        }
    }

    private fun buildNotification(
        title: String,
        sub: String,
        pct: Int,
        indeterminate: Boolean,
        transferId: String
    ): Notification {
        val b = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(title)
            .setContentText(sub)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setProgress(100, pct.coerceIn(0, 100), indeterminate)
            .setContentIntent(openAppIntent())
        if (transferId.isNotBlank()) {
            val cancelIntent = Intent(this, LanDownloadService::class.java).apply {
                action = ACTION_CANCEL
                putExtra(EXTRA_TRANSFER_ID, transferId)
            }
            val pi = PendingIntent.getService(
                this,
                transferId.hashCode(),
                cancelIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            b.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Cancel", pi)
        }
        return b.build()
    }

    private fun openAppIntent(): PendingIntent {
        val i = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            this,
            0,
            i,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun stopSelfGracefully() {
        runCatching { if (wakeLock?.isHeld == true) wakeLock?.release() }
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        runCatching { if (wakeLock?.isHeld == true) wakeLock?.release() }
        serviceScope.cancel()
        super.onDestroy()
    }

    companion object {
        const val CHANNEL_ID = "deck_lan_downloads"
        const val NOTIF_ID = 41973
        const val NOTIF_DONE_BASE = 42000
        const val ACTION_START = "app.deck.player.action.START_DOWNLOAD"
        const val ACTION_CANCEL = "app.deck.player.action.CANCEL_DOWNLOAD"
        const val EXTRA_EPISODE_ID = "episode_id"
        const val EXTRA_EPISODE_IDS = "episode_ids"
        const val EXTRA_TRANSFER_ID = "transfer_id"

        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
                val ch = NotificationChannel(CHANNEL_ID, "LAN Downloads", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Resumable episode & movie downloads from your Deck PCs"
                    setShowBadge(false)
                }
                nm.createNotificationChannel(ch)
            }
        }

        fun isOnWifiOrEthernet(context: Context): Boolean {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
                caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
        }

        fun startDownload(context: Context, episodeId: String) {
            startBatchDownload(context, listOf(episodeId))
        }

        fun startBatchDownload(context: Context, episodeIds: List<String>) {
            if (episodeIds.isEmpty()) return
            val i = Intent(context, LanDownloadService::class.java).apply {
                action = ACTION_START
                putStringArrayListExtra(EXTRA_EPISODE_IDS, ArrayList(episodeIds))
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(i)
            } else {
                context.startService(i)
            }
        }

        fun formatSpeed(bps: Long): String = when {
            bps <= 0L -> ""
            bps < 1024L * 1024L -> "${bps / 1024L} KB/s"
            else -> "%.1f MB/s".format(bps / (1024.0 * 1024.0))
        }

        fun formatEta(sec: Long): String = when {
            sec <= 0L -> ""
            sec < 60L -> "${sec}s left"
            else -> "${sec / 60}m ${"%02d".format(sec % 60)}s left"
        }
    }
}
