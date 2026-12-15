package com.airwave.intercom

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.core.content.ContextCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import kotlin.math.sin

private const val GITHUB_DIRECT_APK_URL =
    "https://github.com/rudysoobran/AirWave-Intercom/releases/download/latest/AirWave-Intercom-debug.apk"

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        enableEdgeToEdge()

        ContextCompat.startForegroundService(
            applicationContext,
            Intent(applicationContext, IntercomService::class.java)
        )

        setContent {
            val darkTheme = isSystemInDarkTheme()
            val activeEngine by IntercomService.engineFlow.collectAsState()
            MaterialTheme(
                colorScheme = if (darkTheme) darkColorScheme() else lightColorScheme()
            ) {
                val engine = activeEngine
                if (engine != null) {
                    AirWaveIntercomScreen(engine = engine, isDark = darkTheme)
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(if (darkTheme) Color(0xFF060911) else Color(0xFFF4F6F9)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "Starting AirWave Intercom...",
                            color = if (darkTheme) Color.White else Color(0xFF0F172A),
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Medium
                        )
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        IntercomService.isUiVisible = true
    }

    override fun onPause() {
        super.onPause()
        IntercomService.isUiVisible = false
    }
}

@Composable
private fun AirWaveIntercomScreen(engine: WifiAudioEngine, isDark: Boolean) {
    val context = LocalContext.current
    var hasMicPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        )
    }
    var showQrModal by remember { mutableStateOf(false) }

    val permissionsLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        if (results.containsKey(Manifest.permission.RECORD_AUDIO)) {
            hasMicPermission = results[Manifest.permission.RECORD_AUDIO] == true
        }
    }

    LaunchedEffect(Unit) {
        val toRequest = mutableListOf<String>()
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            toRequest.add(Manifest.permission.RECORD_AUDIO)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            toRequest.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (toRequest.isNotEmpty()) {
            permissionsLauncher.launch(toRequest.toTypedArray())
        }
    }

    DisposableEffect(Unit) {
        onDispose { engine.stopTransmit() }
    }

    val phoneId by engine.phoneId.collectAsState()
    val deviceName by engine.deviceName.collectAsState()
    val peers by engine.peers.collectAsState()
    val onlinePeers by engine.onlinePeers.collectAsState()
    val partyNotice by engine.partyNotice.collectAsState()
    val currentChannel by engine.currentChannel.collectAsState()
    val isTransmitting by engine.isTransmitting.collectAsState()
    val isDuplexLive by engine.isDuplexLive.collectAsState()
    val isSpeakerphone by engine.isSpeakerphone.collectAsState()
    val txLevel by engine.txLevel.collectAsState()
    val rxLevel by engine.rxLevel.collectAsState()
    val activeTalker by engine.activeTalker.collectAsState()
    val lastPageFrom by engine.lastPageFrom.collectAsState()
    val networkStatus by engine.networkStatus.collectAsState()
    val localIp by engine.localIp.collectAsState()

    var addPartyIdInput by remember { mutableStateOf("") }
    val addableOnlinePeers = remember(onlinePeers, currentChannel, peers) {
        val inRoomNames = peers.map { it.name }.toSet()
        onlinePeers.filter { it.channel != currentChannel && !inRoomNames.contains(it.name) }
    }

    val pageBg = if (isDark) Color(0xFF060911) else Color(0xFFF4F6F9)
    val cardBg = if (isDark) Color(0xFF0F1522) else Color(0xFFFFFFFF)
    val cardBorder = if (isDark) Color(0xFF1E293B) else Color(0xFFE2E8F0)
    val inputBg = if (isDark) Color(0xFF161E2E) else Color(0xFFF8FAFC)
    val obsidianBg = Color(0xFF0B0F17)
    val emerald = Color(0xFF10B981)
    val orange = Color(0xFFEA580C)
    val textPrimary = if (isDark) Color(0xFFF8FAFC) else Color(0xFF0F172A)
    val textSecondary = if (isDark) Color(0xFF94A3B8) else Color(0xFF64748B)
    val segmentBg = if (isDark) Color(0xFF161E2E) else Color(0xFFE2E8F0)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(pageBg)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        // Samsung S20 One UI-style Top Header Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(18.dp))
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                modifier = Modifier.weight(1f),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                AirWaveLogoMark(modifier = Modifier.size(32.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "AirWave",
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                        color = textPrimary
                    )
                    Text(
                        text = "ID $phoneId · $deviceName · $localIp",
                        fontSize = 11.sp,
                        color = textSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (isDark) Color(0xFF1E293B) else Color(0xFFF1F5F9))
                        .border(1.dp, cardBorder, RoundedCornerShape(10.dp))
                        .clickable { showQrModal = true }
                        .padding(horizontal = 10.dp, vertical = 7.dp)
                ) {
                    Text(
                        text = "QR",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = textPrimary
                    )
                }

                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(
                            if (isSpeakerphone) {
                                if (isDark) Color(0xFF064E3B) else Color(0xFFECFDF5)
                            } else {
                                if (isDark) Color(0xFF1E293B) else Color(0xFFF1F5F9)
                            }
                        )
                        .border(
                            1.dp,
                            if (isSpeakerphone) Color(0xFF10B981) else cardBorder,
                            RoundedCornerShape(10.dp)
                        )
                        .clickable { engine.toggleSpeakerphone() }
                        .padding(horizontal = 10.dp, vertical = 7.dp)
                ) {
                    Text(
                        text = if (isSpeakerphone) "Speaker" else "Earpiece",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (isSpeakerphone) {
                            if (isDark) Color(0xFF6EE7B7) else Color(0xFF047857)
                        } else {
                            textSecondary
                        }
                    )
                }
            }
        }

        // Mic permission prompt if needed
        if (!hasMicPermission) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(Color(0xFFFEF3C7))
                    .border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(16.dp))
                    .padding(10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Allow microphone to talk over Internet & Wi-Fi",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    color = Color(0xFF92400E),
                    modifier = Modifier.weight(1f)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Button(
                    onClick = { permissionsLauncher.launch(arrayOf(Manifest.permission.RECORD_AUDIO)) },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFD97706)),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Text("Allow", fontSize = 12.sp)
                }
            }
        }

        // Urgent Incoming Page Banner
        if (lastPageFrom != null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(Color(0xFFFFF7ED))
                    .border(1.5.dp, orange, RoundedCornerShape(16.dp))
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Incoming Page from $lastPageFrom",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color(0xFF9A3412)
                    )
                    Text(
                        text = "Hold Talk to answer",
                        fontSize = 11.sp,
                        color = Color(0xFFC2410C)
                    )
                }
                Button(
                    onClick = { engine.dismissPage() },
                    colors = ButtonDefaults.buttonColors(containerColor = orange),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Text("Dismiss", fontSize = 11.sp, color = Color.White)
                }
            }
        }

        // 2-Digit Phone ID + Name Box + Online Add Party Strip
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(18.dp))
                .padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                // 2-Digit Phone ID Input
                Column(modifier = Modifier.width(58.dp)) {
                    Text(
                        text = "ID",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = textSecondary
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(38.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(inputBg)
                            .border(1.dp, cardBorder, RoundedCornerShape(10.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        BasicTextField(
                            value = phoneId,
                            onValueChange = { engine.updatePhoneId(it) },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            cursorBrush = SolidColor(orange),
                            textStyle = TextStyle(
                                color = textPrimary,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                textAlign = TextAlign.Center
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 4.dp)
                        )
                    }
                }

                // Name Input
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Name",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = textSecondary
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(38.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(inputBg)
                            .border(1.dp, cardBorder, RoundedCornerShape(10.dp))
                            .padding(horizontal = 10.dp),
                        contentAlignment = Alignment.CenterStart
                    ) {
                        BasicTextField(
                            value = deviceName,
                            onValueChange = { engine.updateDeviceName(it) },
                            singleLine = true,
                            cursorBrush = SolidColor(orange),
                            textStyle = TextStyle(
                                color = textPrimary,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Medium
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }

                // Add Party 2-Digit ID Input + Button
                Column(modifier = Modifier.width(62.dp)) {
                    Text(
                        text = "Add ID",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = textSecondary
                    )
                    Spacer(modifier = Modifier.height(2.dp))
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(38.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(inputBg)
                            .border(1.dp, cardBorder, RoundedCornerShape(10.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        BasicTextField(
                            value = addPartyIdInput,
                            onValueChange = { next ->
                                addPartyIdInput = next.filter { it.isDigit() }.take(2)
                            },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            cursorBrush = SolidColor(orange),
                            textStyle = TextStyle(
                                color = textPrimary,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                textAlign = TextAlign.Center
                            ),
                            decorationBox = { inner ->
                                if (addPartyIdInput.isEmpty()) {
                                    Text(
                                        text = "00",
                                        fontSize = 13.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = textSecondary,
                                        textAlign = TextAlign.Center,
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                                inner()
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 4.dp)
                        )
                    }
                }

                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(text = "", fontSize = 10.sp)
                    Spacer(modifier = Modifier.height(2.dp))
                    Box(
                        modifier = Modifier
                            .height(38.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (addPartyIdInput.isNotEmpty()) orange else segmentBg)
                            .clickable(enabled = addPartyIdInput.isNotEmpty()) {
                                engine.addPartyByPhoneId(addPartyIdInput)
                                addPartyIdInput = ""
                            }
                            .padding(horizontal = 12.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(
                            text = "Add",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (addPartyIdInput.isNotEmpty()) Color.White else textSecondary
                        )
                    }
                }
            }

            if (addableOnlinePeers.isNotEmpty()) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(addableOnlinePeers, key = { it.id }) { onlinePeer ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (isDark) Color(0xFF1E293B) else Color(0xFFFFF7ED))
                                .border(1.dp, orange.copy(alpha = 0.5f), RoundedCornerShape(10.dp))
                                .clickable { engine.addPartyByPhoneId(onlinePeer.phoneId) }
                                .padding(horizontal = 10.dp, vertical = 6.dp)
                        ) {
                            Text(
                                text = "+ ${onlinePeer.phoneId} · ${onlinePeer.name}",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (isDark) Color(0xFFFED7AA) else Color(0xFF9A3412)
                            )
                        }
                    }
                }
            }

            if (partyNotice != null) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (isDark) Color(0xFF1E293B) else Color(0xFFF1F5F9))
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = partyNotice.orEmpty(),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        color = textPrimary,
                        modifier = Modifier.weight(1f)
                    )
                    Text(
                        text = "OK",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = orange,
                        modifier = Modifier
                            .clickable { engine.dismissPartyNotice() }
                            .padding(start = 8.dp)
                    )
                }
            }
        }

        // Auto-connected Internet + Wi-Fi peer strip
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(18.dp))
                .padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(
                        modifier = Modifier
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(if (peers.isNotEmpty()) emerald else Color(0xFFF59E0B))
                    )
                    Text(
                        text = networkStatus,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = textPrimary
                    )
                }
                Text(
                    text = "${peers.size} ${if (peers.size == 1) "phone" else "phones"}",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    color = textSecondary
                )
            }

            if (peers.isEmpty()) {
                Text(
                    text = "Share ID $phoneId or add an online 2-digit ID above to link phones.",
                    fontSize = 11.sp,
                    lineHeight = 15.sp,
                    color = textSecondary
                )
            } else {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(peers, key = { it.id }) { peer ->
                        val peerLabel = if (peer.phoneId.isNotBlank()) {
                            "${peer.phoneId} · ${peer.name} · ${peer.source}"
                        } else {
                            "${peer.name} · ${peer.source}"
                        }
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (isDark) Color(0xFF161E2E) else Color(0xFFF8FAFC))
                                .border(1.dp, cardBorder, RoundedCornerShape(12.dp))
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(7.dp)
                                    .clip(CircleShape)
                                    .background(emerald)
                            )
                            Text(
                                text = peerLabel,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = textPrimary
                            )
                        }
                    }
                }
            }
        }

        // Acoustic Waveform Stage (OLED Obsidian)
        val isReceiving = rxLevel > 0.04f || activeTalker != null
        val displayLevel = maxOf(txLevel, rxLevel)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(22.dp))
                .background(obsidianBg)
                .border(1.dp, Color(0xFF1E293B), RoundedCornerShape(22.dp))
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = when {
                        isTransmitting -> "TRANSMITTING LIVE"
                        isReceiving -> "RECEIVING: ${activeTalker ?: "REMOTE PHONE"}"
                        peers.isNotEmpty() -> "LINKED · READY TO TALK"
                        else -> "BACKGROUND PAGER READY"
                    },
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.8.sp,
                    color = when {
                        isTransmitting -> Color(0xFFFB923C)
                        isReceiving -> Color(0xFF34D399)
                        else -> Color(0xFF94A3B8)
                    }
                )
                Text(
                    text = "Net + Wi-Fi",
                    fontSize = 11.sp,
                    color = Color(0xFF64748B)
                )
            }

            AcousticWaveformBars(
                level = displayLevel,
                isTransmitting = isTransmitting,
                isReceiving = isReceiving,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
            )
        }

        // Push-to-Talk vs Live Call segmented switch
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(segmentBg)
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            ModeSegment(
                label = "Push-to-Talk",
                selected = !isDuplexLive,
                isDark = isDark,
                onClick = { engine.setDuplexLive(false) },
                modifier = Modifier.weight(1f)
            )
            ModeSegment(
                label = "Live Call",
                selected = isDuplexLive,
                isDark = isDark,
                onClick = {
                    if (!hasMicPermission) {
                        permissionsLauncher.launch(arrayOf(Manifest.permission.RECORD_AUDIO))
                    } else {
                        engine.setDuplexLive(true)
                    }
                },
                modifier = Modifier.weight(1f)
            )
        }

        // Primary Thumb Zone: HOLD TO TALK (3/4 width) + PAGER BUTTON (1/4 width)
        val padColor by animateColorAsState(
            targetValue = when {
                isTransmitting -> orange
                isDuplexLive -> emerald
                else -> Color(0xFF111827)
            },
            label = "talkPadColor"
        )

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Box(
                modifier = Modifier
                    .weight(3f)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(26.dp))
                    .background(padColor)
                    .border(
                        width = 1.5.dp,
                        color = when {
                            isTransmitting -> Color(0xFFFDBA74)
                            isDuplexLive -> Color(0xFF6EE7B7)
                            else -> Color(0xFF334155)
                        },
                        shape = RoundedCornerShape(26.dp)
                    )
                    .pointerInput(isDuplexLive, hasMicPermission) {
                        detectTapGestures(
                            onPress = {
                                if (!hasMicPermission) {
                                    permissionsLauncher.launch(arrayOf(Manifest.permission.RECORD_AUDIO))
                                } else if (isDuplexLive) {
                                    engine.setDuplexLive(false)
                                } else {
                                    engine.startTransmit()
                                    try {
                                        awaitRelease()
                                    } finally {
                                        engine.stopTransmit()
                                    }
                                }
                            }
                        )
                    },
                contentAlignment = Alignment.Center
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    MicGlyph(active = isTransmitting, modifier = Modifier.size(38.dp))
                    Text(
                        text = when {
                            !hasMicPermission -> "ENABLE MIC"
                            isDuplexLive -> "LIVE CALL · TAP END"
                            isTransmitting -> "TALKING..."
                            else -> "HOLD TO TALK"
                        },
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 0.5.sp,
                        color = Color.White
                    )
                    Text(
                        text = if (isDuplexLive) "Two-way active" else "Press & hold thumb",
                        fontSize = 12.sp,
                        color = Color(0xFFE2E8F0)
                    )
                }
            }

            // Dedicated Pager Button
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(26.dp))
                    .background(if (isDark) Color(0xFF431407) else Color(0xFFFFF7ED))
                    .border(1.5.dp, orange, RoundedCornerShape(26.dp))
                    .clickable { engine.pagePeers() }
                    .padding(horizontal = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center
            ) {
                PagerBellGlyph(modifier = Modifier.size(30.dp))
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = "PAGE",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (isDark) Color(0xFFFED7AA) else Color(0xFF9A3412)
                )
            }
        }

        // Inline Samsung S20 QR Code Strip (GitHub direct APK download)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(20.dp))
                .clickable { showQrModal = true }
                .padding(horizontal = 12.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(50.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White)
                    .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(12.dp))
                    .padding(4.dp)
            ) {
                QrMatrixCanvas(
                    content = GITHUB_DIRECT_APK_URL,
                    modifier = Modifier.fillMaxSize()
                )
            }

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Scan QR to Download APK",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = textPrimary
                )
                Text(
                    text = "GitHub direct APK download",
                    fontSize = 11.sp,
                    color = textSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }

            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(if (isDark) Color(0xFF1E293B) else Color(0xFFF1F5F9))
                    .padding(horizontal = 10.dp, vertical = 7.dp)
            ) {
                Text(
                    text = "Enlarge",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = textPrimary
                )
            }
        }

        // Bottom Utility Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            OutlinedButton(
                onClick = { engine.pagePeers() },
                modifier = Modifier
                    .weight(1f)
                    .height(44.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Text("Page Phones", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = textPrimary)
            }
            OutlinedButton(
                onClick = { engine.refreshDiscovery() },
                modifier = Modifier
                    .weight(1f)
                    .height(44.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Text("Reconnect", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = textPrimary)
            }
        }
    }

    if (showQrModal) {
        Dialog(onDismissRequest = { showQrModal = false }) {
            Surface(
                shape = RoundedCornerShape(28.dp),
                color = cardBg,
                tonalElevation = 6.dp
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Text(
                        text = "GitHub Direct APK Download",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        color = textPrimary
                    )

                    Box(
                        modifier = Modifier
                            .size(216.dp)
                            .clip(RoundedCornerShape(20.dp))
                            .background(Color.White)
                            .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(20.dp))
                            .padding(14.dp)
                    ) {
                        QrMatrixCanvas(content = GITHUB_DIRECT_APK_URL, modifier = Modifier.fillMaxSize())
                    }

                    Text(
                        text = GITHUB_DIRECT_APK_URL,
                        fontSize = 11.sp,
                        color = textSecondary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        OutlinedButton(
                            onClick = {
                                val sendIntent = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_TEXT, GITHUB_DIRECT_APK_URL)
                                }
                                context.startActivity(Intent.createChooser(sendIntent, "Share AirWave APK"))
                            },
                            modifier = Modifier
                                .weight(1f)
                                .height(46.dp),
                            shape = RoundedCornerShape(14.dp)
                        ) {
                            Text("Share Link", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = textPrimary)
                        }

                        Button(
                            onClick = { showQrModal = false },
                            modifier = Modifier
                                .weight(1f)
                                .height(46.dp),
                            shape = RoundedCornerShape(14.dp),
                            colors = ButtonDefaults.buttonColors(containerColor = orange)
                        ) {
                            Text("Done", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun QrMatrixCanvas(content: String, modifier: Modifier = Modifier) {
    val matrix = remember(content) {
        runCatching {
            val hints = mapOf(EncodeHintType.MARGIN to 0)
            QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, 1, 1, hints)
        }.getOrNull()
    }

    Canvas(modifier = modifier) {
        drawRect(color = Color.White, size = size)
        if (matrix == null) return@Canvas
        val cols = matrix.width
        val rows = matrix.height
        val cellW = size.width / cols.toFloat()
        val cellH = size.height / rows.toFloat()
        val moduleColor = Color(0xFF0B0F17)

        for (y in 0 until rows) {
            for (x in 0 until cols) {
                if (matrix.get(x, y)) {
                    drawRect(
                        color = moduleColor,
                        topLeft = Offset(x * cellW, y * cellH),
                        size = Size(cellW + 0.5f, cellH + 0.5f)
                    )
                }
            }
        }
    }
}

@Composable
private fun ModeSegment(
    label: String,
    selected: Boolean,
    isDark: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val selectedBg = if (isDark) Color(0xFF0F1522) else Color.White
    val selectedText = if (isDark) Color(0xFFF8FAFC) else Color(0xFF0F172A)
    val idleText = if (isDark) Color(0xFF94A3B8) else Color(0xFF475569)

    Surface(
        modifier = modifier
            .clip(RoundedCornerShape(11.dp))
            .clickable(onClick = onClick),
        color = if (selected) selectedBg else Color.Transparent,
        shadowElevation = if (selected) 2.dp else 0.dp,
        shape = RoundedCornerShape(11.dp)
    ) {
        Box(
            modifier = Modifier.padding(vertical = 9.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = label,
                fontSize = 13.sp,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                color = if (selected) selectedText else idleText
            )
        }
    }
}

@Composable
private fun AcousticWaveformBars(
    level: Float,
    isTransmitting: Boolean,
    isReceiving: Boolean,
    modifier: Modifier = Modifier
) {
    val activeColor = when {
        isTransmitting -> Color(0xFFF97316)
        isReceiving -> Color(0xFF34D399)
        else -> Color(0xFF334155)
    }

    Canvas(modifier = modifier) {
        val barCount = 24
        val gap = 5.dp.toPx()
        val barWidth = (size.width - gap * (barCount - 1)) / barCount
        val centerY = size.height / 2f

        for (i in 0 until barCount) {
            val harmonic = 0.45f + 0.55f * kotlin.math.abs(sin(i * 0.65f + level * 8f))
            val amp = if (level > 0.02f) {
                (0.18f + level * 0.82f * harmonic).coerceIn(0.14f, 1f)
            } else {
                0.14f
            }
            val barHeight = size.height * amp
            val x = i * (barWidth + gap)
            drawRoundRect(
                color = activeColor,
                topLeft = Offset(x, centerY - barHeight / 2f),
                size = Size(barWidth, barHeight),
                cornerRadius = CornerRadius(barWidth / 2f, barWidth / 2f)
            )
        }
    }
}

@Composable
private fun AirWaveLogoMark(modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawRoundRect(
            color = Color(0xFF0C111D),
            topLeft = Offset.Zero,
            size = size,
            cornerRadius = CornerRadius(w * 0.28f, w * 0.28f)
        )
        drawArc(
            color = Color(0xFFF97316),
            startAngle = 210f,
            sweepAngle = 120f,
            useCenter = false,
            topLeft = Offset(w * 0.18f, h * 0.20f),
            size = Size(w * 0.64f, h * 0.64f),
            style = Stroke(width = w * 0.08f, cap = StrokeCap.Round)
        )
        drawCircle(
            color = Color(0xFF10B981),
            radius = w * 0.11f,
            center = Offset(w * 0.5f, h * 0.56f)
        )
    }
}

@Composable
private fun MicGlyph(active: Boolean, modifier: Modifier = Modifier) {
    val tint = if (active) Color(0xFFFFEDD5) else Color(0xFFF97316)
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawRoundRect(
            color = tint,
            topLeft = Offset(w * 0.34f, h * 0.12f),
            size = Size(w * 0.32f, h * 0.46f),
            cornerRadius = CornerRadius(w * 0.16f, w * 0.16f)
        )
        drawArc(
            color = tint,
            startAngle = 0f,
            sweepAngle = 180f,
            useCenter = false,
            topLeft = Offset(w * 0.20f, h * 0.26f),
            size = Size(w * 0.60f, h * 0.46f),
            style = Stroke(width = w * 0.08f, cap = StrokeCap.Round)
        )
        drawLine(
            color = tint,
            start = Offset(w * 0.50f, h * 0.72f),
            end = Offset(w * 0.50f, h * 0.88f),
            strokeWidth = w * 0.08f,
            cap = StrokeCap.Round
        )
        drawLine(
            color = tint,
            start = Offset(w * 0.34f, h * 0.88f),
            end = Offset(w * 0.66f, h * 0.88f),
            strokeWidth = w * 0.08f,
            cap = StrokeCap.Round
        )
    }
}

@Composable
private fun PagerBellGlyph(modifier: Modifier = Modifier) {
    val tint = Color(0xFFEA580C)
    Canvas(modifier = modifier) {
        val w = size.width
        val h = size.height
        drawArc(
            color = tint,
            startAngle = 180f,
            sweepAngle = 180f,
            useCenter = false,
            topLeft = Offset(w * 0.22f, h * 0.18f),
            size = Size(w * 0.56f, h * 0.56f),
            style = Stroke(width = w * 0.10f, cap = StrokeCap.Round)
        )
        drawLine(
            color = tint,
            start = Offset(w * 0.22f, h * 0.46f),
            end = Offset(w * 0.16f, h * 0.72f),
            strokeWidth = w * 0.10f,
            cap = StrokeCap.Round
        )
        drawLine(
            color = tint,
            start = Offset(w * 0.78f, h * 0.46f),
            end = Offset(w * 0.84f, h * 0.72f),
            strokeWidth = w * 0.10f,
            cap = StrokeCap.Round
        )
        drawLine(
            color = tint,
            start = Offset(w * 0.14f, h * 0.72f),
            end = Offset(w * 0.86f, h * 0.72f),
            strokeWidth = w * 0.10f,
            cap = StrokeCap.Round
        )
        drawCircle(
            color = tint,
            radius = w * 0.09f,
            center = Offset(w * 0.50f, h * 0.86f)
        )
    }
}
