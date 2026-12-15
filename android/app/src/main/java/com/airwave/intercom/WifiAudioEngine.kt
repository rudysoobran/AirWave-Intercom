package com.airwave.intercom

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.ToneGenerator
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.min
import kotlin.math.sqrt

data class WifiPeer(
    val id: String,
    val name: String,
    val address: InetAddress,
    val port: Int,
    val lastSeenMs: Long
)

class WifiAudioEngine(private val context: Context) {

    companion object {
        private const val SERVICE_TYPE = "_airwave._udp."
        private const val AUDIO_PORT = 50005
        private const val SAMPLE_RATE = 16000
        private const val FRAME_SAMPLES = 320 // 20 ms @ 16 kHz
        private const val FRAME_BYTES = FRAME_SAMPLES * 2 // 16-bit PCM

        private const val PACKET_AUDIO: Byte = 0x01
        private const val PACKET_RING: Byte = 0x02
        private const val PACKET_HELLO: Byte = 0x03

        private const val PEER_TIMEOUT_MS = 12000L
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val nsdManager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    private val connectivityManager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager

    val deviceName: String = Build.MODEL.orEmpty().ifBlank { "Android" }.take(22)
    private val instanceId: String = "${deviceName.replace(" ", "-")}-${(System.currentTimeMillis() % 10000)}"

    @Volatile
    private var cachedLocalIps: Set<String> = emptySet()
    private val discoveredPeers = ConcurrentHashMap<String, WifiPeer>()
    private var multicastLock: WifiManager.MulticastLock? = null
    private var socket: DatagramSocket? = null
    private var audioTrack: AudioTrack? = null
    private var audioRecord: AudioRecord? = null
    private var echoCanceler: AcousticEchoCanceler? = null
    private var noiseSuppressor: NoiseSuppressor? = null

    private var registrationListener: NsdManager.RegistrationListener? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null

    private var rxJob: Job? = null
    private var txJob: Job? = null
    private var beaconJob: Job? = null

    private val _peers = MutableStateFlow<List<WifiPeer>>(emptyList())
    val peers: StateFlow<List<WifiPeer>> = _peers.asStateFlow()

    private val _isTransmitting = MutableStateFlow(false)
    val isTransmitting: StateFlow<Boolean> = _isTransmitting.asStateFlow()

    private val _isDuplexLive = MutableStateFlow(false)
    val isDuplexLive: StateFlow<Boolean> = _isDuplexLive.asStateFlow()

    private val _isSpeakerphone = MutableStateFlow(true)
    val isSpeakerphone: StateFlow<Boolean> = _isSpeakerphone.asStateFlow()

    private val _txLevel = MutableStateFlow(0f)
    val txLevel: StateFlow<Float> = _txLevel.asStateFlow()

    private val _rxLevel = MutableStateFlow(0f)
    val rxLevel: StateFlow<Float> = _rxLevel.asStateFlow()

    private val _activeTalker = MutableStateFlow<String?>(null)
    val activeTalker: StateFlow<String?> = _activeTalker.asStateFlow()

    private val _lastRingFrom = MutableStateFlow<String?>(null)
    val lastRingFrom: StateFlow<String?> = _lastRingFrom.asStateFlow()

    private val _networkStatus = MutableStateFlow("Scanning Wi-Fi...")
    val networkStatus: StateFlow<String> = _networkStatus.asStateFlow()

    private val _localIp = MutableStateFlow("...")
    val localIp: StateFlow<String> = _localIp.asStateFlow()

    private var started = false
    private var lastRxAudioMs = 0L

    fun start() {
        if (started) return
        started = true

        acquireMulticastLock()
        updateNetworkSummary()
        openSocket()
        setupAudioOutput()
        startReceiveLoop()
        startBeaconLoop()
        registerNsdService()
        startNsdDiscovery()
    }

    fun refreshDiscovery() {
        updateNetworkSummary()
        stopNsd()
        registerNsdService()
        startNsdDiscovery()
        sendHelloBroadcast()
    }

    fun setDuplexLive(live: Boolean) {
        _isDuplexLive.value = live
        if (live) {
            startTransmit()
        } else {
            stopTransmit()
        }
    }

    fun toggleSpeakerphone() {
        val next = !_isSpeakerphone.value
        _isSpeakerphone.value = next
        applyAudioRouting(next)
    }

    @SuppressLint("MissingPermission")
    fun startTransmit() {
        if (_isTransmitting.value) return
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            return
        }

        _isTransmitting.value = true
        txJob?.cancel()
        txJob = scope.launch {
            val minBuffer = AudioRecord.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            ).coerceAtLeast(FRAME_BYTES * 4)

            val recorder = try {
                AudioRecord(
                    MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                    SAMPLE_RATE,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    minBuffer
                )
            } catch (_: Throwable) {
                _isTransmitting.value = false
                return@launch
            }

            if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                recorder.release()
                _isTransmitting.value = false
                return@launch
            }

            audioRecord = recorder
            attachAudioEffects(recorder.audioSessionId)

            val readBuffer = ByteArray(FRAME_BYTES)
            val packetBuffer = ByteArray(FRAME_BYTES + 1)
            packetBuffer[0] = PACKET_AUDIO

            try {
                recorder.startRecording()
                while (isActive && _isTransmitting.value) {
                    val read = recorder.read(readBuffer, 0, FRAME_BYTES)
                    if (read > 0) {
                        _txLevel.value = computePcmLevel(readBuffer, read)
                        System.arraycopy(readBuffer, 0, packetBuffer, 1, read)
                        sendToPeers(packetBuffer, read + 1)
                    }
                }
            } catch (_: Throwable) {
            } finally {
                _txLevel.value = 0f
                runCatching {
                    recorder.stop()
                    recorder.release()
                }
                releaseAudioEffects()
                audioRecord = null
            }
        }
    }

    fun stopTransmit() {
        _isTransmitting.value = false
        _txLevel.value = 0f
        txJob?.cancel()
        txJob = null
    }

    fun ringPeers() {
        scope.launch {
            val nameBytes = deviceName.toByteArray(Charsets.UTF_8)
            val payload = ByteArray(1 + nameBytes.size)
            payload[0] = PACKET_RING
            System.arraycopy(nameBytes, 0, payload, 1, nameBytes.size)
            sendToPeers(payload, payload.size)
        }
    }

    fun release() {
        started = false
        stopTransmit()
        rxJob?.cancel()
        beaconJob?.cancel()
        stopNsd()
        runCatching { socket?.close() }
        socket = null
        runCatching {
            audioTrack?.stop()
            audioTrack?.release()
        }
        audioTrack = null
        runCatching {
            if (multicastLock?.isHeld == true) {
                multicastLock?.release()
            }
        }
        multicastLock = null
        scope.cancel()
    }

    private fun acquireMulticastLock() {
        runCatching {
            if (multicastLock == null) {
                multicastLock = wifiManager?.createMulticastLock("AirWaveIntercom")?.apply {
                    setReferenceCounted(false)
                    acquire()
                }
            }
        }
    }

    private fun openSocket() {
        runCatching {
            socket?.close()
            socket = DatagramSocket(AUDIO_PORT).apply {
                reuseAddress = true
                broadcast = true
            }
        }
    }

    private fun setupAudioOutput() {
        val minBuf = AudioTrack.getMinBufferSize(
            SAMPLE_RATE,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(FRAME_BYTES * 4)

        val attributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()

        val format = AudioFormat.Builder()
            .setSampleRate(SAMPLE_RATE)
            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .build()

        audioTrack = AudioTrack.Builder()
            .setAudioAttributes(attributes)
            .setAudioFormat(format)
            .setBufferSizeInBytes(minBuf)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
            .apply { play() }

        applyAudioRouting(_isSpeakerphone.value)
    }

    @Suppress("DEPRECATION")
    private fun applyAudioRouting(speakerphone: Boolean) {
        runCatching {
            audioManager?.mode = AudioManager.MODE_IN_COMMUNICATION
            audioManager?.isSpeakerphoneOn = speakerphone
        }
    }

    private fun attachAudioEffects(sessionId: Int) {
        runCatching {
            if (AcousticEchoCanceler.isAvailable()) {
                echoCanceler = AcousticEchoCanceler.create(sessionId)?.apply { enabled = true }
            }
            if (NoiseSuppressor.isAvailable()) {
                noiseSuppressor = NoiseSuppressor.create(sessionId)?.apply { enabled = true }
            }
        }
    }

    private fun releaseAudioEffects() {
        runCatching { echoCanceler?.release() }
        echoCanceler = null
        runCatching { noiseSuppressor?.release() }
        noiseSuppressor = null
    }

    private fun startReceiveLoop() {
        rxJob?.cancel()
        rxJob = scope.launch {
            val buffer = ByteArray(2048)

            while (isActive) {
                val udpSocket = socket ?: break
                val packet = DatagramPacket(buffer, buffer.size)
                try {
                    udpSocket.receive(packet)
                } catch (_: Throwable) {
                    if (!isActive) break
                    continue
                }

                val senderAddress = packet.address ?: continue
                if (cachedLocalIps.contains(senderAddress.hostAddress)) continue
                if (packet.length <= 0) continue

                when (buffer[0]) {
                    PACKET_AUDIO -> {
                        val pcmLen = packet.length - 1
                        if (pcmLen > 0) {
                            audioTrack?.write(buffer, 1, pcmLen)
                            _rxLevel.value = computePcmLevel(buffer, pcmLen, offset = 1)
                            lastRxAudioMs = System.currentTimeMillis()
                            val peer = discoveredPeers.values.firstOrNull {
                                it.address.hostAddress == senderAddress.hostAddress
                            }
                            _activeTalker.value = peer?.name ?: senderAddress.hostAddress
                        }
                    }

                    PACKET_RING -> {
                        val senderName = if (packet.length > 1) {
                            String(buffer, 1, packet.length - 1, Charsets.UTF_8)
                        } else {
                            senderAddress.hostAddress ?: "Nearby Phone"
                        }
                        _lastRingFrom.value = senderName
                        playRingChime()
                        vibrateAlert()
                        launch {
                            delay(3500)
                            if (_lastRingFrom.value == senderName) {
                                _lastRingFrom.value = null
                            }
                        }
                    }

                    PACKET_HELLO -> {
                        val peerName = if (packet.length > 1) {
                            String(buffer, 1, packet.length - 1, Charsets.UTF_8)
                        } else {
                            "Phone (${senderAddress.hostAddress})"
                        }
                        val key = senderAddress.hostAddress ?: continue
                        discoveredPeers[key] = WifiPeer(
                            id = key,
                            name = peerName,
                            address = senderAddress,
                            port = AUDIO_PORT,
                            lastSeenMs = System.currentTimeMillis()
                        )
                        publishPeers()
                    }
                }
            }
        }
    }

    private fun startBeaconLoop() {
        beaconJob?.cancel()
        beaconJob = scope.launch {
            while (isActive) {
                updateNetworkSummary()
                sendHelloBroadcast()
                val now = System.currentTimeMillis()

                // Decay RX level when remote talker stops
                if (now - lastRxAudioMs > 280L) {
                    _rxLevel.value = 0f
                    _activeTalker.value = null
                }

                // Prune stale peers that left Wi-Fi
                var changed = false
                val iterator = discoveredPeers.entries.iterator()
                while (iterator.hasNext()) {
                    val entry = iterator.next()
                    if (now - entry.value.lastSeenMs > PEER_TIMEOUT_MS) {
                        iterator.remove()
                        changed = true
                    }
                }
                if (changed) {
                    publishPeers()
                }
                delay(2500)
            }
        }
    }

    private fun sendHelloBroadcast() {
        val udpSocket = socket ?: return
        runCatching {
            val nameBytes = deviceName.toByteArray(Charsets.UTF_8)
            val payload = ByteArray(1 + nameBytes.size)
            payload[0] = PACKET_HELLO
            System.arraycopy(nameBytes, 0, payload, 1, nameBytes.size)

            val broadcastAddress = getBroadcastAddress() ?: InetAddress.getByName("255.255.255.255")
            udpSocket.send(DatagramPacket(payload, payload.size, broadcastAddress, AUDIO_PORT))

            discoveredPeers.values.forEach { peer ->
                udpSocket.send(DatagramPacket(payload, payload.size, peer.address, peer.port))
            }
        }
    }

    private fun sendToPeers(data: ByteArray, length: Int) {
        val udpSocket = socket ?: return
        val peersSnapshot = discoveredPeers.values.toList()
        if (peersSnapshot.isEmpty()) {
            // Still send subnet broadcast in case a peer hasn't completed discovery yet
            runCatching {
                val broadcast = getBroadcastAddress() ?: return
                udpSocket.send(DatagramPacket(data, length, broadcast, AUDIO_PORT))
            }
            return
        }
        peersSnapshot.forEach { peer ->
            runCatching {
                udpSocket.send(DatagramPacket(data, length, peer.address, peer.port))
            }
        }
    }

    private fun registerNsdService() {
        val serviceInfo = NsdServiceInfo().apply {
            serviceName = instanceId
            serviceType = SERVICE_TYPE
            port = AUDIO_PORT
        }
        val listener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(info: NsdServiceInfo) {}
            override fun onRegistrationFailed(info: NsdServiceInfo, errorCode: Int) {}
            override fun onServiceUnregistered(info: NsdServiceInfo) {}
            override fun onUnregistrationFailed(info: NsdServiceInfo, errorCode: Int) {}
        }
        registrationListener = listener
        runCatching {
            nsdManager?.registerService(serviceInfo, NsdManager.PROTOCOL_DNS_SD, listener)
        }
    }

    private fun startNsdDiscovery() {
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(regType: String) {}
            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {}
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}

            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                if (!serviceInfo.serviceType.contains("_airwave")) return
                if (serviceInfo.serviceName == instanceId) return
                resolvePeer(serviceInfo)
            }

            override fun onServiceLost(serviceInfo: NsdServiceInfo) {
                val lostName = serviceInfo.serviceName.substringBeforeLast("-")
                discoveredPeers.entries.removeIf { it.value.name == lostName }
                publishPeers()
            }
        }
        discoveryListener = listener
        runCatching {
            nsdManager?.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
        }
    }

    @Suppress("DEPRECATION")
    private fun resolvePeer(serviceInfo: NsdServiceInfo) {
        runCatching {
            nsdManager?.resolveService(serviceInfo, object : NsdManager.ResolveListener {
                override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) {}
                override fun onServiceResolved(info: NsdServiceInfo) {
                    val host = info.host ?: return
                    val key = host.hostAddress ?: return
                    if (getLocalIpv4Addresses().contains(key)) return
                    val cleanName = info.serviceName.substringBeforeLast("-")
                    discoveredPeers[key] = WifiPeer(
                        id = key,
                        name = cleanName.ifBlank { key },
                        address = host,
                        port = if (info.port > 0) info.port else AUDIO_PORT,
                        lastSeenMs = System.currentTimeMillis()
                    )
                    publishPeers()
                }
            })
        }
    }

    private fun stopNsd() {
        registrationListener?.let { listener ->
            runCatching { nsdManager?.unregisterService(listener) }
        }
        discoveryListener?.let { listener ->
            runCatching { nsdManager?.stopServiceDiscovery(listener) }
        }
        registrationListener = null
        discoveryListener = null
    }

    private fun publishPeers() {
        _peers.value = discoveredPeers.values.sortedBy { it.name }
    }

    private fun updateNetworkSummary() {
        val ips = getLocalIpv4Addresses()
        cachedLocalIps = ips
        val ip = ips.firstOrNull()
        _localIp.value = ip ?: "No IP"
        val onWifi = isWifiConnected()
        _networkStatus.value = when {
            !onWifi -> "Connect to Wi-Fi"
            discoveredPeers.isNotEmpty() -> "Auto-linked on Wi-Fi"
            else -> "Ready on Wi-Fi ($ip)"
        }
    }

    private fun isWifiConnected(): Boolean {
        val cm = connectivityManager ?: return false
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
    }

    private fun getLocalIpv4Addresses(): Set<String> {
        val addresses = mutableSetOf<String>()
        runCatching {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return addresses
            for (iface in interfaces) {
                if (iface.isLoopback || !iface.isUp) continue
                for (addr in iface.inetAddresses) {
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        addr.hostAddress?.let { addresses.add(it) }
                    }
                }
            }
        }
        return addresses
    }

    private fun getBroadcastAddress(): InetAddress? {
        runCatching {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
            for (iface in interfaces) {
                if (iface.isLoopback || !iface.isUp) continue
                for (interfaceAddress in iface.interfaceAddresses) {
                    val addr = interfaceAddress.address
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        return interfaceAddress.broadcast
                    }
                }
            }
        }
        return null
    }

    private fun computePcmLevel(bytes: ByteArray, length: Int, offset: Int = 0): Float {
        if (length < 2) return 0f
        val sampleCount = (length / 2).coerceAtLeast(1)
        val buffer = ByteBuffer.wrap(bytes, offset, sampleCount * 2).order(ByteOrder.LITTLE_ENDIAN)
        var sumSq = 0.0
        for (i in 0 until sampleCount) {
            val sample = buffer.short.toDouble() / 32768.0
            sumSq += sample * sample
        }
        val rms = sqrt(sumSq / sampleCount)
        return min(1f, (rms * 4.5).toFloat())
    }

    private fun playRingChime() {
        runCatching {
            val tone = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 85)
            tone.startTone(ToneGenerator.TONE_PROP_BEEP2, 320)
            scope.launch {
                delay(450)
                runCatching { tone.release() }
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun vibrateAlert() {
        runCatching {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                manager?.defaultVibrator
            } else {
                context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            } ?: return
            vibrator.vibrate(VibrationEffect.createOneShot(180, VibrationEffect.DEFAULT_AMPLITUDE))
        }
    }
}
