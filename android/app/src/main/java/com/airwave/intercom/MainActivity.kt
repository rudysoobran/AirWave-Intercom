package com.airwave.intercom

import android.Manifest
import android.content.pm.PackageManager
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
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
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
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlin.math.sin

class MainActivity : ComponentActivity() {

    private lateinit var audioEngine: WifiAudioEngine

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        audioEngine = WifiAudioEngine(applicationContext)

        setContent {
            MaterialTheme {
                AirWaveIntercomScreen(engine = audioEngine)
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        audioEngine.release()
    }
}

@Composable
private fun AirWaveIntercomScreen(engine: WifiAudioEngine) {
    val context = LocalContext.current
    var hasMicPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                PackageManager.PERMISSION_GRANTED
        )
    }

    val micLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasMicPermission = granted
    }

    LaunchedEffect(Unit) {
        engine.start()
        if (!hasMicPermission) {
            micLauncher.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    DisposableEffect(Unit) {
        onDispose { engine.stopTransmit() }
    }

    val peers by engine.peers.collectAsState()
    val isTransmitting by engine.isTransmitting.collectAsState()
    val isDuplexLive by engine.isDuplexLive.collectAsState()
    val isSpeakerphone by engine.isSpeakerphone.collectAsState()
    val txLevel by engine.txLevel.collectAsState()
    val rxLevel by engine.rxLevel.collectAsState()
    val activeTalker by engine.activeTalker.collectAsState()
    val lastRingFrom by engine.lastRingFrom.collectAsState()
    val networkStatus by engine.networkStatus.collectAsState()
    val localIp by engine.localIp.collectAsState()

    val pageBg = Color(0xFFF3F6FA)
    val cardBg = Color(0xFFFFFFFF)
    val obsidianBg = Color(0xFF0C111D)
    val emerald = Color(0xFF10B981)
    val slate900 = Color(0xFF0F172A)
    val slate500 = Color(0xFF64748B)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(pageBg)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Top Header Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(cardBg)
                .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(18.dp))
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                AirWaveLogoMark(modifier = Modifier.size(34.dp))
                Column {
                    Text(
                        text = "AirWave",
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = slate900
                    )
                    Text(
                        text = "${engine.deviceName} · $localIp",
                        fontSize = 11.sp,
                        color = slate500,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }

            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(10.dp))
                    .background(if (isSpeakerphone) Color(0xFFECFDF5) else Color(0xFFF1F5F9))
                    .border(
                        1.dp,
                        if (isSpeakerphone) Color(0xFFA7F3D0) else Color(0xFFE2E8F0),
                        RoundedCornerShape(10.dp)
                    )
                    .clickable { engine.toggleSpeakerphone() }
                    .padding(horizontal = 10.dp, vertical = 6.dp)
            ) {
                Text(
                    text = if (isSpeakerphone) "Speaker On" else "Earpiece",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (isSpeakerphone) Color(0xFF047857) else slate500
                )
            }
        }

        // Mic permission prompt if needed
        if (!hasMicPermission) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(Color(0xFFFEF3C7))
                    .border(1.dp, Color(0xFFFDE68A), RoundedCornerShape(14.dp))
                    .padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Allow microphone to talk over Wi-Fi",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    color = Color(0xFF92400E),
                    modifier = Modifier.weight(1f)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Button(
                    onClick = { micLauncher.launch(Manifest.permission.RECORD_AUDIO) },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFD97706)),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Text("Allow", fontSize = 12.sp)
                }
            }
        }

        // Incoming ring banner
        if (lastRingFrom != null) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(Color(0xFFECFDF5))
                    .border(1.dp, Color(0xFF6EE7B7), RoundedCornerShape(14.dp))
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Incoming ring from $lastRingFrom",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = Color(0xFF065F46)
                )
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(emerald)
                )
            }
        }

        // Auto-connected Wi-Fi peer strip
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(cardBg)
                .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(18.dp))
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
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
                        color = slate900
                    )
                }
                Text(
                    text = "${peers.size} ${if (peers.size == 1) "phone" else "phones"}",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Medium,
                    color = slate500
                )
            }

            if (peers.isEmpty()) {
                Text(
                    text = "Open AirWave on another phone on the same Wi-Fi network — phones link automatically without a code.",
                    fontSize = 12.sp,
                    lineHeight = 16.sp,
                    color = slate500
                )
            } else {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(peers, key = { it.id }) { peer ->
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(Color(0xFFF8FAFC))
                                .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(12.dp))
                                .padding(horizontal = 10.dp, vertical = 7.dp),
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
                                text = peer.name,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = slate900
                            )
                        }
                    }
                }
            }
        }

        // Acoustic Waveform Stage (Obsidian Slate)
        val isReceiving = rxLevel > 0.04f || activeTalker != null
        val displayLevel = maxOf(txLevel, rxLevel)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(22.dp))
                .background(obsidianBg)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = when {
                        isTransmitting -> "TRANSMITTING LIVE"
                        isReceiving -> "RECEIVING: ${activeTalker ?: "NEARBY PHONE"}"
                        peers.isNotEmpty() -> "LINKED · READY TO TALK"
                        else -> "LISTENING FOR WI-FI PHONES"
                    },
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.8.sp,
                    color = when {
                        isTransmitting -> Color(0xFF34D399)
                        isReceiving -> Color(0xFF38BDF8)
                        else -> Color(0xFF94A3B8)
                    }
                )
                Text(
                    text = "UDP 16kHz",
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
                    .height(64.dp)
            )
        }

        // Push-to-Talk vs Live Call segmented switch
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(Color(0xFFE2E8F0))
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            ModeSegment(
                label = "Push-to-Talk",
                selected = !isDuplexLive,
                onClick = { engine.setDuplexLive(false) },
                modifier = Modifier.weight(1f)
            )
            ModeSegment(
                label = "Live Call",
                selected = isDuplexLive,
                onClick = {
                    if (!hasMicPermission) {
                        micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    } else {
                        engine.setDuplexLive(true)
                    }
                },
                modifier = Modifier.weight(1f)
            )
        }

        // Primary Tactile Talk Pad (fills remaining height comfortably on Samsung S20)
        val padColor by animateColorAsState(
            targetValue = when {
                isTransmitting -> Color(0xFF059669)
                isDuplexLive -> Color(0xFF0F172A)
                else -> Color(0xFF1E293B)
            },
            label = "talkPadColor"
        )

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .clip(RoundedCornerShape(26.dp))
                .background(padColor)
                .border(
                    width = 2.dp,
                    color = if (isTransmitting) Color(0xFF34D399) else Color(0xFF334155),
                    shape = RoundedCornerShape(26.dp)
                )
                .pointerInput(isDuplexLive, hasMicPermission) {
                    detectTapGestures(
                        onPress = {
                            if (!hasMicPermission) {
                                micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                return@onPress
                            }
                            if (isDuplexLive) {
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
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                MicGlyph(active = isTransmitting, modifier = Modifier.size(44.dp))
                Text(
                    text = when {
                        !hasMicPermission -> "TAP TO ENABLE MIC"
                        isDuplexLive -> "LIVE CALL ACTIVE · TAP TO END"
                        isTransmitting -> "TALKING NOW..."
                        else -> "HOLD TO TALK"
                    },
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.6.sp,
                    color = Color.White
                )
                Text(
                    text = if (isDuplexLive) {
                        "Hands-free duplex audio on Wi-Fi"
                    } else {
                        "Press & hold thumb anywhere on pad"
                    },
                    fontSize = 12.sp,
                    color = Color(0xFFCBD5E1)
                )
            }
        }

        // Bottom Utility Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            OutlinedButton(
                onClick = { engine.ringPeers() },
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Text("Ring Nearby", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = slate900)
            }
            OutlinedButton(
                onClick = { engine.refreshDiscovery() },
                modifier = Modifier
                    .weight(1f)
                    .height(48.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Text("Scan Wi-Fi", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = slate900)
            }
        }
    }
}

@Composable
private fun ModeSegment(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier
            .clip(RoundedCornerShape(11.dp))
            .clickable(onClick = onClick),
        color = if (selected) Color.White else Color.Transparent,
        shadowElevation = if (selected) 2.dp else 0.dp,
        shape = RoundedCornerShape(11.dp)
    ) {
        Box(
            modifier = Modifier.padding(vertical = 10.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = label,
                fontSize = 13.sp,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                color = if (selected) Color(0xFF0F172A) else Color(0xFF475569)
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
        isTransmitting -> Color(0xFF34D399)
        isReceiving -> Color(0xFF38BDF8)
        else -> Color(0xFF334155)
    }

    Canvas(modifier = modifier) {
        val barCount = 24
        val gap = 6.dp.toPx()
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
            color = Color(0xFF34D399),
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
    val tint = if (active) Color(0xFFA7F3D0) else Color(0xFF34D399)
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
