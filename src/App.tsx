import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeftRight,
  BellRing,
  Code2,
  Download,
  Globe,
  LogOut,
  Mic,
  MicOff,
  PhoneCall,
  QrCode,
  Radio,
  Send,
  Smartphone,
  UserPlus,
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
  const [partyIdInput, setPartyIdInput] = useState<string>('');
  const [showChannelSwitcher, setShowChannelSwitcher] = useState<boolean>(false);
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

  // Automatically connect phones on the same Wi-Fi without needing a code,
  // or auto-join the scanned QR ?channel=... parameter if present.
  useEffect(() => {
    if (autoJoinedRef.current || intercom.signalingStatus !== 'connected') return;
    if (intercom.manualLeftRef.current) return;

    const params = new URLSearchParams(window.location.search);
    const paramChannel = params.get('channel');
    if (paramChannel && paramChannel.trim()) {
      const cleaned = paramChannel.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
      if (cleaned) {
        autoJoinedRef.current = true;
        setJoinCodeInput(cleaned);
        intercom.joinChannel(cleaned, {isPublic: true, silentMic: true});
        return;
      }
    }

    const targetAuto = intercom.internetChannel || intercom.autoChannel;
    if (targetAuto) {
      autoJoinedRef.current = true;
      intercom.joinChannel(targetAuto, {
        isPublic: true,
        silentMic: true,
        syncUrl: false,
      });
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
    return intercom.peers.length > 0 ? 'Negotiating Audio Link' : 'Listening (Internet + Wi-Fi)';
  }, [intercom.peers]);

  const isAutoWifiChannel = Boolean(
    intercom.channel && intercom.autoChannel && intercom.channel === intercom.autoChannel,
  );
  const isInternetGlobalChannel = Boolean(
    intercom.channel && intercom.internetChannel && intercom.channel === intercom.internetChannel,
  );

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCodeInput.trim()) return;
    intercom.joinChannel(joinCodeInput);
    setShowChannelSwitcher(false);
    setActiveTab('intercom');
  };

  const handleStartNewChannel = () => {
    const code = suggestedCode;
    setSuggestedCode(generateChannelCode());
    intercom.joinChannel(code, {isPublic: true});
    setShowChannelSwitcher(false);
    setActiveTab('intercom');
  };

  const handleReconnectInternet = () => {
    const target = intercom.internetChannel || intercom.autoChannel;
    if (!target) return;
    intercom.joinChannel(target, {
      isPublic: true,
      silentMic: false,
      syncUrl: false,
    });
    setShowChannelSwitcher(false);
    setActiveTab('intercom');
  };

  const handleReconnectAutoWifi = () => {
    if (!intercom.autoChannel) return;
    intercom.joinChannel(intercom.autoChannel, {
      isPublic: true,
      silentMic: false,
      syncUrl: false,
    });
    setShowChannelSwitcher(false);
    setActiveTab('intercom');
  };

  const handleSendNudge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nudgeText.trim()) return;
    intercom.sendNudge(nudgeText, 'message');
    setNudgeText('');
  };

  const handleAddParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (!partyIdInput.trim()) return;
    intercom.addPartyByPhoneId(partyIdInput);
    setPartyIdInput('');
  };

  const addableOnlinePeers = useMemo(
    () =>
      intercom.onlinePeers.filter(
        (op) => op.channel !== intercom.channel && !intercom.peers.some((p) => p.id === op.id),
      ),
    [intercom.onlinePeers, intercom.channel, intercom.peers],
  );

  const isTransmitting =
    intercom.talkMode === 'duplex' ? !intercom.isMuted && intercom.micReady : intercom.isTalking;

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900 dark:bg-[#060911] dark:text-slate-100">
      {/* Top Bar Contract: Brand — Nav Links — 1 Primary Action */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-md pt-safe dark:border-slate-800/90 dark:bg-[#0B0F17]/90">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-4 px-3.5 sm:h-14 sm:gap-8 sm:px-6">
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
              APK QR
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

      <main className="mx-auto max-w-6xl px-3 pb-20 pt-2 sm:px-6 sm:pt-6 md:pb-12 md:pt-8">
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
              <QrPairingCard />

              {/* Live Nearby Wi-Fi Channels */}
              <div className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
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
                    Phones on the same Wi-Fi connect automatically when you open AirWave. Any
                    additional open channels also appear here.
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
                            {room.channel === intercom.autoChannel
                              ? 'Same Wi-Fi Auto-Link'
                              : `Channel ${room.channel}`}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            {room.hostName}
                            <span aria-hidden="true"> · </span>
                            {room.peerCount} {room.peerCount === 1 ? 'phone' : 'phones'}
                            {room.sameNetwork ? ' · Same Wi-Fi' : ''}
                          </div>
                        </div>
                        <span className="text-sm font-semibold text-orange-600 dark:text-orange-400 whitespace-nowrap">
                          {room.channel === intercom.channel ? 'Active' : 'Join'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5">
              <AudioSettingsCard
                phoneId={intercom.phoneId}
                onPhoneIdChange={intercom.updatePhoneId}
                deviceName={intercom.deviceName}
                onDeviceNameChange={intercom.updateDeviceName}
                audioSettings={intercom.audioSettings}
                onUpdateAudioSettings={intercom.updateAudioSettings}
                isDark={isDark}
                onToggleTheme={() => setIsDark((d) => !d)}
                micReady={intercom.micReady}
                onTestMic={() => intercom.ensureMicrophone()}
              />
            </div>
          </div>
        ) : (
          /* Primary Modern Phone Intercom Workspace */
          <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
            {/* Left / Primary Column: Modern Handset Console */}
            <div className="space-y-5 lg:col-span-7">
              {!intercom.channel ? (
                <section className="rounded-3xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                      ID {intercom.phoneId}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{intercom.deviceName}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {intercom.signalingStatus === 'connected'
                        ? 'Disconnected from channel'
                        : 'Connecting to Wi-Fi signaling'}
                    </span>
                  </div>

                  <h1 className="mt-2 max-w-xl text-2xl font-bold tracking-tight text-slate-900 [text-wrap:balance] sm:text-3xl dark:text-slate-50">
                    Talk phone to phone over Internet & Wi-Fi
                  </h1>
                  <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Reconnect automatically to phones over the Internet or local Wi-Fi, or enter a
                    private 4-digit channel code.
                  </p>

                  <div className="mt-6 grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={
                        intercom.internetChannel || intercom.autoChannel
                          ? handleReconnectInternet
                          : handleStartNewChannel
                      }
                      className="inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-2xl bg-orange-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-700 active:scale-[0.98] cursor-pointer"
                    >
                      <Globe className="h-5 w-5" aria-hidden="true" />
                      <span>
                        {intercom.internetChannel || intercom.autoChannel
                          ? 'Auto-Connect Internet + Wi-Fi'
                          : `Start Channel ${suggestedCode}`}
                      </span>
                    </button>

                    <form onSubmit={handleJoinSubmit} className="flex gap-2">
                      <input
                        type="text"
                        value={joinCodeInput}
                        onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                        placeholder="Private code"
                        maxLength={20}
                        aria-label="Channel code"
                        className="min-h-[52px] w-full min-w-0 flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 font-mono text-base font-semibold uppercase tracking-wider text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={!joinCodeInput.trim()}
                        className="min-h-[52px] rounded-2xl bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200 whitespace-nowrap cursor-pointer"
                      >
                        Join
                      </button>
                    </form>
                  </div>
                </section>
              ) : (
                /* Modern Handset Active Display */
                <section className="rounded-[24px] border border-slate-200 bg-white p-3.5 sm:rounded-3xl sm:p-6 dark:border-slate-800/90 dark:bg-[#0F1522]">
                  {/* Top Handset Status Strip */}
                  <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5 sm:gap-3 sm:pb-4 dark:border-slate-800">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 sm:gap-2 sm:text-xs dark:text-slate-400">
                        <span>
                          {isInternetGlobalChannel
                            ? 'Internet + Wi-Fi Auto-Link'
                            : isAutoWifiChannel
                              ? 'Same Wi-Fi Only'
                              : 'Private Channel'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{primaryRouteLabel}</span>
                        {intercom.peers.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {formatDuration(intercom.callSeconds)}
                            </span>
                          </>
                        )}
                      </div>
                      <h1 className="mt-0.5 truncate font-display text-xl font-bold tracking-tight text-slate-900 sm:mt-1 sm:text-2xl dark:text-slate-50">
                        {isInternetGlobalChannel
                          ? 'AirWave Intercom'
                          : isAutoWifiChannel
                            ? 'Wi-Fi Intercom'
                            : `Channel ${intercom.channel}`}
                      </h1>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                      <button
                        type="button"
                        onClick={() => setShowChannelSwitcher((v) => !v)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 sm:px-3.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                        <span className="hidden sm:inline">{showChannelSwitcher ? 'Close' : 'Switch'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={intercom.leaveChannel}
                        aria-label="Leave channel"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 sm:px-3.5 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        <span className="hidden sm:inline">Leave</span>
                      </button>
                    </div>
                  </div>

                  {/* Incoming Page Alert Banner */}
                  {intercom.incomingPage && (
                    <div className="mt-2.5 flex items-center justify-between gap-2.5 rounded-2xl border border-orange-300 bg-orange-50 px-3.5 py-2.5 dark:border-orange-700 dark:bg-orange-950/60">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <BellRing className="h-5 w-5 shrink-0 text-orange-600 dark:text-orange-400" aria-hidden="true" />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-orange-950 sm:text-sm dark:text-orange-100">
                            Incoming Page from {intercom.incomingPage.fromName}
                          </div>
                          <div className="text-[11px] text-orange-800 dark:text-orange-300">
                            Hold Talk to respond
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={intercom.dismissPage}
                        className="min-h-[36px] shrink-0 rounded-xl bg-orange-600 px-3 text-xs font-semibold text-white hover:bg-orange-700 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}

                  {/* Optional Inline Channel Switcher */}
                  {showChannelSwitcher && (
                    <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Switch Network Scope or Private Code
                        </span>
                        <div className="flex items-center gap-3">
                          {!isInternetGlobalChannel && intercom.internetChannel && (
                            <button
                              type="button"
                              onClick={handleReconnectInternet}
                              className="text-xs font-semibold text-orange-600 hover:underline dark:text-orange-400 cursor-pointer"
                            >
                              Internet + Wi-Fi
                            </button>
                          )}
                          {!isAutoWifiChannel && intercom.autoChannel && (
                            <button
                              type="button"
                              onClick={handleReconnectAutoWifi}
                              className="text-xs font-semibold text-slate-700 hover:underline dark:text-slate-300 cursor-pointer"
                            >
                              Same Wi-Fi Only
                            </button>
                          )}
                        </div>
                      </div>
                      <form onSubmit={handleJoinSubmit} className="mt-3 flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                          placeholder="Enter 4-digit code"
                          maxLength={20}
                          aria-label="Private channel code"
                          className="min-h-[44px] min-w-[140px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 font-mono text-sm font-semibold uppercase tracking-wider text-slate-900 outline-none focus:border-orange-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          disabled={!joinCodeInput.trim()}
                          className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white disabled:opacity-40 dark:bg-slate-100 dark:text-slate-950 cursor-pointer"
                        >
                          Join Code
                        </button>
                        <button
                          type="button"
                          onClick={handleStartNewChannel}
                          className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 cursor-pointer"
                        >
                          New ({suggestedCode})
                        </button>
                      </form>
                    </div>
                  )}

                  {/* Identity (2-Digit Phone ID + Name) & Online Add-Party Bar */}
                  <div className="mt-2.5 grid gap-2 sm:mt-3 sm:grid-cols-12">
                    <div className="flex items-center gap-2 sm:col-span-6">
                      <label className="sr-only" htmlFor="handset-phone-id">
                        2-Digit Phone ID
                      </label>
                      <input
                        id="handset-phone-id"
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        value={intercom.phoneId}
                        onChange={(e) => intercom.updatePhoneId(e.target.value)}
                        aria-label="2-digit Phone ID"
                        placeholder="ID"
                        className="min-h-[44px] w-14 shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-2 text-center font-mono text-sm font-bold tabular-nums text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <label className="sr-only" htmlFor="handset-phone-name">
                        Phone Name
                      </label>
                      <input
                        id="handset-phone-name"
                        type="text"
                        maxLength={28}
                        value={intercom.deviceName}
                        onChange={(e) => intercom.updateDeviceName(e.target.value)}
                        aria-label="Phone Name"
                        placeholder="Your name"
                        className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>

                    <form onSubmit={handleAddParty} className="flex items-center gap-2 sm:col-span-6">
                      <label className="sr-only" htmlFor="add-party-phone-id">
                        Add Party 2-Digit Phone ID
                      </label>
                      <input
                        id="add-party-phone-id"
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        value={partyIdInput}
                        onChange={(e) => setPartyIdInput(e.target.value.replace(/\D/g, '').slice(0, 2))}
                        placeholder="Party ID"
                        aria-label="Add party by 2-digit Phone ID"
                        className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-center font-mono text-sm font-semibold tabular-nums text-slate-900 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={!partyIdInput.trim()}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-orange-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-orange-700 disabled:opacity-40 whitespace-nowrap cursor-pointer"
                      >
                        <UserPlus className="h-4 w-4" aria-hidden="true" />
                        Add Party
                      </button>
                    </form>
                  </div>

                  {addableOnlinePeers.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Online:
                      </span>
                      {addableOnlinePeers.slice(0, 6).map((op) => (
                        <button
                          key={op.id}
                          type="button"
                          onClick={() => intercom.addPartyByPhoneId(op.phoneId)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 transition-colors hover:border-orange-300 hover:bg-orange-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                        >
                          <UserPlus className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" aria-hidden="true" />
                          <span className="font-mono tabular-nums">{op.phoneId}</span>
                          <span aria-hidden="true">·</span>
                          <span className="max-w-[100px] truncate">{op.name}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {intercom.partyNotice && (
                    <div
                      className={`mt-2 flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                        intercom.partyNotice.kind === 'error'
                          ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-100'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100'
                      }`}
                    >
                      <span>{intercom.partyNotice.text}</span>
                      <button
                        type="button"
                        onClick={intercom.dismissPartyNotice}
                        aria-label="Dismiss notice"
                        className="shrink-0 p-1 opacity-70 hover:opacity-100 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Modern Handset Presence Tiles (This Phone <-> Paired Phone) */}
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:mt-3.5 sm:gap-3">
                    <div
                      className={`flex min-h-[60px] items-center gap-2.5 rounded-2xl border p-2.5 transition-colors sm:min-h-[76px] sm:gap-3 sm:p-3.5 ${
                        isTransmitting
                          ? 'border-orange-400 bg-orange-50/70 dark:border-orange-700 dark:bg-orange-950/35'
                          : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50'
                      }`}
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:h-10 sm:w-10 ${
                          isTransmitting
                            ? 'bg-orange-600 text-white'
                            : 'bg-slate-900 text-white dark:bg-slate-800'
                        }`}
                      >
                        <Smartphone className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900 sm:text-sm dark:text-slate-100">
                          <span className="font-mono tabular-nums">{intercom.phoneId}</span>
                          <span aria-hidden="true"> · </span>
                          {intercom.deviceName}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                          {isTransmitting
                            ? 'Transmitting'
                            : intercom.talkMode === 'duplex' && intercom.isMuted
                              ? 'Muted'
                              : 'This phone'}
                        </div>
                      </div>
                    </div>

                    {intercom.peers.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => setActiveTab('pair')}
                        className="flex min-h-[60px] items-center gap-2.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/40 p-2.5 text-left transition-colors hover:bg-slate-100/70 sm:min-h-[76px] sm:gap-3 sm:p-3.5 dark:border-slate-700 dark:bg-slate-950/30 dark:hover:bg-slate-800/40 cursor-pointer"
                      >
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-200 text-slate-600 sm:h-10 sm:w-10 dark:bg-slate-800 dark:text-slate-300">
                          <Wifi className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-slate-800 sm:text-sm dark:text-slate-200">
                            Ready to Link
                          </div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                            Share ID {intercom.phoneId} or open app
                          </div>
                        </div>
                      </button>
                    ) : (
                      intercom.peers.slice(0, 1).map((peer) => {
                        const peerActive =
                          peer.isTalking ||
                          (peer.mode === 'duplex' &&
                            !peer.isMuted &&
                            peer.connectionState === 'connected');
                        return (
                          <div
                            key={peer.id}
                            className={`flex min-h-[60px] items-center gap-2.5 rounded-2xl border p-2.5 transition-colors sm:min-h-[76px] sm:gap-3 sm:p-3.5 ${
                              peerActive
                                ? 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/35'
                                : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/50'
                            }`}
                          >
                            <div
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:h-10 sm:w-10 ${
                                peerActive
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                              }`}
                            >
                              <Smartphone className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold text-slate-900 sm:text-sm dark:text-slate-100">
                                {peer.phoneId ? `${peer.phoneId} · ` : ''}
                                {peer.name}
                                {intercom.peers.length > 1
                                  ? ` +${intercom.peers.length - 1}`
                                  : ''}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                                {peer.isTalking
                                  ? 'Speaking'
                                  : peer.connectionState === 'connected'
                                    ? peer.rttMs !== null && peer.rttMs !== undefined
                                      ? `Linked · ${peer.rttMs} ms`
                                      : 'Linked'
                                    : 'Connecting'}
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Mic Permission Notice (only if denied/needed) */}
                  {intercom.micError ? (
                    <div className="mt-2.5 flex flex-col items-start justify-between gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 sm:mt-4 sm:flex-row sm:items-center sm:p-4 sm:text-sm dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-100">
                      <span>{intercom.micError}</span>
                      <button
                        type="button"
                        onClick={() => intercom.ensureMicrophone()}
                        className="min-h-[40px] shrink-0 rounded-xl bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 cursor-pointer"
                      >
                        Enable Mic
                      </button>
                    </div>
                  ) : (
                    !intercom.micReady && (
                      <div className="mt-2.5 flex items-center justify-between gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700 sm:mt-4 sm:px-4 sm:py-3 sm:text-xs dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                        <span className="truncate">Mic activates on Talk</span>
                        <button
                          type="button"
                          onClick={() => intercom.ensureMicrophone()}
                          className="min-h-[34px] shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 sm:px-3 sm:text-xs dark:bg-slate-100 dark:text-slate-950 cursor-pointer"
                        >
                          Enable Mic
                        </button>
                      </div>
                    )
                  )}

                  {/* Obsidian Acoustic Waveform Display */}
                  <div className="mt-2.5 sm:mt-4">
                    <VoiceMeter
                      localLevel={intercom.localAudioLevel}
                      remoteLevel={intercom.remoteAudioLevel}
                      isTransmitting={isTransmitting}
                      hasActivePeerTalking={anyPeerTalking}
                      label={
                        isTransmitting
                          ? `${intercom.deviceName} transmitting`
                          : anyPeerTalking
                            ? 'Receiving voice audio'
                            : intercom.peers.length > 0
                              ? 'Voice link ready — listening'
                              : 'Auto-paired on Wi-Fi — open app on 2nd phone'
                      }
                    />
                  </div>

                  {/* Mode Selector (Push-to-Talk vs Live Call) */}
                  <div className="mt-3 flex items-center gap-1 rounded-2xl bg-slate-100 p-1 sm:mt-4 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => intercom.switchTalkMode('ptt')}
                      className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap cursor-pointer ${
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
                      className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap cursor-pointer ${
                        intercom.talkMode === 'duplex'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-50'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      <PhoneCall className="h-4 w-4" aria-hidden="true" />
                      Live Call
                    </button>
                  </div>

                  {/* Modern Tactile Thumb-Zone Trigger + Pager Button */}
                  <div className="mt-3 sm:mt-4">
                    {intercom.talkMode === 'ptt' ? (
                      <div className="grid grid-cols-4 gap-2 sm:gap-3">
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
                          className={`col-span-3 flex min-h-[104px] touch-none select-none flex-col items-center justify-center gap-1.5 rounded-[22px] border px-4 py-3.5 text-center transition-all duration-100 active:scale-[0.985] sm:min-h-[136px] sm:gap-2.5 sm:rounded-3xl sm:px-6 sm:py-5 cursor-pointer ${
                            intercom.isTalking
                              ? 'border-orange-500 bg-orange-600 text-white shadow-lg shadow-orange-600/25'
                              : 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800 dark:border-slate-700 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-slate-200'
                          }`}
                        >
                          <div
                            className={`flex h-10 w-10 items-center justify-center rounded-2xl sm:h-12 sm:w-12 ${
                              intercom.isTalking
                                ? 'bg-white/20 text-white'
                                : 'bg-white/10 text-white dark:bg-slate-900/10 dark:text-slate-950'
                            }`}
                          >
                            <Mic className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
                          </div>
                          <span className="font-display text-lg font-bold tracking-tight sm:text-xl">
                            {intercom.isTalking ? 'Transmitting' : 'Hold to Talk'}
                          </span>
                          <span className="text-[11px] opacity-80 sm:text-xs">
                            {intercom.isTalking
                              ? 'Release to listen'
                              : 'Hold thumb or Spacebar'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={intercom.sendPage}
                          className="col-span-1 flex min-h-[104px] flex-col items-center justify-center gap-1.5 rounded-[22px] border border-orange-200 bg-orange-50 px-2 py-3 text-orange-800 transition-colors hover:bg-orange-100 active:scale-[0.97] sm:min-h-[136px] sm:rounded-3xl dark:border-orange-900/80 dark:bg-orange-950/60 dark:text-orange-200 dark:hover:bg-orange-900/60 cursor-pointer"
                        >
                          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-600 text-white sm:h-11 sm:w-11">
                            <BellRing className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
                          </div>
                          <span className="text-xs font-bold sm:text-sm">Page</span>
                        </button>
                      </div>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-3">
                        <button
                          type="button"
                          onClick={intercom.toggleMute}
                          className={`flex min-h-[88px] items-center justify-center gap-3 rounded-3xl px-5 py-4 text-base font-semibold transition-colors active:scale-[0.98] sm:col-span-2 cursor-pointer ${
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
                          onClick={intercom.sendPage}
                          className="flex min-h-[72px] items-center justify-center gap-2 rounded-3xl border border-orange-200 bg-orange-50 px-5 py-3 text-sm font-bold text-orange-800 transition-colors hover:bg-orange-100 sm:min-h-[88px] dark:border-orange-900/80 dark:bg-orange-950/60 dark:text-orange-200 cursor-pointer"
                        >
                          <BellRing className="h-5 w-5" aria-hidden="true" />
                          Page Phone
                        </button>
                      </div>
                    )}
                  </div>

                  {intercom.notificationPermission === 'default' && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                      <span className="truncate">Enable alerts to wake app from background when paged</span>
                      <button
                        type="button"
                        onClick={intercom.requestPagerPermission}
                        className="min-h-[34px] shrink-0 rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700 cursor-pointer"
                      >
                        Allow Alerts
                      </button>
                    </div>
                  )}

                  {/* Inline Samsung S20 QR Code Strip (GitHub direct APK download) */}
                  <div className="mt-3 lg:hidden">
                    <QrPairingCard
                      variant="compact"
                      onExpandQr={() => setActiveTab('pair')}
                    />
                  </div>

                  {/* Quick Phone Ping & Text Nudges */}
                  <div className="mt-4 border-t border-slate-100 pt-4 sm:mt-6 sm:pt-5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Quick Notes & Pager
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={intercom.sendPage}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-orange-200 bg-orange-50 px-3.5 py-2 text-xs font-semibold text-orange-800 transition-colors hover:bg-orange-100 dark:border-orange-900 dark:bg-orange-950/60 dark:text-orange-200 cursor-pointer"
                        >
                          <BellRing className="h-4 w-4" aria-hidden="true" />
                          Page Phone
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

              {!intercom.channel && (
                <div className="lg:hidden">
                  <QrPairingCard
                    variant="compact"
                    onExpandQr={() => setActiveTab('pair')}
                  />
                </div>
              )}
            </div>

            {/* Right / Secondary Column: QR Direct APK Download (desktop), Connected Handsets, Settings */}
            <div className="space-y-5 lg:col-span-5">
              <div className="hidden lg:block">
                <QrPairingCard />
              </div>

              {intercom.channel && (
                <div className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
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
                            <span className="font-mono tabular-nums">{intercom.phoneId}</span>
                            <span aria-hidden="true"> · </span>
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
                          {isAutoWifiChannel
                            ? 'Waiting for another phone on this Wi-Fi to open AirWave.'
                            : `Enter a 2-digit Phone ID above to add a party to ${intercom.channel}.`}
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
                                    {peer.phoneId ? `${peer.phoneId} · ` : ''}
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
                )}

                <AudioSettingsCard
                  phoneId={intercom.phoneId}
                  onPhoneIdChange={intercom.updatePhoneId}
                  deviceName={intercom.deviceName}
                  onDeviceNameChange={intercom.updateDeviceName}
                  audioSettings={intercom.audioSettings}
                  onUpdateAudioSettings={intercom.updateAudioSettings}
                  isDark={isDark}
                  onToggleTheme={() => setIsDark((d) => !d)}
                  micReady={intercom.micReady}
                  onTestMic={() => intercom.ensureMicrophone()}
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
            <span className="text-[11px] font-semibold tracking-tight">APK QR</span>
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
