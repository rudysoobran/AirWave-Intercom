package com.airwave.intercom

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

class IntercomService : Service() {

    companion object {
        private const val CHANNEL_SERVICE = "airwave_bg_service"
        private const val CHANNEL_PAGER = "airwave_pager_alert"
        private const val SERVICE_NOTIF_ID = 1001
        private const val PAGER_NOTIF_ID = 1002

        @Volatile
        var isUiVisible: Boolean = false

        private val _engineFlow = MutableStateFlow<WifiAudioEngine?>(null)
        val engineFlow: StateFlow<WifiAudioEngine?> = _engineFlow.asStateFlow()
    }

    private var engine: WifiAudioEngine? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannels()

        val newEngine = WifiAudioEngine(applicationContext).apply {
            onIncomingPage = { senderName ->
                wakeAndOpenForPage(senderName)
            }
            start()
        }
        engine = newEngine
        _engineFlow.value = newEngine
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notification = buildServiceNotification()
        val fgsType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC or
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        } else {
            0
        }
        ServiceCompat.startForeground(this, SERVICE_NOTIF_ID, notification, fgsType)
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        super.onDestroy()
        _engineFlow.value = null
        engine?.release()
        engine = null
    }

    private fun createNotificationChannels() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

        val bgChannel = NotificationChannel(
            CHANNEL_SERVICE,
            "Background Intercom & Pager",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Keeps AirWave listening for pages over Wi-Fi and Internet."
            setShowBadge(false)
        }
        manager.createNotificationChannel(bgChannel)

        val pagerChannel = NotificationChannel(
            CHANNEL_PAGER,
            "Incoming Pager Alerts",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Wakes and opens AirWave when another phone pages you."
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 220, 100, 220, 100, 320)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(pagerChannel)
    }

    private fun buildServiceNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_SERVICE)
            .setSmallIcon(android.R.drawable.stat_sys_headset)
            .setContentTitle("AirWave Intercom Active")
            .setContentText("Listening for pages over Internet & Wi-Fi")
            .setOngoing(true)
            .setContentIntent(pendingIntent)
            .build()
    }

    @Suppress("DEPRECATION")
    private fun wakeAndOpenForPage(senderName: String) {
        runCatching {
            val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
            val wakeLock = pm?.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "AirWave:PagerWake"
            )
            wakeLock?.acquire(5000L)
        }

        val wakeIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            putExtra("paged_by", senderName)
        }

        val fullScreenPendingIntent = PendingIntent.getActivity(
            this,
            1,
            wakeIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(this, CHANNEL_PAGER)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle("Incoming Page from $senderName")
            .setContentText("Tap to answer on AirWave Intercom")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(fullScreenPendingIntent)
            .setFullScreenIntent(fullScreenPendingIntent, true)
            .build()

        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        manager?.notify(PAGER_NOTIF_ID, notification)

        if (!isUiVisible) {
            runCatching {
                startActivity(wakeIntent)
            }
        }
    }
}
