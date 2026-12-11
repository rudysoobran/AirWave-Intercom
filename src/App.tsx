import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  BellRing,
  Code2,
  Download,
  LogOut,
  Mic,
  MicOff,
  PhoneCall,
  QrCode,
  Radio,
  Send,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import {AndroidSourceView} from './components/AndroidSourceView';
import {AudioSettingsCard} from './components/AudioSettingsCard';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {QrPairingCard} from './components/QrPairingCard';
import {VoiceMeter} from './components/VoiceMeter';
import {usePWAInstall} from './hooks/usePWAInstall';
import {useWifiIntercom} from './hooks/useWifiIntercom';

type ActiveTab = 'intercom' | 'pair' | 'android';

function generateChannelCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function App() {
  const intercom = useWifiIntercom();
  const pwa = usePWAInstall();
  const [activeTab, setActiveTab] = useState<ActiveTab>('intercom');
  const [suggestedCode, setSuggestedCode] = useState<string>(() => generateChannelCode());
  const [joinCodeInput, setJoinCodeInput] = useState<string>('');
  const [nudgeText, setNudgeText] = useState<string>('');
  const [showQrInstallBanner, setShowQrInstallBanner] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('install') === '1';
  });
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('airwave_theme') === 'dark';
    } catch {
      return false;
    }
  });

  const autoJoinedRef = useRef(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('airwave_theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [isDark]);

  // Read ?channel=... from QR scan URL once signaling connects
  useEffect(() => {
    if (autoJoinedRef.current || intercom.signalingStatus !== 'connected') return;
    const params = new URLSearchParams(window.location.search);
    const paramChannel = params.get('channel');
    if (paramChannel && paramChannel.trim()) {
      autoJoinedRef.current = true;
      const cleaned = paramChannel.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
      if (cleaned) {
        setJoinCodeInput(cleaned);
        intercom.joinChannel(cleaned);
      }
    }
  }, [intercom]);

  // Spacebar push-to-talk shortcut for desktop testing
  useEffect(() => {
    if (!intercom.channel || intercom.talkMode !== 'ptt') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      intercom.startTalking();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      intercom.stopTalking();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [intercom]);

  const anyPeerTalking = useMemo(
    () =>
      intercom.peers.some(
        (p) =>
          p.isTalking ||
          (p.mode === 'duplex' && !p.isMuted && p.connectionState === 'connected'),
      ),
    [intercom.peers],
  );

  const primaryRouteLabel = useMemo(() => {
    const linked = intercom.peers.find((p) => p.routeLabel);
    if (linked?.routeLabel) {
      return linked.rttMs !== null && linked.rttMs !== undefined
        ? `${linked.routeLabel} · ${linked.rttMs} ms`
        : linked.routeLabel;
    }
    return intercom.peers.length > 0 ? 'Negotiating Audio Link' : 'Waiting for Second Phone';
  }, [intercom.peers]);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCodeInput.trim()) return;
    intercom.joinChannel(joinCodeInput);
    setActiveTab('intercom');
  };

  const handleStartNewChannel = () => {
    const code = suggestedCode;
    setSuggestedCode(generateChannelCode());
    intercom.joinChannel(code, {isPublic: true});
    setActiveTab('intercom');
  };

  const handleSendNudge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nudgeText.trim()) return;
    intercom.sendNudge(nudgeText, 'message');
    setNudgeText('');
  };

  const isTransmitting =
    intercom.talkMode === 'duplex' ? !intercom.isMuted && intercom.micReady : intercom.isTalking;

  return (
    <div className="min-h-screen bg-[#F3F4F6] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Bar Contract: Brand — Nav Links — 1 Primary Action */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="/"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
          >
            AirWave
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-6 text-sm font-medium md:flex"
          >
            <button
              type="button"
              onClick={() => setActiveTab('intercom')}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'intercom'
                  ? 'border-orange-600 text-slate-900 dark:text-slate-50'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Intercom
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pair')}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'pair'
                  ? 'border-orange-600 text-slate-900 dark:text-slate-50'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Pair Phone
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('android')}
              className={`min-h-[44px] border-b-2 px-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'android'
                  ? 'border-orange-600 text-slate-900 dark:text-slate-50'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Android Source
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6 md:pb-12 md:pt-8">
        {showQrInstallBanner && !pwa.isInstalled && (
          <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-orange-200 bg-orange-50 p-4 sm:flex-row sm:items-center dark:border-orange-900 dark:bg-orange-950/50">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50">
                Install AirWave on This Phone
              </h2>
              <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                {pwa.isInstallable
                  ? 'Tap Install App to add AirWave to your Android home screen for instant Wi-Fi calling.'
                  : pwa.isIOS
                    ? 'Tap Share in Safari, then choose Add to Home Screen.'
                    : 'Open your browser menu (three dots) and tap Install app or Add to Home screen.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {pwa.isInstallable && (
                <button
                  type="button"
                  onClick={pwa.install}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Install App
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowQrInstallBanner(false)}
                aria-label="Dismiss install banner"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-600 hover:bg-orange-100 dark:text-slate-300 dark:hover:bg-orange-900/50 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'android' ? (
          <AndroidSourceView />
        ) : activeTab === 'pair' ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-7">
              <QrPairingCard
                channel={intercom.channel}
                suggestedChannel={suggestedCode}
                onActivateSuggestedChannel={handleStartNewChannel}
              />

              {/* Live Nearby Wi-Fi Channels */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-4">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                    Nearby Wi-Fi Channels
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {intercom.signalingStatus === 'connected' ? 'Live scan' : 'Reconnecting'}
                  </span>
                </div>

                {intercom.lobbyRooms.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                    No open channels found right now. Start a channel on one phone so the other
                    phone sees it here automatically.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                    {intercom.lobbyRooms.map((room) => (
                      <button
                        key={room.channel}
                        type="button"
                        onClick={() => {
                          intercom.joinChannel(room.channel);
                          setActiveTab('intercom');
                        }}
                        className="flex min-h-[60px] w-full items-center justify-between gap-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                      >
                        <div>
                          <div className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                            Channel {room.channel}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {room.hostName}
                            <span aria-hidden="true"> · </span>
                            {room.peerCount} {room.peerCount === 1 ? 'phone' : 'phones'}
                            {room.sameNetwork ? ' · Same Wi-Fi' : ''}
                          </div>
                        </div>
                        <span className="text-sm font-semibold text-orange-600 dark:text-orange-400 whitespace-nowrap">
                          Join
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5">
              <AudioSettingsCard
                deviceName={intercom.deviceName}
                onDeviceNameChange={intercom.updateDeviceName}
                audioSettings={intercom.audioSettings}
                onUpdateAudioSettings={intercom.updateAudioSettings}
                isDark={isDark}
                onToggleTheme={() => setIsDark((d) => !d)}
                micReady={intercom.micReady}
                onTestMic={intercom.ensureMicrophone}
              />
            </div>
          </div>
        ) : (
          /* Primary Intercom Workspace */
          <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
            {/* Left / Primary Column: Lobby OR Active Radio Deck */}
            <div className="space-y-6 lg:col-span-7">
              {!intercom.channel ? (
                <>
                  <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <span>{intercom.deviceName}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {intercom.signalingStatus === 'connected'
                          ? 'Ready to pair over Wi-Fi'
                          : 'Connecting to signaling'}
                      </span>
                    </div>

                    <h1 className="mt-2 max-w-xl text-2xl font-bold tracking-tight text-slate-900 [text-wrap:balance] sm:text-3xl dark:text-slate-50">
                      Talk phone to phone over Wi-Fi
                    </h1>
                    <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                      Start a voice channel on this phone and enter the 4-digit code on your second
                      Android phone. Audio streams peer-to-peer over your Wi-Fi network.
                    </p>

                    <div className="mt-6 grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={handleStartNewChannel}
                        className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-xl bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-700 active:scale-[0.98] cursor-pointer"
                      >
                        <Radio className="h-5 w-5" aria-hidden="true" />
                        <span className="tabular-nums">Start Channel {suggestedCode}</span>
                      </button>

                      <form onSubmit={handleJoinSubmit} className="flex gap-2">
                        <input
                          type="text"
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                          placeholder="Enter code"
                          maxLength={20}
                          aria-label="Channel code"
                          className="min-h-[52px] w-full min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 font-mono text-base font-semibold uppercase tracking-wider text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          disabled={!joinCodeInput.trim()}
                          className="min-h-[52px] rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200 whitespace-nowrap cursor-pointer"
                        >
                          Join
                        </button>
                      </form>
                    </div>
                  </section>

                  {/* Nearby Wi-Fi Channels Discovery */}
                  <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-4">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                        Open Wi-Fi Channels
                      </h2>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        Tap to connect
                      </span>
                    </div>

                    {intercom.lobbyRooms.length === 0 ? (
                      <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                        No active channels visible yet. Start a channel above, or ask the other
                        phone to start one with visibility enabled.
                      </p>
                    ) : (
                      <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                        {intercom.lobbyRooms.map((room) => (
                          <button
                            key={room.channel}
                            type="button"
                            onClick={() => intercom.joinChannel(room.channel)}
                            className="flex min-h-[60px] w-full items-center justify-between gap-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                          >
                            <div className="flex items-center gap-3">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                                <Wifi className="h-5 w-5" aria-hidden="true" />
                              </div>
                              <div>
                                <div className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                                  Channel {room.channel}
                                </div>
                                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                  {room.hostName}
                                  <span aria-hidden="true"> · </span>
                                  {room.peerCount} {room.peerCount === 1 ? 'phone' : 'phones'}
                                  {room.sameNetwork ? ' · Same Wi-Fi' : ''}
                                </div>
                              </div>
                            </div>
                            <span className="text-sm font-semibold text-orange-600 dark:text-orange-400 whitespace-nowrap">
                              Connect
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              ) : (
                /* Active Intercom Radio Deck */
                <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                  {/* Unboxed Metadata + Leave Control */}
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span>{primaryRouteLabel}</span>
                        {intercom.peers.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDuration(intercom.callSeconds)}
                            </span>
                          </>
                        )}
                      </div>
                      <h1 className="mt-1 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-slate-50">
                        Channel {intercom.channel}
                      </h1>
                    </div>

                    <button
                      type="button"
                      onClick={intercom.leaveChannel}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      Leave
                    </button>
                  </div>

                  {/* Mic Permission Warning if Needed */}
                  {intercom.micError && (
                    <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 sm:flex-row sm:items-center dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-100">
                      <span>{intercom.micError}</span>
                      <button
                        type="button"
                        onClick={intercom.ensureMicrophone}
                        className="min-h-[44px] shrink-0 rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
                      >
                        Retry Mic
                      </button>
                    </div>
                  )}

                  {/* Mode Selector (Push-to-Talk vs Live Call) */}
                  <div className="mt-4 flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => intercom.switchTalkMode('ptt')}
                      className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        intercom.talkMode === 'ptt'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      <Radio className="h-4 w-4" aria-hidden="true" />
                      Push-to-Talk
                    </button>
                    <button
                      type="button"
                      onClick={() => intercom.switchTalkMode('duplex')}
                      className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        intercom.talkMode === 'duplex'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      <PhoneCall className="h-4 w-4" aria-hidden="true" />
                      Live Call
                    </button>
                  </div>

                  {/* Live Acoustic Meter */}
                  <div className="mt-4">
                    <VoiceMeter
                      localLevel={intercom.localAudioLevel}
                      remoteLevel={intercom.remoteAudioLevel}
                      isTransmitting={isTransmitting}
                      hasActivePeerTalking={anyPeerTalking}
                      label={
                        isTransmitting
                          ? `${intercom.deviceName} transmitting`
                          : anyPeerTalking
                            ? 'Receiving voice'
                            : intercom.peers.length > 0
                              ? 'Channel open — listening'
                              : 'Share code or QR to connect second phone'
                      }
                    />
                  </div>

                  {/* Thumb-Zone Primary Voice Control */}
                  <div className="mt-5">
                    {intercom.talkMode === 'ptt' ? (
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          intercom.startTalking();
                        }}
                        onPointerUp={() => intercom.stopTalking()}
                        onPointerLeave={() => intercom.stopTalking()}
                        onPointerCancel={() => intercom.stopTalking()}
                        onContextMenu={(e) => e.preventDefault()}
                        className={`flex min-h-[124px] w-full touch-none select-none flex-col items-center justify-center gap-2 rounded-2xl border-2 px-6 py-5 text-center transition-all duration-100 active:scale-[0.985] cursor-pointer ${
                          intercom.isTalking
                            ? 'border-orange-500 bg-orange-600 text-white shadow-lg shadow-orange-600/20'
                            : 'border-slate-200 bg-slate-900 text-white hover:bg-slate-800 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200'
                        }`}
                      >
                        <Mic className="h-7 w-7" aria-hidden="true" />
                        <span className="font-display text-xl font-bold tracking-tight">
                          {intercom.isTalking ? 'Transmitting Voice' : 'Hold to Talk'}
                        </span>
                        <span className="text-xs opacity-80">
                          {intercom.isTalking
                            ? 'Release finger to listen'
                            : 'Press and hold thumb (or Spacebar)'}
                        </span>
                      </button>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={intercom.toggleMute}
                          className={`flex min-h-[84px] items-center justify-center gap-3 rounded-2xl px-5 py-4 text-base font-semibold transition-colors active:scale-[0.98] cursor-pointer ${
                            intercom.isMuted
                              ? 'border border-slate-200 bg-slate-100 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                              : 'bg-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                        >
                          {intercom.isMuted ? (
                            <>
                              <MicOff className="h-5 w-5" aria-hidden="true" />
                              Mic Muted — Tap to Unmute
                            </>
                          ) : (
                            <>
                              <Mic className="h-5 w-5" aria-hidden="true" />
                              Mic Live — Tap to Mute
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => intercom.switchTalkMode('ptt')}
                          className="flex min-h-[84px] items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <Radio className="h-5 w-5" aria-hidden="true" />
                          Switch to Push-to-Talk
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Quick Phone Ping & Text Nudges */}
                  <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Quick Phone Ping & Notes
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => intercom.sendNudge('Ring alert', 'alert')}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3.5 py-2 text-xs font-semibold text-orange-800 transition-colors hover:bg-orange-100 dark:border-orange-900 dark:bg-orange-950/60 dark:text-orange-200 cursor-pointer"
                        >
                          <BellRing className="h-4 w-4" aria-hidden="true" />
                          Ring Phone
                        </button>
                        {['Pick up', 'On my way', 'Copy that'].map((phrase) => (
                          <button
                            key={phrase}
                            type="button"
                            onClick={() => intercom.sendNudge(phrase, 'message')}
                            className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            {phrase}
                          </button>
                        ))}
                      </div>
                    </div>

                    <form onSubmit={handleSendNudge} className="mt-3 flex gap-2">
                      <input
                        type="text"
                        value={nudgeText}
                        onChange={(e) => setNudgeText(e.target.value)}
                        maxLength={140}
                        placeholder="Send a short note to paired phones..."
                        aria-label="Send a short note"
                        className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={!nudgeText.trim()}
                        aria-label="Send note"
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-slate-900 px-4 text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-950 cursor-pointer"
                      >
                        <Send className="h-4 w-4" />
                      </button>
                    </form>

                    {intercom.messages.length > 0 && (
                      <div className="mt-3 max-h-36 space-y-1.5 overflow-y-auto text-sm">
                        {intercom.messages.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-baseline justify-between gap-3 py-1 text-slate-700 dark:text-slate-300"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {m.fromName}
                              </span>
                              <span aria-hidden="true"> · </span>
                              <span>{m.text}</span>
                            </div>
                            <span className="shrink-0 font-mono text-xs tabular-nums text-slate-400">
                              {new Date(m.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>

            {/* Right / Secondary Column: Pairing, Connected Phones, Audio Settings */}
            <div className="space-y-6 lg:col-span-5">
              {intercom.channel ? (
                <>
                  <QrPairingCard channel={intercom.channel} />

                  <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-slate-500" aria-hidden="true" />
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                          Connected Phones ({intercom.peers.length + 1})
                        </h3>
                      </div>

                      <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                        <input
                          type="checkbox"
                          checked={intercom.isPublicChannel}
                          onChange={intercom.togglePublicVisibility}
                          className="h-4 w-4 rounded accent-orange-600 cursor-pointer"
                        />
                        Discoverable
                      </label>
                    </div>

                    <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                      <div className="flex min-h-[56px] items-center justify-between gap-3 py-2.5">
                        <div>
                          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {intercom.deviceName} (This Phone)
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {isTransmitting
                              ? 'Transmitting'
                              : intercom.talkMode === 'duplex' && intercom.isMuted
                                ? 'Muted'
                                : 'Listening'}
                          </div>
                        </div>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          Local
                        </span>
                      </div>

                      {intercom.peers.length === 0 ? (
                        <div className="py-4 text-sm text-slate-500 dark:text-slate-400">
                          Waiting for another phone to join Channel {intercom.channel}.
                        </div>
                      ) : (
                        intercom.peers.map((peer) => {
                          const isConnected = peer.connectionState === 'connected';
                          const statusLabel = peer.isTalking
                            ? 'Transmitting'
                            : peer.mode === 'duplex' && !peer.isMuted && isConnected
                              ? 'Live Mic'
                              : peer.isMuted
                                ? 'Muted'
                                : 'Listening';

                          return (
                            <div
                              key={peer.id}
                              className="flex min-h-[56px] items-center justify-between gap-3 py-2.5"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  {isConnected && (
                                    <span
                                      className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    {peer.name}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                  {statusLabel}
                                  {peer.sameNetwork ? ' · Same Wi-Fi' : ''}
                                  {peer.routeLabel ? ` · ${peer.routeLabel}` : ''}
                                </div>
                              </div>

                              <span className="shrink-0 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                                {peer.rttMs !== null && peer.rttMs !== undefined
                                  ? `${peer.rttMs} ms`
                                  : peer.connectionState === 'connected'
                                    ? 'Linked'
                                    : 'Linking'}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <QrPairingCard
                  channel={null}
                  suggestedChannel={suggestedCode}
                  onActivateSuggestedChannel={handleStartNewChannel}
                />
              )}

              <AudioSettingsCard
                deviceName={intercom.deviceName}
                onDeviceNameChange={intercom.updateDeviceName}
                audioSettings={intercom.audioSettings}
                onUpdateAudioSettings={intercom.updateAudioSettings}
                isDark={isDark}
                onToggleTheme={() => setIsDark((d) => !d)}
                micReady={intercom.micReady}
                onTestMic={intercom.ensureMicrophone}
              />
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (Natural Thumb Zone, <=15% total sticky height) */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe md:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        <div className="grid h-14 grid-cols-3 items-center">
          <button
            type="button"
            onClick={() => setActiveTab('intercom')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activeTab === 'intercom'
                ? 'text-orange-600 dark:text-orange-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Radio className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-semibold tracking-tight">Talk</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('pair')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activeTab === 'pair'
                ? 'text-orange-600 dark:text-orange-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <QrCode className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-semibold tracking-tight">Pair</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('android')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 cursor-pointer ${
              activeTab === 'android'
                ? 'text-orange-600 dark:text-orange-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Code2 className="h-5 w-5" aria-hidden="true" />
            <span className="text-[11px] font-semibold tracking-tight">Android</span>
          </button>
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
