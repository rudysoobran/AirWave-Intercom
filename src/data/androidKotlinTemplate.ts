export interface KotlinSourceFile {
  filename: string;
  description: string;
  code: string;
}

export const ANDROID_KOTLIN_FILES: KotlinSourceFile[] = [
  {
    filename: 'AndroidManifest.xml',
    description: 'Wi-Fi, multicast discovery (NSD), and microphone permissions for Android 10–15.',
    code: `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <application
        android:allowBackup="true"
        android:label="AirWave WiFi Intercom"
        android:theme="@style/Theme.Material3.DayNight.NoActionBar">
        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>`,
  },
  {
    filename: 'WifiAudioEngine.kt',
    description: 'Zero-internet peer-to-peer UDP PCM audio streamer + Android NSD (mDNS) local discovery.',
    code: `package com.airwave.intercom

import android.annotation.SuppressLint
import android.content.Context
import android.media.*
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import kotlinx.coroutines.*
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

class WifiAudioEngine(private val context: Context) {
    companion object {
        const val SERVICE_TYPE = "_airwave._udp."
        const val SAMPLE_RATE = 16000
        const val AUDIO_PORT = 50005
    }

    private val nsdManager = context.getSystemService(Context.NSD_SERVICE) as NsdManager
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private var socket: DatagramSocket? = null
    private var isTransmitting = false

    fun startDiscoveryAndListener(deviceName: String, onPeerFound: (String, InetAddress, Int) -> Unit) {
        socket = DatagramSocket(AUDIO_PORT)

        // 1. Register this phone on local Wi-Fi via mDNS / NSD
        val serviceInfo = NsdServiceInfo().apply {
            serviceName = deviceName
            serviceType = SERVICE_TYPE
            port = AUDIO_PORT
        }
        nsdManager.registerService(serviceInfo, NsdManager.PROTOCOL_DNS_SD, object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(info: NsdServiceInfo) {}
            override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) {}
            override fun onServiceUnregistered(info: NsdServiceInfo) {}
            override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) {}
        })

        // 2. Discover nearby Android phones on the same Wi-Fi router
        nsdManager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, object : NsdManager.DiscoveryListener {
            override fun onServiceFound(service: NsdServiceInfo) {
                if (service.serviceName == deviceName) return
                nsdManager.resolveService(service, object : NsdManager.ResolveListener {
                    override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) {}
                    override fun onServiceResolved(resolved: NsdServiceInfo) {
                        onPeerFound(resolved.serviceName, resolved.host, resolved.port)
                    }
                })
            }
            override fun onDiscoveryStarted(regType: String) {}
            override fun onServiceLost(service: NsdServiceInfo) {}
            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {}
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
        })

        // 3. Play incoming UDP PCM voice packets
        scope.launch {
            val minBuf = AudioTrack.getMinBufferSize(
                SAMPLE_RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT
            )
            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(SAMPLE_RATE)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(minBuf)
                .build()
            track.play()

            val packetBuf = ByteArray(1024)
            val packet = DatagramPacket(packetBuf, packetBuf.size)
            while (isActive) {
                socket?.receive(packet)
                track.write(packet.data, 0, packet.length)
            }
        }
    }

    @SuppressLint("MissingPermission")
    fun startTransmit(targetHost: InetAddress, targetPort: Int = AUDIO_PORT) {
        if (isTransmitting) return
        isTransmitting = true
        scope.launch {
            val minBuf = AudioRecord.getMinBufferSize(
                SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT
            )
            val recorder = AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minBuf
            )
            recorder.startRecording()
            val frame = ByteArray(640)
            while (isActive && isTransmitting) {
                val read = recorder.read(frame, 0, frame.size)
                if (read > 0) {
                    socket?.send(DatagramPacket(frame, read, targetHost, targetPort))
                }
            }
            recorder.stop()
            recorder.release()
        }
    }

    fun stopTransmit() {
        isTransmitting = false
    }

    fun shutdown() {
        isTransmitting = false
        scope.cancel()
        socket?.close()
    }
}`,
  },
  {
    filename: 'MainActivity.kt',
    description: 'Jetpack Compose push-to-talk screen wired to WifiAudioEngine.',
    code: `package com.airwave.intercom

import android.Manifest
import android.os.Bundle
import android.view.MotionEvent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInteropFilter
import androidx.compose.ui.unit.dp
import java.net.InetAddress

class MainActivity : ComponentActivity() {
    private lateinit var engine: WifiAudioEngine

    @OptIn(ExperimentalComposeUiApi::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        engine = WifiAudioEngine(this)

        val micLauncher = registerForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { /* Granted */ }
        micLauncher.launch(Manifest.permission.RECORD_AUDIO)

        setContent {
            var peers by remember { mutableStateOf(listOf<Triple<String, InetAddress, Int>>()) }
            var selectedPeer by remember { mutableStateOf<Triple<String, InetAddress, Int>?>(null) }

            LaunchedEffect(Unit) {
                engine.startDiscoveryAndListener(android.os.Build.MODEL) { name, host, port ->
                    peers = (peers + Triple(name, host, port)).distinctBy { it.second }
                    if (selectedPeer == null) selectedPeer = peers.firstOrNull()
                }
            }

            Surface(modifier = Modifier.fillMaxSize()) {
                Column(
                    modifier = Modifier.fillMaxSize().padding(24.dp),
                    verticalArrangement = Arrangement.SpaceBetween,
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text("AirWave Wi-Fi Intercom", style = MaterialTheme.typography.headlineSmall)
                    Text(
                        selectedPeer?.let { "Connected to \${it.first}" } ?: "Scanning Wi-Fi...",
                        style = MaterialTheme.typography.bodyLarge
                    )
                    Button(
                        onClick = {},
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(88.dp)
                            .pointerInteropFilter { event ->
                                when (event.action) {
                                    MotionEvent.ACTION_DOWN -> selectedPeer?.let {
                                        engine.startTransmit(it.second, it.third)
                                    }
                                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> engine.stopTransmit()
                                }
                                true
                            }
                    ) {
                        Text("HOLD TO TALK")
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        engine.shutdown()
        super.onDestroy()
    }
}`,
  },
];
