import {useCallback, useEffect, useRef, useState} from 'react';
import {
  getSharedAudioContext,
  playCallPing,
  playKeyDownChime,
  playPagerAlert,
  playRogerBeep,
  primeSpeechSynthesis,
  speakAirWavePage,
  vibratePulse,
} from '../utils/audioChimes';

export type TalkMode = 'ptt' | 'duplex';
export type SignalingStatus = 'connecting' | 'connected' | 'reconnecting';

export interface PeerInfo {
  id: string;
  phoneId?: string;
  name: string;
  isTalking: boolean;
  isMuted: boolean;
  mode: TalkMode;
  sameNetwork: boolean;
  joinedAt: number;
  connectionState?: RTCPeerConnectionState;
  routeLabel?: string;
  rttMs?: number | null;
}

export interface OnlineDirectoryPeer {
  id: string;
  phoneId: string;
  name: string;
  channel: string | null;
  sameNetwork: boolean;
}

export interface PartyNotice {
  kind: 'status' | 'error';
  text: string;
}

export interface RoomSummary {
  channel: string;
  hostName: string;
  peerCount: number;
  sameNetwork: boolean;
}

export interface ChannelMessage {
  id: string;
  fromPeerId: string;
  fromName: string;
  text: string;
  kind: 'alert' | 'message' | 'page';
  timestamp: number;
}

export interface IncomingPage {
  id: string;
  fromName: string;
  timestamp: number;
}

export interface AudioSettings {
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
  rogerBeep: boolean;
  speakerVolume: number;
}

const ICE_SERVERS: RTCIceServer[] = [
  {urls: 'stun:stun.l.google.com:19302'},
  {urls: 'stun:stun1.l.google.com:19302'},
];

const RELAY_SAMPLE_RATE = 16000;

function encodePcmToBase64(floatSamples: Float32Array, sourceRate: number): string {
  const ratio = sourceRate / RELAY_SAMPLE_RATE;
  const outLength = Math.max(1, Math.floor(floatSamples.length / ratio));
  const pcmBytes = new Uint8Array(outLength * 2);
  const view = new DataView(pcmBytes.buffer);

  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(floatSamples.length - 1, idx0 + 1);
    const frac = srcPos - idx0;
    const sample = floatSamples[idx0] * (1 - frac) + floatSamples[idx1] * frac;
    const clamped = Math.max(-1, Math.min(1, sample));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(i * 2, int16, true);
  }

  let binary = '';
  for (let i = 0; i < pcmBytes.length; i++) {
    binary += String.fromCharCode(pcmBytes[i]);
  }
  return btoa(binary);
}

function decodeBase64ToFloat32(b64: string): {samples: Float32Array; peak: number} | null {
  try {
    const binary = atob(b64);
    const len = binary.length;
    if (len < 2) return null;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const sampleCount = Math.floor(len / 2);
    const view = new DataView(bytes.buffer);
    const samples = new Float32Array(sampleCount);
    let peak = 0;
    for (let i = 0; i < sampleCount; i++) {
      const val = view.getInt16(i * 2, true) / 32768;
      samples[i] = val;
      const abs = Math.abs(val);
      if (abs > peak) peak = abs;
    }
    return {samples, peak};
  } catch {
    return null;
  }
}

function detectDefaultDevicePrefix(): string {
  if (typeof navigator === 'undefined') return 'Phone';
  const ua = navigator.userAgent;
  if (/Pixel\s?\d+/i.test(ua)) {
    const match = ua.match(/Pixel\s?\d+/i);
    if (match) return match[0].replace(/\s+/g, '');
  }
  if (/SM-[A-Z0-9]+/i.test(ua)) return 'Samsung';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/Macintosh/i.test(ua)) return 'Mac';
  return 'Unit';
}

function getOrCreateInstallIdentity(): {phoneId: string; deviceName: string} {
  const randomId = String(Math.floor(10 + Math.random() * 90));
  const prefix = detectDefaultDevicePrefix();
  try {
    let storedId = (localStorage.getItem('airwave_phone_id') || '').replace(/\D/g, '').slice(0, 2);
    if (storedId.length !== 2) {
      storedId = randomId;
      localStorage.setItem('airwave_phone_id', storedId);
    }
    let storedName = (localStorage.getItem('airwave_device_name') || '').trim();
    if (!storedName) {
      storedName = `${prefix}-${storedId}`;
      localStorage.setItem('airwave_device_name', storedName);
    }
    return {phoneId: storedId, deviceName: storedName};
  } catch {
    return {phoneId: randomId, deviceName: `${prefix}-${randomId}`};
  }
}

export function useWifiIntercom() {
  const initialIdentityRef = useRef<{phoneId: string; deviceName: string} | null>(null);
  if (!initialIdentityRef.current) {
    initialIdentityRef.current = getOrCreateInstallIdentity();
  }

  const [signalingStatus, setSignalingStatus] = useState<SignalingStatus>('connecting');
  const [selfId, setSelfId] = useState<string>('');
  const [phoneId, setPhoneId] = useState<string>(initialIdentityRef.current.phoneId);
  const [deviceName, setDeviceName] = useState<string>(initialIdentityRef.current.deviceName);
  const [channel, setChannel] = useState<string | null>(null);
  const [autoChannel, setAutoChannel] = useState<string | null>(null);
  const [internetChannel, setInternetChannel] = useState<string | null>(null);
  const [isPublicChannel, setIsPublicChannel] = useState<boolean>(true);
  const [talkMode, setTalkMode] = useState<TalkMode>('ptt');
  const [isTalking, setIsTalking] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [micReady, setMicReady] = useState<boolean>(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [onlinePeers, setOnlinePeers] = useState<OnlineDirectoryPeer[]>([]);
  const [partyNotice, setPartyNotice] = useState<PartyNotice | null>(null);
  const [lobbyRooms, setLobbyRooms] = useState<RoomSummary[]>([]);
  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [incomingPage, setIncomingPage] = useState<IncomingPage | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });
  const [localAudioLevel, setLocalAudioLevel] = useState<number>(0);
  const [remoteAudioLevel, setRemoteAudioLevel] = useState<number>(0);
  const [callSeconds, setCallSeconds] = useState<number>(0);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>({
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    rogerBeep: true,
    speakerVolume: 1,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const manualLeftRef = useRef<boolean>(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const remoteAudioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const nextRelayPlayTimeRef = useRef<number>(0);
  const relayRxUntilRef = useRef<number>(0);
  const relayRxLevelRef = useRef<number>(0);

  const selfIdRef = useRef<string>(selfId);
  const phoneIdRef = useRef<string>(phoneId);
  const talkModeRef = useRef<TalkMode>(talkMode);
  const isTalkingRef = useRef<boolean>(isTalking);
  const isMutedRef = useRef<boolean>(isMuted);
  const channelRef = useRef<string | null>(channel);
  const deviceNameRef = useRef<string>(deviceName);
  const isPublicRef = useRef<boolean>(isPublicChannel);
  const audioSettingsRef = useRef<AudioSettings>(audioSettings);
  const peersRef = useRef<PeerInfo[]>(peers);

  selfIdRef.current = selfId;
  phoneIdRef.current = phoneId;
  talkModeRef.current = talkMode;
  isTalkingRef.current = isTalking;
  isMutedRef.current = isMuted;
  channelRef.current = channel;
  deviceNameRef.current = deviceName;
  isPublicRef.current = isPublicChannel;
  audioSettingsRef.current = audioSettings;
  peersRef.current = peers;

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const requestPagerPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return 'unsupported' as const;
    }
    try {
      const result = await Notification.requestPermission();
      setNotificationPermission(result);
      return result;
    } catch {
      return Notification.permission;
    }
  }, []);

  const dismissPage = useCallback(() => {
    setIncomingPage(null);
    if (typeof document !== 'undefined') {
      document.title = 'AirWave Intercom';
    }
  }, []);

  // Restore document title when user returns to the paged tab/app
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        document.title = 'AirWave Intercom';
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const triggerBackgroundPageWake = useCallback((fromName: string) => {
    playPagerAlert();
    vibratePulse([220, 100, 220, 100, 320]);
    window.setTimeout(() => {
      speakAirWavePage();
    }, 280);

    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      document.title = `PAGE from ${fromName} — AirWave`;
      try {
        window.focus();
      } catch {
        // Focus may be gated by browser policy
      }

      if ('Notification' in window && Notification.permission === 'granted') {
        const title = `Incoming Page from ${fromName}`;
        const options = {
          body: 'Tap to open AirWave Intercom and talk.',
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: 'airwave-page',
          renotify: true,
          requireInteraction: true,
          vibrate: [220, 100, 220, 100, 320],
        } as NotificationOptions;

        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.ready
            .then((reg) => reg.showNotification(title, options))
            .catch(() => {
              try {
                const n = new Notification(title, options);
                n.onclick = () => {
                  window.focus();
                  n.close();
                };
              } catch {
                // Notification blocked
              }
            });
        } else {
          try {
            const n = new Notification(title, options);
            n.onclick = () => {
              window.focus();
              n.close();
            };
          } catch {
            // Notification blocked
          }
        }
      }
    }
  }, []);

  const playRelayedPcm = useCallback((b64: string) => {
    const decoded = decodeBase64ToFloat32(b64);
    if (!decoded) return;
    relayRxUntilRef.current = Date.now() + 260;
    relayRxLevelRef.current = Math.min(1, decoded.peak * 2.4);

    const ctx = getSharedAudioContext();
    if (!ctx) return;

    const buffer = ctx.createBuffer(1, decoded.samples.length, RELAY_SAMPLE_RATE);
    buffer.getChannelData(0).set(decoded.samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.value = audioSettingsRef.current.speakerVolume;

    source.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (nextRelayPlayTimeRef.current < now || nextRelayPlayTimeRef.current > now + 0.35) {
      nextRelayPlayTimeRef.current = now + 0.025;
    }
    source.start(nextRelayPlayTimeRef.current);
    nextRelayPlayTimeRef.current += buffer.duration;
  }, []);

  const dismissPartyNotice = useCallback(() => {
    setPartyNotice(null);
  }, []);

  useEffect(() => {
    if (!partyNotice) return;
    const timer = window.setTimeout(() => setPartyNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [partyNotice]);

  const updatePhoneId = useCallback(
    (rawId: string) => {
      const digits = rawId.replace(/\D/g, '').slice(0, 2);
      setPhoneId(digits);
      if (digits.length === 2) {
        try {
          localStorage.setItem('airwave_phone_id', digits);
        } catch {
          // Ignore storage restrictions
        }
        sendWs({type: 'peer:update', phoneId: digits});
      }
    },
    [sendWs],
  );

  const updateDeviceName = useCallback(
    (name: string) => {
      const cleaned = name.slice(0, 28);
      setDeviceName(cleaned);
      try {
        localStorage.setItem('airwave_device_name', cleaned);
      } catch {
        // Ignore storage restrictions
      }
      if (cleaned.trim()) {
        sendWs({type: 'peer:update', name: cleaned.trim()});
      }
    },
    [sendWs],
  );

  const syncTrackTransmission = useCallback((talking: boolean, muted: boolean, mode: TalkMode) => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const shouldTransmit = mode === 'duplex' ? !muted : talking;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = shouldTransmit;
    });
  }, []);

  const ensureMicrophone = useCallback(
    async (options?: {silent?: boolean}): Promise<MediaStream | null> => {
      if (localStreamRef.current) {
        const activeTracks = localStreamRef.current
          .getAudioTracks()
          .filter((t) => t.readyState === 'live');
        if (activeTracks.length > 0) {
          setMicReady(true);
          setMicError(null);
          return localStreamRef.current;
        }
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!options?.silent) {
          setMicError('Microphone access requires HTTPS or localhost on Android.');
        }
        return null;
      }

      try {
        const {echoCancellation, noiseSuppression, autoGainControl} = audioSettingsRef.current;
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation,
            noiseSuppression,
            autoGainControl,
          },
          video: false,
        });

        localStreamRef.current = stream;
        setMicReady(true);
        setMicError(null);
        syncTrackTransmission(isTalkingRef.current, isMutedRef.current, talkModeRef.current);

        // Attach local tracks to existing audio transceivers without requiring renegotiation
        for (const pc of peerConnectionsRef.current.values()) {
          const transceivers = pc.getTransceivers();
          for (const track of stream.getAudioTracks()) {
            const audioTransceiver = transceivers.find(
              (t) =>
                t.receiver.track?.kind === 'audio' ||
                t.sender.track?.kind === 'audio',
            );
            if (audioTransceiver) {
              await audioTransceiver.sender.replaceTrack(track);
            } else {
              pc.addTrack(track, stream);
            }
          }
        }

        return stream;
      } catch (err) {
        if (!options?.silent) {
          const message =
            err instanceof DOMException && err.name === 'NotAllowedError'
              ? 'Microphone permission denied. Allow microphone access in Chrome/Android settings to transmit voice.'
              : 'Could not access phone microphone. Check that no other app is locking it.';
          setMicError(message);
        }
        setMicReady(false);
        return null;
      }
    },
    [syncTrackTransmission],
  );

  const cleanupPeerConnection = useCallback((peerId: string) => {
    const pc = peerConnectionsRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      peerConnectionsRef.current.delete(peerId);
    }
    const audioEl = remoteAudioElsRef.current.get(peerId);
    if (audioEl) {
      audioEl.pause();
      audioEl.srcObject = null;
      remoteAudioElsRef.current.delete(peerId);
    }
    remoteStreamsRef.current.delete(peerId);
    pendingIceRef.current.delete(peerId);
  }, []);

  const cleanupAllPeers = useCallback(() => {
    for (const peerId of Array.from(peerConnectionsRef.current.keys())) {
      cleanupPeerConnection(peerId);
    }
  }, [cleanupPeerConnection]);

  const attachRemoteAudio = useCallback((peerId: string, stream: MediaStream) => {
    remoteStreamsRef.current.set(peerId, stream);
    let audioEl = remoteAudioElsRef.current.get(peerId);
    if (!audioEl) {
      audioEl = new Audio();
      audioEl.autoplay = true;
      (audioEl as unknown as {playsInline?: boolean}).playsInline = true;
      remoteAudioElsRef.current.set(peerId, audioEl);
    }
    audioEl.volume = audioSettingsRef.current.speakerVolume;
    audioEl.srcObject = stream;
    audioEl.play().catch(() => {
      // Playback resumes on next user tap if autoplay was gated
    });
  }, []);

  const createPeerConnection = useCallback(
    async (remotePeerId: string) => {
      const existing = peerConnectionsRef.current.get(remotePeerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({
        iceServers: ICE_SERVERS,
        iceCandidatePoolSize: 4,
      });
      peerConnectionsRef.current.set(remotePeerId, pc);

      const stream = localStreamRef.current;
      if (stream) {
        stream.getAudioTracks().forEach((track) => pc.addTrack(track, stream));
      } else {
        // Ensure audio transceiver exists even before mic permission is granted so listening still works
        pc.addTransceiver('audio', {direction: 'sendrecv'});
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendWs({
            type: 'signal:ice',
            targetPeerId: remotePeerId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        const [stream0] = event.streams;
        if (stream0) {
          attachRemoteAudio(remotePeerId, stream0);
        } else {
          const fallback = remoteStreamsRef.current.get(remotePeerId) || new MediaStream();
          fallback.addTrack(event.track);
          attachRemoteAudio(remotePeerId, fallback);
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        setPeers((prev) =>
          prev.map((p) =>
            p.id === remotePeerId
              ? {
                  ...p,
                  connectionState: state,
                  routeLabel:
                    state === 'connected'
                      ? p.routeLabel
                      : p.sameNetwork
                        ? 'Wi-Fi Relay'
                        : 'Internet Relay',
                }
              : p,
          ),
        );
      };

      return pc;
    },
    [attachRemoteAudio, sendWs],
  );

  const flushPendingIce = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queue = pendingIceRef.current.get(peerId);
    if (!queue || queue.length === 0) return;
    pendingIceRef.current.delete(peerId);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidate
      }
    }
  }, []);

  // Poll real WebRTC transport stats every 2 seconds when connected
  useEffect(() => {
    if (!channel) return;
    const interval = window.setInterval(async () => {
      for (const [peerId, pc] of peerConnectionsRef.current.entries()) {
        if (pc.connectionState !== 'connected') continue;
        try {
          const stats = await pc.getStats();
          let activePair: RTCStats | undefined;
          const candidates = new Map<string, Record<string, unknown>>();

          stats.forEach((report) => {
            if (report.type === 'local-candidate' || report.type === 'remote-candidate') {
              candidates.set(report.id, report as unknown as Record<string, unknown>);
            }
            if (report.type === 'candidate-pair' && (report as {nominated?: boolean}).nominated) {
              activePair = report;
            }
          });

          if (activePair) {
            const pairRecord = activePair as unknown as {
              localCandidateId?: string;
              remoteCandidateId?: string;
              currentRoundTripTime?: number;
            };
            const localCand = pairRecord.localCandidateId
              ? candidates.get(pairRecord.localCandidateId)
              : undefined;
            const candType = String(localCand?.candidateType || '');
            const routeLabel =
              candType === 'host'
                ? 'Direct Wi-Fi LAN'
                : candType === 'srflx' || candType === 'prflx'
                  ? 'Internet P2P'
                  : candType === 'relay'
                    ? 'Internet Relay'
                    : 'Peer Link';
            const rttMs =
              typeof pairRecord.currentRoundTripTime === 'number'
                ? Math.round(pairRecord.currentRoundTripTime * 1000)
                : null;

            setPeers((prev) =>
              prev.map((p) => (p.id === peerId ? {...p, routeLabel, rttMs} : p)),
            );
          }
        } catch {
          // Stats unavailable
        }
      }
    }, 2000);

    return () => window.clearInterval(interval);
  }, [channel]);

  // Real-time Web Audio level meter + Internet/Android PCM relay uplink when needed
  useEffect(() => {
    let rafId = 0;
    let analyser: AnalyserNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let processor: ScriptProcessorNode | null = null;
    let silentGain: GainNode | null = null;

    if (micReady && localStreamRef.current) {
      const ctx = getSharedAudioContext();
      if (ctx) {
        try {
          analyser = ctx.createAnalyser();
          analyser.fftSize = 128;
          source = ctx.createMediaStreamSource(localStreamRef.current);
          source.connect(analyser);

          processor = ctx.createScriptProcessor(1024, 1, 1);
          silentGain = ctx.createGain();
          silentGain.gain.value = 0;

          processor.onaudioprocess = (ev) => {
            const activeTx =
              talkModeRef.current === 'duplex' ? !isMutedRef.current : isTalkingRef.current;
            if (!activeTx || !channelRef.current || peersRef.current.length === 0) return;

            // Relay over WebSocket whenever any peer is not directly connected via WebRTC (e.g., native Android or strict cellular NAT)
            const needsRelay = peersRef.current.some(
              (p) => peerConnectionsRef.current.get(p.id)?.connectionState !== 'connected',
            );
            if (!needsRelay) return;

            const input = ev.inputBuffer.getChannelData(0);
            const b64 = encodePcmToBase64(input, ctx.sampleRate);
            sendWs({type: 'audio:frame', data: b64});
          };

          source.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(ctx.destination);
        } catch {
          analyser = null;
        }
      }
    }

    const buffer = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;

    const tick = () => {
      if (
        analyser &&
        buffer &&
        (talkModeRef.current === 'duplex' ? !isMutedRef.current : isTalkingRef.current)
      ) {
        analyser.getByteTimeDomainData(buffer);
        let peak = 0;
        for (let i = 0; i < buffer.length; i++) {
          const v = Math.abs(buffer[i] - 128) / 128;
          if (v > peak) peak = v;
        }
        setLocalAudioLevel((prev) => prev * 0.55 + Math.min(1, peak * 2.4) * 0.45);
      } else {
        setLocalAudioLevel((prev) => (prev < 0.01 ? 0 : prev * 0.72));
      }

      const relayActive = Date.now() < relayRxUntilRef.current;
      const anyRemoteTalking = peersRef.current.some(
        (p) =>
          p.isTalking ||
          (p.mode === 'duplex' && !p.isMuted && p.connectionState === 'connected'),
      );
      setRemoteAudioLevel((prev) => {
        const target = relayActive
          ? Math.max(0.3, relayRxLevelRef.current)
          : anyRemoteTalking
            ? 0.55 + Math.random() * 0.25
            : 0;
        return prev * 0.65 + target * 0.35;
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      try {
        processor?.disconnect();
        silentGain?.disconnect();
        source?.disconnect();
        analyser?.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [micReady, sendWs]);

  // Call duration timer while connected to a channel with at least one peer
  useEffect(() => {
    if (!channel || peers.length === 0) {
      setCallSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [channel, peers.length]);

  // WebSocket lifecycle and signaling dispatch
  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        setSignalingStatus('connected');
        // Rejoin active channel seamlessly after reconnect
        if (channelRef.current) {
          ws.send(
            JSON.stringify({
              type: 'channel:join',
              channel: channelRef.current,
              phoneId: phoneIdRef.current,
              name: deviceNameRef.current.trim() || `${detectDefaultDevicePrefix()}-${phoneIdRef.current}`,
              isPublic: isPublicRef.current,
              mode: talkModeRef.current,
            }),
          );
        }
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        const type = String(msg.type || '');

        if (type === 'session:init') {
          const nextSelfId = String(msg.peerId || '');
          selfIdRef.current = nextSelfId;
          setSelfId(nextSelfId);
          if (typeof msg.autoChannel === 'string' && msg.autoChannel) {
            setAutoChannel(msg.autoChannel);
          }
          if (typeof msg.internetChannel === 'string' && msg.internetChannel) {
            setInternetChannel(msg.internetChannel);
          }
          if (Array.isArray(msg.rooms)) {
            setLobbyRooms(msg.rooms as RoomSummary[]);
          }
          if (Array.isArray(msg.onlinePeers)) {
            setOnlinePeers(msg.onlinePeers as OnlineDirectoryPeer[]);
          }
          ws.send(
            JSON.stringify({
              type: 'peer:register',
              phoneId: phoneIdRef.current,
              name: deviceNameRef.current.trim() || `${detectDefaultDevicePrefix()}-${phoneIdRef.current}`,
            }),
          );
          return;
        }

        if (type === 'identity:assigned') {
          const assignedPhoneId = String(msg.phoneId || '').replace(/\D/g, '').slice(0, 2);
          if (assignedPhoneId.length === 2) {
            setPhoneId(assignedPhoneId);
            phoneIdRef.current = assignedPhoneId;
            try {
              localStorage.setItem('airwave_phone_id', assignedPhoneId);
            } catch {
              // Ignore storage restrictions
            }
          }
          return;
        }

        if (type === 'lobby:online') {
          if (Array.isArray(msg.peers)) {
            setOnlinePeers(msg.peers as OnlineDirectoryPeer[]);
          }
          return;
        }

        if (type === 'party:status') {
          setPartyNotice({kind: 'status', text: String(msg.message || '')});
          return;
        }

        if (type === 'party:error') {
          setPartyNotice({kind: 'error', text: String(msg.message || '')});
          return;
        }

        if (type === 'party:invited') {
          const fromPhoneId = String(msg.fromPhoneId || '');
          const fromName = String(msg.fromName || 'Phone');
          playCallPing(true);
          vibratePulse(60);
          setPartyNotice({
            kind: 'status',
            text: `Linked with ${fromPhoneId ? `ID ${fromPhoneId} · ` : ''}${fromName}`,
          });
          return;
        }

        if (type === 'lobby:rooms') {
          if (Array.isArray(msg.rooms)) {
            setLobbyRooms(msg.rooms as RoomSummary[]);
          }
          return;
        }

        if (type === 'channel:joined') {
          const nextChannel = String(msg.channel || '');
          const joinedPeers = (Array.isArray(msg.peers) ? msg.peers : []) as PeerInfo[];
          if (channelRef.current && channelRef.current !== nextChannel) {
            cleanupAllPeers();
          }
          setChannel(nextChannel);
          setPeers(joinedPeers);
          return;
        }

        if (type === 'peer:joined') {
          const newPeer = msg.peer as PeerInfo;
          if (!newPeer?.id) return;
          setPeers((prev) => (prev.some((p) => p.id === newPeer.id) ? prev : [...prev, newPeer]));
          playCallPing(audioSettingsRef.current.rogerBeep);

          const pc = await createPeerConnection(newPeer.id);
          const offer = await pc.createOffer({offerToReceiveAudio: true});
          await pc.setLocalDescription(offer);
          sendWs({
            type: 'signal:offer',
            targetPeerId: newPeer.id,
            sdp: pc.localDescription,
          });
          return;
        }

        if (type === 'peer:updated') {
          const updated = msg.peer as PeerInfo;
          if (!updated?.id) return;
          setPeers((prev) =>
            prev.map((p) => (p.id === updated.id ? {...p, ...updated} : p)),
          );
          return;
        }

        if (type === 'peer:left') {
          const leftId = String(msg.peerId || '');
          cleanupPeerConnection(leftId);
          setPeers((prev) => prev.filter((p) => p.id !== leftId));
          return;
        }

        if (type === 'signal:offer') {
          const fromId = String(msg.fromPeerId || '');
          if (!fromId || !msg.sdp) return;
          const pc = await createPeerConnection(fromId);
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
          await flushPendingIce(fromId, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendWs({
            type: 'signal:answer',
            targetPeerId: fromId,
            sdp: pc.localDescription,
          });
          return;
        }

        if (type === 'signal:answer') {
          const fromId = String(msg.fromPeerId || '');
          const pc = peerConnectionsRef.current.get(fromId);
          if (!pc || !msg.sdp) return;
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
          await flushPendingIce(fromId, pc);
          return;
        }

        if (type === 'signal:ice') {
          const fromId = String(msg.fromPeerId || '');
          const candidate = msg.candidate as RTCIceCandidateInit | undefined;
          if (!fromId || !candidate) return;
          const pc = peerConnectionsRef.current.get(fromId);
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch {
              // Ignore candidate error
            }
          } else {
            const queue = pendingIceRef.current.get(fromId) || [];
            queue.push(candidate);
            pendingIceRef.current.set(fromId, queue);
          }
          return;
        }

        if (type === 'audio:frame') {
          const fromId = String(msg.fromPeerId || '');
          const data = typeof msg.data === 'string' ? msg.data : '';
          if (!data) return;
          if (peerConnectionsRef.current.get(fromId)?.connectionState === 'connected') {
            return;
          }
          playRelayedPcm(data);
          return;
        }

        if (type === 'channel:nudge') {
          const item: ChannelMessage = {
            id: String(msg.id || Date.now()),
            fromPeerId: String(msg.fromPeerId || ''),
            fromName: String(msg.fromName || 'Phone'),
            text: String(msg.text || ''),
            kind: msg.kind === 'page' ? 'page' : msg.kind === 'alert' ? 'alert' : 'message',
            timestamp: Number(msg.timestamp || Date.now()),
          };
          setMessages((prev) => [...prev.slice(-24), item]);
          if (item.fromPeerId !== selfIdRef.current) {
            if (item.kind === 'page') {
              setIncomingPage({
                id: item.id,
                fromName: item.fromName,
                timestamp: item.timestamp,
              });
              triggerBackgroundPageWake(item.fromName);
            } else if (item.kind === 'alert') {
              playCallPing(true);
              vibratePulse([90, 60, 90]);
            }
          }
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setSignalingStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(connect, 1800);
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
      cleanupAllPeers();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [
    cleanupAllPeers,
    cleanupPeerConnection,
    createPeerConnection,
    flushPendingIce,
    playRelayedPcm,
    sendWs,
    triggerBackgroundPageWake,
  ]);

  const joinChannel = useCallback(
    async (
      rawChannel: string,
      options?: {isPublic?: boolean; silentMic?: boolean; syncUrl?: boolean},
    ) => {
      const cleanChannel = rawChannel.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
      if (!cleanChannel) return;

      manualLeftRef.current = false;
      getSharedAudioContext();
      primeSpeechSynthesis();
      await ensureMicrophone({silent: options?.silentMic});

      cleanupAllPeers();
      setMessages([]);
      setIncomingPage(null);
      const nextPublic = options?.isPublic ?? isPublicRef.current;
      setIsPublicChannel(nextPublic);
      setChannel(cleanChannel);
      setIsTalking(false);
      setIsMuted(false);
      syncTrackTransmission(false, false, talkModeRef.current);

      sendWs({
        type: 'channel:join',
        channel: cleanChannel,
        phoneId: phoneIdRef.current,
        name: deviceNameRef.current.trim() || `${detectDefaultDevicePrefix()}-${phoneIdRef.current}`,
        isPublic: nextPublic,
        mode: talkModeRef.current,
      });

      if (options?.syncUrl !== false) {
        try {
          const url = new URL(window.location.href);
          url.searchParams.set('channel', cleanChannel);
          window.history.replaceState({}, '', url.toString());
        } catch {
          // Ignore history restriction
        }
      }
    },
    [cleanupAllPeers, ensureMicrophone, sendWs, syncTrackTransmission],
  );

  const leaveChannel = useCallback(() => {
    manualLeftRef.current = true;
    setIsTalking(false);
    syncTrackTransmission(false, isMutedRef.current, talkModeRef.current);
    sendWs({type: 'channel:leave'});
    cleanupAllPeers();
    setChannel(null);
    setPeers([]);
    setMessages([]);
    setIncomingPage(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('channel');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore
    }
  }, [cleanupAllPeers, sendWs, syncTrackTransmission]);

  const startTalking = useCallback(async () => {
    if (!channelRef.current || talkModeRef.current !== 'ptt') return;
    getSharedAudioContext();
    primeSpeechSynthesis();
    if (!localStreamRef.current) {
      const stream = await ensureMicrophone();
      if (!stream) return;
    }
    for (const audioEl of remoteAudioElsRef.current.values()) {
      if (audioEl.paused) {
        audioEl.play().catch(() => {});
      }
    }
    if (isTalkingRef.current) return;
    setIsTalking(true);
    syncTrackTransmission(true, isMutedRef.current, 'ptt');
    playKeyDownChime(audioSettingsRef.current.rogerBeep);
    vibratePulse(28);
    sendWs({type: 'peer:update', isTalking: true, mode: 'ptt'});
  }, [ensureMicrophone, sendWs, syncTrackTransmission]);

  const stopTalking = useCallback(() => {
    if (!isTalkingRef.current) return;
    setIsTalking(false);
    syncTrackTransmission(false, isMutedRef.current, talkModeRef.current);
    playRogerBeep(audioSettingsRef.current.rogerBeep);
    vibratePulse(18);
    sendWs({type: 'peer:update', isTalking: false});
  }, [sendWs, syncTrackTransmission]);

  const switchTalkMode = useCallback(
    async (nextMode: TalkMode) => {
      setTalkMode(nextMode);
      setIsTalking(false);
      if (nextMode === 'duplex') {
        await ensureMicrophone();
        syncTrackTransmission(false, isMutedRef.current, 'duplex');
      } else {
        syncTrackTransmission(false, isMutedRef.current, 'ptt');
      }
      sendWs({type: 'peer:update', mode: nextMode, isTalking: false, isMuted: isMutedRef.current});
    },
    [ensureMicrophone, sendWs, syncTrackTransmission],
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !isMutedRef.current;
    setIsMuted(nextMuted);
    syncTrackTransmission(isTalkingRef.current, nextMuted, talkModeRef.current);
    sendWs({type: 'peer:update', isMuted: nextMuted});
  }, [sendWs, syncTrackTransmission]);

  const togglePublicVisibility = useCallback(() => {
    const next = !isPublicRef.current;
    setIsPublicChannel(next);
    sendWs({type: 'peer:update', isPublic: next});
  }, [sendWs]);

  const sendNudge = useCallback(
    (text: string, kind: 'alert' | 'message' | 'page' = 'message') => {
      if (!channelRef.current || !text.trim()) return;
      sendWs({type: 'channel:nudge', text: text.trim(), kind});
    },
    [sendWs],
  );

  const sendPage = useCallback(() => {
    if (!channelRef.current) return;
    getSharedAudioContext();
    primeSpeechSynthesis();
    playCallPing(true);
    vibratePulse(35);
    sendWs({type: 'channel:nudge', text: 'AirWave Page', kind: 'page'});
  }, [sendWs]);

  const addPartyByPhoneId = useCallback(
    (rawTargetId: string) => {
      const cleanId = rawTargetId.replace(/\D/g, '').slice(0, 2);
      if (!cleanId) {
        setPartyNotice({kind: 'error', text: 'Enter a 2-digit Phone ID to add.'});
        return;
      }
      primeSpeechSynthesis();
      const padded = cleanId.padStart(2, '0');
      sendWs({type: 'party:add', targetPhoneId: padded});
    },
    [sendWs],
  );

  const updateAudioSettings = useCallback(
    async (patch: Partial<AudioSettings>) => {
      setAudioSettings((prev) => {
        const next = {...prev, ...patch};
        if (typeof patch.speakerVolume === 'number') {
          for (const el of remoteAudioElsRef.current.values()) {
            el.volume = patch.speakerVolume;
          }
        }
        return next;
      });
      if (
        patch.echoCancellation !== undefined ||
        patch.noiseSuppression !== undefined ||
        patch.autoGainControl !== undefined
      ) {
        if (localStreamRef.current) {
          localStreamRef.current.getTracks().forEach((t) => t.stop());
          localStreamRef.current = null;
          await ensureMicrophone();
        }
      }
    },
    [ensureMicrophone],
  );

  return {
    signalingStatus,
    selfId,
    phoneId,
    updatePhoneId,
    deviceName,
    updateDeviceName,
    channel,
    autoChannel,
    internetChannel,
    manualLeftRef,
    isPublicChannel,
    togglePublicVisibility,
    talkMode,
    switchTalkMode,
    isTalking,
    isMuted,
    toggleMute,
    micReady,
    micError,
    ensureMicrophone,
    peers,
    onlinePeers,
    partyNotice,
    dismissPartyNotice,
    addPartyByPhoneId,
    lobbyRooms,
    messages,
    incomingPage,
    dismissPage,
    notificationPermission,
    requestPagerPermission,
    localAudioLevel,
    remoteAudioLevel,
    callSeconds,
    audioSettings,
    updateAudioSettings,
    joinChannel,
    leaveChannel,
    startTalking,
    stopTalking,
    sendNudge,
    sendPage,
  };
}
