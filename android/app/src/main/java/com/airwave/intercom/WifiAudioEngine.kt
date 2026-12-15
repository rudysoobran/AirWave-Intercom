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
import android.speech.tts.TextToSpeech
import android.util.Base64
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
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.math.min
import kotlin.math.sqrt
import kotlin.random.Random

data class WifiPeer(
    val id: String,
    val phoneId: String = "",
    val name: String,
    val address: InetAddress,
    val port: Int,
    val lastSeenMs: Long,
    val source: String = "Wi-Fi"
)

data class OnlineDirectoryPeer(
    val id: String,
    val phoneId: String,
    val name: String,
    val channel: String?,
    val sameNetwork: Boolean
)

class WifiAudioEngine(private val context: Context) {

    companion object {
        private const val SERVICE_TYPE = "_airwave._udp."
        private const val AUDIO_PORT = 50005
        private const val SAMPLE_RATE = 16000
        private const val FRAME_SAMPLES = 320 // 20 ms @ 16 kHz
        private const val FRAME_BYTES = FRAME_SAMPLES * 2 // 16-bit PCM

        private const val PACKET_AUDIO: Byte = 0x01
        private const val PACKET_PAGE: Byte = 0x02
        private const val PACKET_HELLO: Byte = 0x03

        private const val PEER_TIMEOUT_MS = 12000L
        private const val INTERNET_CHANNEL = "AIRWAVE-NET"
        private const val DEFAULT_WS_URL =
            "wss://ais-pre-ge77kjehvkgrzapzp43khd-610505957912.us-east1.run.app/ws"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val nsdManager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
    private val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    private val connectivityManager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager

    private val httpClient = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .connectTimeout(10, TimeUnit.SECONDS)
        .build()

    private val prefs = context.getSharedPreferences("airwave_prefs", Context.MODE_PRIVATE)

    private val initialIdentity: Pair<String, String> = run {
        val existingId = prefs.getString("phone_id", null)?.filter { it.isDigit() }?.take(2)
        val pid = if (existingId != null && existingId.length == 2) {
            existingId
        } else {
            val generated = Random.nextInt(10, 100).toString()
            prefs.edit().putString("phone_id", generated).apply()
            generated
        }
        val modelPrefix = Build.MODEL.orEmpty().ifBlank { "Android" }.replace(" ", "").take(12)
        val existingName = prefs.getString("device_name", null)?.trim()
        val uname = if (!existingName.isNullOrEmpty()) {
            existingName
        } else {
            val generatedName = "$modelPrefix-$pid"
            prefs.edit().putString("device_name", generatedName).apply()
            generatedName
        }
        pid to uname
    }

    private val instanceId: String = "${initialIdentity.second.replace(" ", "-")}-${(System.currentTimeMillis() % 10000)}"

    @Volatile
    private var cachedLocalIps: Set<String> = emptySet()
    private val udpPeers = ConcurrentHashMap<String, WifiPeer>()
    private val internetPeers = ConcurrentHashMap<String, WifiPeer>()
    private val localWsIds = ConcurrentHashMap.newKeySet<String>()

    private var multicastLock: WifiManager.MulticastLock? = null
    private var socket: DatagramSocket? = null
    private var webSocket: WebSocket? = null
    @Volatile
    private var internetConnected = false
    @Volatile
    private var selfWsId: String = ""
    @Volatile
    private var activeChannel: String = INTERNET_CHANNEL

    private var textToSpeech: TextToSpeech? = null
    @Volatile
    private var ttsReady = false

    private var audioTrack: AudioTrack? = null
    private var audioRecord: AudioRecord? = null
    private var echoCanceler: AcousticEchoCanceler? = null
    private var noiseSuppressor: NoiseSuppressor? = null

    private var registrationListener: NsdManager.RegistrationListener? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null

    private var rxJob: Job? = null
    private var txJob: Job? = null
    private var beaconJob: Job? = null
    private var wsReconnectJob: Job? = null

    var onIncomingPage: ((String) -> Unit)? = null

    private val _phoneId = MutableStateFlow(initialIdentity.first)
    val phoneId: StateFlow<String> = _phoneId.asStateFlow()

    private val _deviceName = MutableStateFlow(initialIdentity.second)
    val deviceName: StateFlow<String> = _deviceName.asStateFlow()

    private val _peers = MutableStateFlow<List<WifiPeer>>(emptyList())
    val peers: StateFlow<List<WifiPeer>> = _peers.asStateFlow()

    private val _onlinePeers = MutableStateFlow<List<OnlineDirectoryPeer>>(emptyList())
    val onlinePeers: StateFlow<List<OnlineDirectoryPeer>> = _onlinePeers.asStateFlow()

    private val _partyNotice = MutableStateFlow<String?>(null)
    val partyNotice: StateFlow<String?> = _partyNotice.asStateFlow()

    private val _currentChannel = MutableStateFlow(INTERNET_CHANNEL)
    val currentChannel: StateFlow<String> = _currentChannel.asStateFlow()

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

    private val _lastPageFrom = MutableStateFlow<String?>(null)
    val lastPageFrom: StateFlow<String?> = _lastPageFrom.asStateFlow()

    private val _networkStatus = MutableStateFlow("Connecting Internet & Wi-Fi...")
    val networkStatus: StateFlow<String> = _networkStatus.asStateFlow()

    private val _localIp = MutableStateFlow("...")
    val localIp: StateFlow<String> = _localIp.asStateFlow()

    private var started = false
    private var lastRxAudioMs = 0L
    private var lastPageAlertMs = 0L

    fun start() {
        if (started) return
        started = true

        initTextToSpeech()
        acquireMulticastLock()
        updateNetworkSummary()
        openSocket()
        setupAudioOutput()
        startReceiveLoop()
        startBeaconLoop()
        registerNsdService()
        startNsdDiscovery()
        connectInternetSocket()
    }

    fun refreshDiscovery() {
        updateNetworkSummary()
        stopNsd()
        registerNsdService()
        startNsdDiscovery()
        sendHelloBroadcast()
        if (!internetConnected) {
            connectInternetSocket()
        }
    }

    fun dismissPage() {
        _lastPageFrom.value = null
    }

    fun dismissPartyNotice() {
        _partyNotice.value = null
    }

    fun updatePhoneId(rawId: String) {
        val digits = rawId.filter { it.isDigit() }.take(2)
        _phoneId.value = digits
        if (digits.length == 2) {
            prefs.edit().putString("phone_id", digits).apply()
            if (internetConnected) {
                val json = JSONObject().apply {
                    put("type", "peer:update")
                    put("phoneId", digits)
                }
                webSocket?.send(json.toString())
            }
        }
    }

    fun updateDeviceName(rawName: String) {
        val cleaned = rawName.take(28)
        _deviceName.value = cleaned
        val trimmed = cleaned.trim()
        if (trimmed.isNotEmpty()) {
            prefs.edit().putString("device_name", trimmed).apply()
            if (internetConnected) {
                val json = JSONObject().apply {
                    put("type", "peer:update")
                    put("name", trimmed)
                }
                webSocket?.send(json.toString())
            }
        }
    }

    fun addPartyByPhoneId(rawTargetId: String) {
        val digits = rawTargetId.filter { it.isDigit() }.take(2)
        if (digits.isEmpty()) {
            _partyNotice.value = "Enter a 2-digit Phone ID to add."
            return
        }
        val padded = digits.padStart(2, '0')
        if (!internetConnected) {
            _partyNotice.value = "Connect to Internet to add Phone ID $padded."
            return
        }
        val json = JSONObject().apply {
            put("type", "party:add")
            put("targetPhoneId", padded)
        }
        webSocket?.send(json.toString())
    }

    fun setDuplexLive(live: Boolean) {
        _isDuplexLive.value = live
        sendWsPeerUpdate(mode = if (live) "duplex" else "ptt", isTalking = false, isMuted = !live)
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
        sendWsPeerUpdate(isTalking = true)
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
                        sendToUdpPeers(packetBuffer, read + 1)
                        sendPcmOverInternet(readBuffer, read)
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
        sendWsPeerUpdate(isTalking = false)
    }

    fun pagePeers() {
        scope.launch {
            val senderLabel = "${_phoneId.value} · ${_deviceName.value}".trim()
            val nameBytes = senderLabel.toByteArray(Charsets.UTF_8)
            val payload = ByteArray(1 + nameBytes.size)
            payload[0] = PACKET_PAGE
            System.arraycopy(nameBytes, 0, payload, 1, nameBytes.size)
            sendToUdpPeers(payload, payload.size)

            val wsPayload = JSONObject().apply {
                put("type", "channel:nudge")
                put("text", "AirWave Page")
                put("kind", "page")
            }
            webSocket?.send(wsPayload.toString())
        }
    }

    fun release() {
        started = false
        stopTransmit()
        rxJob?.cancel()
        beaconJob?.cancel()
        wsReconnectJob?.cancel()
        stopNsd()
        runCatching {
            textToSpeech?.stop()
            textToSpeech?.shutdown()
        }
        textToSpeech = null
        ttsReady = false
        runCatching { webSocket?.close(1000, "Service stopped") }
        webSocket = null
        internetConnected = false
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

    private fun connectInternetSocket() {
        if (!started) return
        wsReconnectJob?.cancel()
        runCatching { webSocket?.cancel() }

        val request = Request.Builder().url(DEFAULT_WS_URL).build()
        webSocket = httpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                internetConnected = true
                val joinMsg = JSONObject().apply {
                    put("type", "channel:join")
                    put("channel", activeChannel)
                    put("phoneId", _phoneId.value)
                    put("name", _deviceName.value.ifBlank { "Android-${_phoneId.value}" })
                    put("isPublic", true)
                    put("mode", if (_isDuplexLive.value) "duplex" else "ptt")
                }
                ws.send(joinMsg.toString())
                updateNetworkSummary()
            }

            override fun onMessage(ws: WebSocket, text: String) {
                handleWsMessage(text)
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                internetConnected = false
                internetPeers.clear()
                _onlinePeers.value = emptyList()
                publishPeers()
                updateNetworkSummary()
                scheduleInternetReconnect()
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                internetConnected = false
                internetPeers.clear()
                _onlinePeers.value = emptyList()
                publishPeers()
                updateNetworkSummary()
                scheduleInternetReconnect()
            }
        })
    }

    private fun scheduleInternetReconnect() {
        if (!started) return
        wsReconnectJob?.cancel()
        wsReconnectJob = scope.launch {
            delay(3200)
            if (started && !internetConnected) {
                connectInternetSocket()
            }
        }
    }

    private fun handleWsMessage(raw: String) {
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return
        when (json.optString("type")) {
            "session:init" -> {
                selfWsId = json.optString("peerId")
                val reg = JSONObject().apply {
                    put("type", "peer:register")
                    put("phoneId", _phoneId.value)
                    put("name", _deviceName.value.ifBlank { "Android-${_phoneId.value}" })
                }
                webSocket?.send(reg.toString())
                parseOnlinePeers(json.optJSONArray("onlinePeers"))
            }

            "identity:assigned" -> {
                val assignedId = json.optString("phoneId").filter { it.isDigit() }.take(2)
                if (assignedId.length == 2) {
                    _phoneId.value = assignedId
                    prefs.edit().putString("phone_id", assignedId).apply()
                }
            }

            "lobby:online" -> {
                parseOnlinePeers(json.optJSONArray("peers"))
            }

            "party:status" -> {
                _partyNotice.value = json.optString("message").ifBlank { null }
            }

            "party:error" -> {
                _partyNotice.value = json.optString("message").ifBlank { null }
            }

            "party:invited" -> {
                val fromPid = json.optString("fromPhoneId")
                val fromName = json.optString("fromName", "Phone")
                _partyNotice.value = if (fromPid.isNotBlank()) {
                    "Linked with $fromPid · $fromName"
                } else {
                    "Linked with $fromName"
                }
            }

            "channel:joined" -> {
                val joinedChannel = json.optString("channel", activeChannel)
                if (joinedChannel.isNotBlank()) {
                    activeChannel = joinedChannel
                    _currentChannel.value = joinedChannel
                }
                internetPeers.clear()
                val arr = json.optJSONArray("peers")
                if (arr != null) {
                    val now = System.currentTimeMillis()
                    for (i in 0 until arr.length()) {
                        val p = arr.optJSONObject(i) ?: continue
                        val pid = p.optString("id")
                        if (pid.isBlank()) continue
                        internetPeers["net-$pid"] = WifiPeer(
                            id = "net-$pid",
                            phoneId = p.optString("phoneId", ""),
                            name = p.optString("name", "Phone"),
                            address = InetAddress.getLoopbackAddress(),
                            port = 0,
                            lastSeenMs = now,
                            source = "Internet"
                        )
                    }
                }
                publishPeers()
                updateNetworkSummary()
            }

            "peer:joined" -> {
                val p = json.optJSONObject("peer") ?: return
                val pid = p.optString("id")
                if (pid.isBlank()) return
                internetPeers["net-$pid"] = WifiPeer(
                    id = "net-$pid",
                    phoneId = p.optString("phoneId", ""),
                    name = p.optString("name", "Phone"),
                    address = InetAddress.getLoopbackAddress(),
                    port = 0,
                    lastSeenMs = System.currentTimeMillis(),
                    source = "Internet"
                )
                publishPeers()
                updateNetworkSummary()
            }

            "peer:updated" -> {
                val p = json.optJSONObject("peer") ?: return
                val pid = p.optString("id")
                if (pid.isBlank()) return
                val existing = internetPeers["net-$pid"] ?: return
                internetPeers["net-$pid"] = existing.copy(
                    phoneId = p.optString("phoneId", existing.phoneId),
                    name = p.optString("name", existing.name),
                    lastSeenMs = System.currentTimeMillis()
                )
                publishPeers()
            }

            "peer:left" -> {
                val pid = json.optString("peerId")
                if (pid.isNotBlank()) {
                    internetPeers.remove("net-$pid")
                    publishPeers()
                    updateNetworkSummary()
                }
            }

            "audio:frame" -> {
                val fromId = json.optString("fromPeerId")
                if (fromId == selfWsId || localWsIds.contains(fromId)) return
                val b64 = json.optString("data")
                if (b64.isBlank()) return
                val pcm = runCatching { Base64.decode(b64, Base64.DEFAULT) }.getOrNull() ?: return
                if (pcm.isNotEmpty()) {
                    audioTrack?.write(pcm, 0, pcm.size)
                    _rxLevel.value = computePcmLevel(pcm, pcm.size)
                    lastRxAudioMs = System.currentTimeMillis()
                    val fromPhoneId = json.optString("fromPhoneId")
                    val fromName = json.optString("fromName", "Internet Phone")
                    _activeTalker.value = if (fromPhoneId.isNotBlank()) "$fromPhoneId · $fromName" else fromName
                }
            }

            "channel:nudge" -> {
                val fromId = json.optString("fromPeerId")
                if (fromId == selfWsId) return
                val kind = json.optString("kind")
                if (kind == "page" || kind == "alert") {
                    val fromPid = json.optString("fromPhoneId")
                    val fromName = json.optString("fromName", "Remote Phone")
                    val label = if (fromPid.isNotBlank()) "$fromPid · $fromName" else fromName
                    handleIncomingPage(label)
                }
            }
        }
    }

    private fun parseOnlinePeers(arr: org.json.JSONArray?) {
        if (arr == null) return
        val list = mutableListOf<OnlineDirectoryPeer>()
        for (i in 0 until arr.length()) {
            val item = arr.optJSONObject(i) ?: continue
            val id = item.optString("id")
            val pid = item.optString("phoneId")
            val name = item.optString("name", "Phone")
            if (id.isNotBlank() && pid.isNotBlank()) {
                val ch = if (item.isNull("channel")) null else item.optString("channel").ifBlank { null }
                list.add(
                    OnlineDirectoryPeer(
                        id = id,
                        phoneId = pid,
                        name = name,
                        channel = ch,
                        sameNetwork = item.optBoolean("sameNetwork", false)
                    )
                )
            }
        }
        _onlinePeers.value = list
    }

    private fun sendWsPeerUpdate(
        mode: String? = null,
        isTalking: Boolean? = null,
        isMuted: Boolean? = null
    ) {
        if (!internetConnected) return
        val json = JSONObject().apply {
            put("type", "peer:update")
            if (mode != null) put("mode", mode)
            if (isTalking != null) put("isTalking", isTalking)
            if (isMuted != null) put("isMuted", isMuted)
        }
        webSocket?.send(json.toString())
    }

    private fun sendPcmOverInternet(pcmBytes: ByteArray, length: Int) {
        if (!internetConnected || internetPeers.isEmpty()) return
        val encoded = Base64.encodeToString(pcmBytes, 0, length, Base64.NO_WRAP)
        val payload = JSONObject().apply {
            put("type", "audio:frame")
            put("data", encoded)
        }
        webSocket?.send(payload.toString())
    }

    private fun handleIncomingPage(senderName: String) {
        val now = System.currentTimeMillis()
        if (now - lastPageAlertMs < 1500L) return
        lastPageAlertMs = now
        _lastPageFrom.value = senderName
        playPagerChime()
        vibratePager()
        speakAirWavePage()
        onIncomingPage?.invoke(senderName)
    }

    private fun initTextToSpeech() {
        runCatching {
            textToSpeech = TextToSpeech(context.applicationContext) { status ->
                if (status == TextToSpeech.SUCCESS) {
                    runCatching {
                        textToSpeech?.language = Locale.US
                        textToSpeech?.setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ALARM)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build()
                        )
                        ttsReady = true
                    }
                }
            }
        }
    }

    private fun speakAirWavePage() {
        if (!ttsReady) return
        scope.launch {
            delay(260)
            runCatching {
                textToSpeech?.speak(
                    "AirWave Page",
                    TextToSpeech.QUEUE_FLUSH,
                    null,
                    "airwave_page_${System.currentTimeMillis()}"
                )
            }
        }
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
                            val peer = udpPeers.values.firstOrNull {
                                it.address.hostAddress == senderAddress.hostAddress
                            }
                            _activeTalker.value = peer?.name ?: senderAddress.hostAddress
                        }
                    }

                    PACKET_PAGE -> {
                        val senderName = if (packet.length > 1) {
                            String(buffer, 1, packet.length - 1, Charsets.UTF_8)
                        } else {
                            senderAddress.hostAddress ?: "Nearby Phone"
                        }
                        handleIncomingPage(senderName)
                    }

                    PACKET_HELLO -> {
                        val rawHello = if (packet.length > 1) {
                            String(buffer, 1, packet.length - 1, Charsets.UTF_8)
                        } else {
                            ""
                        }
                        val parts = rawHello.split("\n", limit = 2)
                        val peerName = parts.getOrNull(0).orEmpty().ifBlank {
                            "Phone (${senderAddress.hostAddress})"
                        }
                        val peerWsId = parts.getOrNull(1).orEmpty()
                        if (peerWsId.isNotBlank()) {
                            localWsIds.add(peerWsId)
                        }
                        val key = senderAddress.hostAddress ?: continue
                        udpPeers[key] = WifiPeer(
                            id = key,
                            name = peerName,
                            address = senderAddress,
                            port = AUDIO_PORT,
                            lastSeenMs = System.currentTimeMillis(),
                            source = "Wi-Fi"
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

                if (now - lastRxAudioMs > 280L) {
                    _rxLevel.value = 0f
                    _activeTalker.value = null
                }

                var changed = false
                val iterator = udpPeers.entries.iterator()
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
            val label = "${_phoneId.value} · ${_deviceName.value}"
            val helloText = if (selfWsId.isNotBlank()) "$label\n$selfWsId" else label
            val nameBytes = helloText.toByteArray(Charsets.UTF_8)
            val payload = ByteArray(1 + nameBytes.size)
            payload[0] = PACKET_HELLO
            System.arraycopy(nameBytes, 0, payload, 1, nameBytes.size)

            val broadcastAddress = getBroadcastAddress() ?: InetAddress.getByName("255.255.255.255")
            udpSocket.send(DatagramPacket(payload, payload.size, broadcastAddress, AUDIO_PORT))

            udpPeers.values.forEach { peer ->
                udpSocket.send(DatagramPacket(payload, payload.size, peer.address, peer.port))
            }
        }
    }

    private fun sendToUdpPeers(data: ByteArray, length: Int) {
        val udpSocket = socket ?: return
        val peersSnapshot = udpPeers.values.toList()
        if (peersSnapshot.isEmpty()) {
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
                udpPeers.entries.removeIf { it.value.name == lostName }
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
                    if (cachedLocalIps.contains(key)) return
                    val cleanName = info.serviceName.substringBeforeLast("-")
                    udpPeers[key] = WifiPeer(
                        id = key,
                        name = cleanName.ifBlank { key },
                        address = host,
                        port = if (info.port > 0) info.port else AUDIO_PORT,
                        lastSeenMs = System.currentTimeMillis(),
                        source = "Wi-Fi"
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
        val merged = (udpPeers.values + internetPeers.values).sortedBy { it.name }
        _peers.value = merged
    }

    private fun updateNetworkSummary() {
        val ips = getLocalIpv4Addresses()
        cachedLocalIps = ips
        val ip = ips.firstOrNull()
        _localIp.value = ip ?: (if (internetConnected) "Mobile/Net" else "Offline")
        val onWifi = isWifiConnected()
        val hasPeers = udpPeers.isNotEmpty() || internetPeers.isNotEmpty()
        _networkStatus.value = when {
            internetConnected && hasPeers -> "Internet + Wi-Fi Linked"
            internetConnected -> "Internet + Wi-Fi Ready"
            onWifi && hasPeers -> "Linked on Local Wi-Fi"
            onWifi -> "Local Wi-Fi Ready ($ip)"
            else -> "Connecting Internet / Wi-Fi..."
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

    private fun playPagerChime() {
        runCatching {
            val tone = ToneGenerator(AudioManager.STREAM_ALARM, 90)
            tone.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 650)
            scope.launch {
                delay(750)
                runCatching { tone.release() }
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun vibratePager() {
        runCatching {
            val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                manager?.defaultVibrator
            } else {
                context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            } ?: return
            vibrator.vibrate(
                VibrationEffect.createWaveform(longArrayOf(0, 220, 100, 220, 100, 320), -1)
            )
        }
    }
}
