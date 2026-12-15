package com.airwave.intercom

import android.Manifest
import android.content.Intent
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
import androidx.compose.foundation.isSystemInDarkTheme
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
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.core.content.ContextCompat
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import kotlin.math.sin

private const val GITHUB_APK_URL = "https://github.com/rudysoobran/AirWave-Intercom/releases/latest"
private const val WEB_APP_URL = "https://ais-pre-ge77kjehvkgrzapzp43khd-610505957912.us-east1.run.app/?install=1"

class MainActivity : ComponentActivity() {

    private lateinit var audioEngine: WifiAudioEngine

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        audioEngine = WifiAudioEngine(applicationContext)

        setContent {
            val darkTheme = isSystemInDarkTheme()
            MaterialTheme(
                colorScheme = if (darkTheme) darkColorScheme() else lightColorScheme()
            ) {
                AirWaveIntercomScreen(engine = audioEngine, isDark = darkTheme)
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        audioEngine.release()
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
    var qrShowsApk by remember { mutableStateOf(true) }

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

    val pageBg = if (isDark) Color(0xFF060911) else Color(0xFFF4F6F9)
    val cardBg = if (isDark) Color(0xFF0F1522) else Color(0xFFFFFFFF)
    val cardBorder = if (isDark) Color(0xFF1E293B) else Color(0xFFE2E8F0)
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
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // Samsung S20 One UI-style Top Header Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(20.dp))
                .padding(horizontal = 12.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                modifier = Modifier.weight(1f),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                AirWaveLogoMark(modifier = Modifier.size(34.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "AirWave",
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Bold,
                        color = textPrimary
                    )
                    Text(
                        text = "${engine.deviceName} · $localIp",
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
                    .clip(RoundedCornerShape(16.dp))
                    .background(Color(0xFFECFDF5))
                    .border(1.dp, Color(0xFF6EE7B7), RoundedCornerShape(16.dp))
                    .padding(horizontal = 14.dp, vertical = 9.dp),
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
                .clip(RoundedCornerShape(20.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(20.dp))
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
                    text = "Open AirWave on another phone on the same Wi-Fi — phones auto-connect without a code.",
                    fontSize = 12.sp,
                    lineHeight = 16.sp,
                    color = textSecondary
                )
            } else {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(peers, key = { it.id }) { peer ->
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(if (isDark) Color(0xFF161E2E) else Color(0xFFF8FAFC))
                                .border(1.dp, cardBorder, RoundedCornerShape(12.dp))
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
                        isReceiving -> "RECEIVING: ${activeTalker ?: "NEARBY PHONE"}"
                        peers.isNotEmpty() -> "LINKED · READY TO TALK"
                        else -> "LISTENING FOR WI-FI PHONES"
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
                    .height(52.dp)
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
                        micLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    } else {
                        engine.setDuplexLive(true)
                    }
                },
                modifier = Modifier.weight(1f)
            )
        }

        // Primary Tactile Talk Pad (ergonomic thumb target on Samsung Galaxy S20)
        val padColor by animateColorAsState(
            targetValue = when {
                isTransmitting -> orange
                isDuplexLive -> emerald
                else -> Color(0xFF111827)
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
                                micLauncher.launch(Manifest.permission.RECORD_AUDIO)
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
                MicGlyph(active = isTransmitting, modifier = Modifier.size(40.dp))
                Text(
                    text = when {
                        !hasMicPermission -> "TAP TO ENABLE MIC"
                        isDuplexLive -> "LIVE CALL ACTIVE · TAP TO END"
                        isTransmitting -> "TALKING NOW..."
                        else -> "HOLD TO TALK"
                    },
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 0.5.sp,
                    color = Color.White
                )
                Text(
                    text = if (isDuplexLive) {
                        "Hands-free duplex audio on Wi-Fi"
                    } else {
                        "Press & hold thumb anywhere on pad"
                    },
                    fontSize = 12.sp,
                    color = Color(0xFFE2E8F0)
                )
            }
        }

        // Inline Samsung S20 QR Code Strip (tap to enlarge or share)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(cardBg)
                .border(1.dp, cardBorder, RoundedCornerShape(20.dp))
                .clickable { showQrModal = true }
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(54.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White)
                    .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(12.dp))
                    .padding(4.dp)
            ) {
                QrMatrixCanvas(
                    content = if (qrShowsApk) GITHUB_APK_URL else WEB_APP_URL,
                    modifier = Modifier.fillMaxSize()
                )
            }

            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Scan QR to Download & Link",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = textPrimary
                )
                Text(
                    text = if (qrShowsApk) "Android APK (GitHub Release)" else "Instant Web App",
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
                onClick = { engine.ringPeers() },
                modifier = Modifier
                    .weight(1f)
                    .height(46.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Text("Ring Nearby", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = textPrimary)
            }
            OutlinedButton(
                onClick = { engine.refreshDiscovery() },
                modifier = Modifier
                    .weight(1f)
                    .height(46.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Text("Scan Wi-Fi", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = textPrimary)
            }
        }
    }

    if (showQrModal) {
        val activeUrl = if (qrShowsApk) GITHUB_APK_URL else WEB_APP_URL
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
                        text = "Scan QR on 2nd Phone",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        color = textPrimary
                    )

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(segmentBg)
                            .padding(4.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        ModeSegment(
                            label = "Android APK",
                            selected = qrShowsApk,
                            isDark = isDark,
                            onClick = { qrShowsApk = true },
                            modifier = Modifier.weight(1f)
                        )
                        ModeSegment(
                            label = "Web App",
                            selected = !qrShowsApk,
                            isDark = isDark,
                            onClick = { qrShowsApk = false },
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Box(
                        modifier = Modifier
                            .size(216.dp)
                            .clip(RoundedCornerShape(20.dp))
                            .background(Color.White)
                            .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(20.dp))
                            .padding(14.dp)
                    ) {
                        QrMatrixCanvas(content = activeUrl, modifier = Modifier.fillMaxSize())
                    }

                    Text(
                        text = activeUrl,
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
                                    putExtra(Intent.EXTRA_TEXT, activeUrl)
                                }
                                context.startActivity(Intent.createChooser(sendIntent, "Share AirWave"))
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
