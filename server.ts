import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import {createServer as createViteServer} from 'vite';
import {WebSocket, WebSocketServer} from 'ws';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

interface PeerRecord {
  id: string;
  phoneId: string;
  name: string;
  networkHash: string;
  channel: string | null;
  isPublic: boolean;
  isTalking: boolean;
  isMuted: boolean;
  mode: 'ptt' | 'duplex';
  joinedAt: number;
  ws: WebSocket;
}

interface RoomSummary {
  channel: string;
  hostName: string;
  peerCount: number;
  sameNetwork: boolean;
}

const peers = new Map<string, PeerRecord>();
const rooms = new Map<string, Set<string>>();

function normalizePhoneId(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '').slice(0, 2);
  if (!digits) return null;
  const num = Number(digits);
  if (!Number.isInteger(num) || num < 0 || num > 99) return null;
  return String(num).padStart(2, '0');
}

function isPhoneIdTaken(phoneId: string, excludePeerId?: string): boolean {
  for (const peer of peers.values()) {
    if (excludePeerId && peer.id === excludePeerId) continue;
    if (peer.phoneId === phoneId) return true;
  }
  return false;
}

function allocateUniquePhoneId(preferred?: string | null, excludePeerId?: string): string {
  if (preferred && !isPhoneIdTaken(preferred, excludePeerId)) {
    return preferred;
  }
  for (let attempt = 0; attempt < 40; attempt++) {
    const candidate = String(Math.floor(10 + Math.random() * 90));
    if (!isPhoneIdTaken(candidate, excludePeerId)) {
      return candidate;
    }
  }
  for (let n = 1; n <= 99; n++) {
    const candidate = String(n).padStart(2, '0');
    if (!isPhoneIdTaken(candidate, excludePeerId)) {
      return candidate;
    }
  }
  return String(Math.floor(10 + Math.random() * 90));
}

function getClientIp(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function hashNetwork(ip: string): string {
  // Normalize IPv4-mapped IPv6 addresses like ::ffff:192.168.1.10
  const cleanIp = ip.replace(/^::ffff:/, '');
  // Group by /24 for IPv4 local/shared Wi-Fi matching, or full string fallback
  const parts = cleanIp.split('.');
  const prefix = parts.length === 4 ? `${parts[0]}.${parts[1]}.${parts[2]}` : cleanIp;
  return crypto.createHash('sha256').update(prefix).digest('hex').slice(0, 12);
}

function safeSend(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function serializePeer(p: PeerRecord, viewerNetworkHash: string) {
  return {
    id: p.id,
    phoneId: p.phoneId,
    name: p.name,
    isTalking: p.isTalking,
    isMuted: p.isMuted,
    mode: p.mode,
    sameNetwork: p.networkHash === viewerNetworkHash,
    joinedAt: p.joinedAt,
  };
}

function getOnlineDirectoryForViewer(viewer: PeerRecord) {
  return Array.from(peers.values())
    .filter((p) => p.id !== viewer.id)
    .map((p) => ({
      id: p.id,
      phoneId: p.phoneId,
      name: p.name,
      channel: p.channel,
      sameNetwork: p.networkHash === viewer.networkHash,
    }))
    .sort((a, b) => Number(b.sameNetwork) - Number(a.sameNetwork) || a.phoneId.localeCompare(b.phoneId));
}

function broadcastOnlineDirectory() {
  for (const peer of peers.values()) {
    safeSend(peer.ws, {
      type: 'lobby:online',
      peers: getOnlineDirectoryForViewer(peer),
    });
  }
}

function getPublicRoomsForViewer(viewerNetworkHash: string): RoomSummary[] {
  const result: RoomSummary[] = [];
  for (const [channel, memberIds] of rooms.entries()) {
    if (memberIds.size === 0) continue;
    const members = Array.from(memberIds)
      .map((id) => peers.get(id))
      .filter((p): p is PeerRecord => Boolean(p));
    const hasPublic = members.some((m) => m.isPublic);
    if (!hasPublic) continue;

    const host = members[0];
    const sameNetwork = members.some((m) => m.networkHash === viewerNetworkHash);
    result.push({
      channel,
      hostName: host?.name || 'Android Phone',
      peerCount: members.length,
      sameNetwork,
    });
  }
  return result.sort((a, b) => Number(b.sameNetwork) - Number(a.sameNetwork) || b.peerCount - a.peerCount);
}

function broadcastLobbyRooms() {
  for (const peer of peers.values()) {
    safeSend(peer.ws, {
      type: 'lobby:rooms',
      rooms: getPublicRoomsForViewer(peer.networkHash),
    });
  }
}

function broadcastToRoom(channel: string, senderId: string | null, buildPayload: (recipient: PeerRecord) => unknown) {
  const memberIds = rooms.get(channel);
  if (!memberIds) return;
  for (const id of memberIds) {
    if (senderId && id === senderId) continue;
    const recipient = peers.get(id);
    if (recipient) {
      safeSend(recipient.ws, buildPayload(recipient));
    }
  }
}

function removePeerFromRoom(peer: PeerRecord) {
  if (!peer.channel) return;
  const oldChannel = peer.channel;
  const memberIds = rooms.get(oldChannel);
  if (memberIds) {
    memberIds.delete(peer.id);
    if (memberIds.size === 0) {
      rooms.delete(oldChannel);
    } else {
      broadcastToRoom(oldChannel, peer.id, () => ({
        type: 'peer:left',
        peerId: peer.id,
      }));
    }
  }
  peer.channel = null;
  peer.isTalking = false;
  broadcastLobbyRooms();
  broadcastOnlineDirectory();
}

function movePeerIntoChannel(peer: PeerRecord, targetChannel: string) {
  if (peer.channel && peer.channel !== targetChannel) {
    removePeerFromRoom(peer);
  }
  peer.isTalking = false;
  peer.isMuted = false;
  peer.channel = targetChannel;
  peer.joinedAt = Date.now();

  let memberSet = rooms.get(targetChannel);
  if (!memberSet) {
    memberSet = new Set<string>();
    rooms.set(targetChannel, memberSet);
  }
  const alreadyMember = memberSet.has(peer.id);
  memberSet.add(peer.id);

  const existingPeers = Array.from(memberSet)
    .filter((id) => id !== peer.id)
    .map((id) => peers.get(id))
    .filter((p): p is PeerRecord => Boolean(p))
    .map((p) => serializePeer(p, peer.networkHash));

  safeSend(peer.ws, {
    type: 'channel:joined',
    channel: targetChannel,
    selfId: peer.id,
    phoneId: peer.phoneId,
    peers: existingPeers,
  });

  if (!alreadyMember) {
    broadcastToRoom(targetChannel, peer.id, (recipient) => ({
      type: 'peer:joined',
      peer: serializePeer(peer, recipient.networkHash),
    }));
  }

  broadcastLobbyRooms();
  broadcastOnlineDirectory();
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      connectedDevices: peers.size,
      activeChannels: rooms.size,
    });
  });

  app.get('/api/app-info', (_req, res) => {
    res.json({
      appUrl: process.env.APP_URL || '',
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({noServer: true});

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (reqUrl.pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {server},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  wss.on('connection', (ws, req) => {
    const peerId = crypto.randomUUID().slice(0, 8);
    const networkHash = hashNetwork(getClientIp(req));
    const initialPhoneId = allocateUniquePhoneId();
    const peer: PeerRecord = {
      id: peerId,
      phoneId: initialPhoneId,
      name: `Phone-${initialPhoneId}`,
      networkHash,
      channel: null,
      isPublic: false,
      isTalking: false,
      isMuted: false,
      mode: 'ptt',
      joinedAt: Date.now(),
      ws,
    };
    peers.set(peerId, peer);

    // Send initial identity, automatic same-Wi-Fi channel, global internet channel, and open nearby channels
    const autoChannel = `WIFI-${networkHash.slice(0, 4).toUpperCase()}`;
    const internetChannel = 'AIRWAVE-NET';
    safeSend(ws, {
      type: 'session:init',
      peerId,
      phoneId: initialPhoneId,
      defaultName: peer.name,
      networkHash,
      autoChannel,
      internetChannel,
      rooms: getPublicRoomsForViewer(networkHash),
      onlinePeers: getOnlineDirectoryForViewer(peer),
    });
    broadcastOnlineDirectory();

    let isAlive = true;
    ws.on('pong', () => {
      isAlive = true;
    });

    const heartbeat = setInterval(() => {
      if (!isAlive) {
        ws.terminate();
        return;
      }
      isAlive = false;
      ws.ping();
    }, 25000);

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      const type = String(msg.type || '');

      if (type === 'peer:register') {
        const requestedPhoneId = normalizePhoneId(msg.phoneId);
        const assignedPhoneId = allocateUniquePhoneId(requestedPhoneId, peer.id);
        peer.phoneId = assignedPhoneId;
        const cleanName = String(msg.name || '').trim().slice(0, 28);
        if (cleanName) {
          peer.name = cleanName;
        }
        if (requestedPhoneId !== assignedPhoneId) {
          safeSend(ws, {
            type: 'identity:assigned',
            phoneId: assignedPhoneId,
            name: peer.name,
          });
        }
        if (peer.channel) {
          broadcastToRoom(peer.channel, peer.id, (recipient) => ({
            type: 'peer:updated',
            peer: serializePeer(peer, recipient.networkHash),
          }));
        }
        broadcastOnlineDirectory();
        return;
      }

      if (type === 'channel:join') {
        const rawChannel = String(msg.channel || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);
        if (!rawChannel) return;

        const requestedPhoneId = normalizePhoneId(msg.phoneId);
        if (requestedPhoneId) {
          const assigned = allocateUniquePhoneId(requestedPhoneId, peer.id);
          peer.phoneId = assigned;
          if (assigned !== requestedPhoneId) {
            safeSend(ws, {
              type: 'identity:assigned',
              phoneId: assigned,
              name: peer.name,
            });
          }
        }

        const cleanName = String(msg.name || peer.name).trim().slice(0, 28) || peer.name;
        const isPublic = Boolean(msg.isPublic);
        const mode = msg.mode === 'duplex' ? 'duplex' : 'ptt';

        peer.name = cleanName;
        peer.isPublic = isPublic;
        peer.mode = mode;

        movePeerIntoChannel(peer, rawChannel);
        return;
      }

      if (type === 'channel:leave') {
        removePeerFromRoom(peer);
        return;
      }

      if (type === 'peer:update') {
        if (msg.phoneId !== undefined) {
          const nextPhoneId = normalizePhoneId(msg.phoneId);
          if (!nextPhoneId) {
            safeSend(ws, {
              type: 'party:error',
              message: 'Enter a valid 2-digit Phone ID (00-99).',
            });
          } else if (isPhoneIdTaken(nextPhoneId, peer.id)) {
            safeSend(ws, {
              type: 'party:error',
              message: `Phone ID ${nextPhoneId} is already in use by another online phone.`,
            });
            safeSend(ws, {
              type: 'identity:assigned',
              phoneId: peer.phoneId,
              name: peer.name,
            });
          } else {
            peer.phoneId = nextPhoneId;
          }
        }
        if (typeof msg.name === 'string' && msg.name.trim()) {
          peer.name = msg.name.trim().slice(0, 28);
        }
        if (typeof msg.isTalking === 'boolean') {
          peer.isTalking = msg.isTalking;
        }
        if (typeof msg.isMuted === 'boolean') {
          peer.isMuted = msg.isMuted;
        }
        if (msg.mode === 'ptt' || msg.mode === 'duplex') {
          peer.mode = msg.mode;
        }
        if (typeof msg.isPublic === 'boolean') {
          peer.isPublic = msg.isPublic;
          broadcastLobbyRooms();
        }

        if (peer.channel) {
          broadcastToRoom(peer.channel, peer.id, (recipient) => ({
            type: 'peer:updated',
            peer: serializePeer(peer, recipient.networkHash),
          }));
        }
        broadcastOnlineDirectory();
        return;
      }

      if (type === 'party:add') {
        const targetPhoneId = normalizePhoneId(msg.targetPhoneId);
        if (!targetPhoneId) {
          safeSend(ws, {
            type: 'party:error',
            message: 'Enter a 2-digit Phone ID to add.',
          });
          return;
        }
        if (targetPhoneId === peer.phoneId) {
          safeSend(ws, {
            type: 'party:error',
            message: 'That is your own Phone ID.',
          });
          return;
        }
        const target = Array.from(peers.values()).find(
          (p) => p.phoneId === targetPhoneId && p.id !== peer.id,
        );
        if (!target) {
          safeSend(ws, {
            type: 'party:error',
            message: `Phone ID ${targetPhoneId} is not online right now.`,
          });
          return;
        }

        if (!peer.channel) {
          peer.isPublic = true;
          movePeerIntoChannel(peer, 'AIRWAVE-NET');
        }
        const activeChannel = peer.channel!;

        if (target.channel === activeChannel) {
          safeSend(ws, {
            type: 'party:status',
            message: `ID ${target.phoneId} (${target.name}) is already in this call.`,
          });
          return;
        }

        target.isPublic = peer.isPublic;
        movePeerIntoChannel(target, activeChannel);
        safeSend(target.ws, {
          type: 'party:invited',
          channel: activeChannel,
          fromPhoneId: peer.phoneId,
          fromName: peer.name,
        });
        safeSend(ws, {
          type: 'party:status',
          message: `Added ID ${target.phoneId} (${target.name}) to call.`,
        });
        return;
      }

      if (type === 'signal:offer' || type === 'signal:answer' || type === 'signal:ice') {
        const targetId = String(msg.targetPeerId || '');
        if (!targetId || !peer.channel) return;
        const target = peers.get(targetId);
        if (!target || target.channel !== peer.channel) return;

        safeSend(target.ws, {
          type,
          fromPeerId: peer.id,
          sdp: msg.sdp,
          candidate: msg.candidate,
        });
        return;
      }

      if (type === 'audio:frame') {
        if (!peer.channel) return;
        const pcmBase64 = typeof msg.data === 'string' ? msg.data : '';
        if (!pcmBase64 || pcmBase64.length > 16384) return;
        broadcastToRoom(peer.channel, peer.id, () => ({
          type: 'audio:frame',
          fromPeerId: peer.id,
          fromPhoneId: peer.phoneId,
          fromName: peer.name,
          data: pcmBase64,
        }));
        return;
      }

      if (type === 'channel:nudge') {
        if (!peer.channel) return;
        const text = String(msg.text || 'Chime').trim().slice(0, 140);
        const kind = msg.kind === 'page' ? 'page' : msg.kind === 'alert' ? 'alert' : 'message';
        broadcastToRoom(peer.channel, null, () => ({
          type: 'channel:nudge',
          id: crypto.randomUUID().slice(0, 8),
          fromPeerId: peer.id,
          fromPhoneId: peer.phoneId,
          fromName: peer.name,
          text,
          kind,
          timestamp: Date.now(),
        }));
      }
    });

    ws.on('close', () => {
      clearInterval(heartbeat);
      removePeerFromRoom(peer);
      peers.delete(peer.id);
      broadcastOnlineDirectory();
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AirWave Intercom listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
