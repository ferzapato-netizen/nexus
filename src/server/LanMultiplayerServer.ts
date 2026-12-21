import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import type { Express, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  LanInfoResponse,
  LanPlayerSummary,
  LanRoomState,
  LanRoomSummary,
  LanVehicleNetSnapshot,
} from '../types/multiplayer.ts';
import { BotDifficulty, RealityState } from '../types/game.ts';

interface InternalPlayer extends LanPlayerSummary {
  reconnectToken: string;
  socket: WebSocket | null;
  disconnectedAt: number | null;
  latestState: LanVehicleNetSnapshot | null;
  lastStateSentAt: number;
}

interface InternalRoom {
  code: string;
  name: string;
  hostId: string;
  trackId: string;
  laps: number;
  botCount: number;
  difficulty: BotDifficulty;
  initialReality: RealityState;
  realityState: RealityState;
  status: LanRoomState['status'];
  countdownEndsAt: number | null;
  raceStartedAt: number | null;
  maxPlayers: number;
  players: Map<string, InternalPlayer>;
  createdAt: number;
  countdownTimer: NodeJS.Timeout | null;
}

const MAX_PAYLOAD_BYTES = 4096;
const RECONNECT_GRACE_MS = 15000;
const BROADCAST_INTERVAL_MS = 50; // 20 Hz efficient LAN broadcasts
const ROOM_TTL_EMPTY_MS = 60000;
const MAX_ROOMS = 24;

function getLocalLanIpv4(): string | null {
  const nets = os.networkInterfaces();
  const candidates: string[] = [];
  for (const name of Object.keys(nets)) {
    const entries = nets[name];
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push(net.address);
      }
    }
  }
  const privateLan = candidates.find(
    (ip) =>
      ip.startsWith('192.168.') ||
      ip.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)
  );
  return privateLan ?? candidates[0] ?? null;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

function safeText(val: unknown, fallback: string, maxLen = 28): string {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.replace(/[^\w\s\-./()áéíóúÁÉÍÓÚñÑ]/g, '').trim();
  return cleaned.slice(0, maxLen) || fallback;
}

function safeFinite(val: unknown, fallback = 0, limit = 100000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(-limit, Math.min(limit, n));
}

function safeDifficulty(val: unknown): BotDifficulty {
  if (val === 'easy' || val === 'normal' || val === 'hard') return val;
  return 'normal';
}

function safeReality(val: unknown): RealityState {
  return val === 'CORRUPT' ? 'CORRUPT' : 'STABLE';
}

function safeTokenEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Lightweight, zero-cost LAN multiplayer server riding on the existing Express + httpServer.
 * Uses WebSocket at /ws/multiplayer with room isolation, 20 Hz state batching,
 * 15s disconnect grace reconnect tokens, host migration, and synchronized reality/glitch events.
 */
export class LanMultiplayerServer {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly wss: WebSocketServer;
  private readonly broadcastTimer: NodeJS.Timeout;
  private readonly sweepTimer: NodeJS.Timeout;
  private readonly port: number;

  constructor(app: Express, httpServer: http.Server, port: number) {
    this.port = port;
    this.registerHttpRoutes(app);

    this.wss = new WebSocketServer({
      server: httpServer,
      path: '/ws/multiplayer',
      maxPayload: MAX_PAYLOAD_BYTES,
    });
    this.wss.on('connection', (ws) => this.handleConnection(ws));

    this.broadcastTimer = setInterval(() => this.broadcastDeltas(), BROADCAST_INTERVAL_MS);
    this.sweepTimer = setInterval(() => this.sweepDisconnected(), 1500);
  }

  private registerHttpRoutes(app: Express): void {
    app.get('/api/multiplayer/lan-info', (_req: Request, res: Response) => {
      const lanIp = getLocalLanIpv4();
      const info: LanInfoResponse = {
        lanIp,
        port: this.port,
        lanUrl: lanIp ? `http://${lanIp}:${this.port}` : null,
        wsPath: '/ws/multiplayer',
        firewallNote: `Permite tráfico TCP entrante en el puerto ${this.port} en el Firewall de Windows (red privada) y conecta los equipos a la misma red Wi-Fi / LAN.`,
      };
      res.json(info);
    });

    app.get('/api/multiplayer/rooms', (_req: Request, res: Response) => {
      const list: LanRoomSummary[] = [];
      for (const room of this.rooms.values()) {
        list.push(this.toSummary(room));
      }
      res.json({ rooms: list });
    });
  }

  private toSummary(room: InternalRoom): LanRoomSummary {
    const host = room.players.get(room.hostId);
    let connectedCount = 0;
    for (const p of room.players.values()) {
      if (p.connected || p.disconnectedAt !== null) connectedCount++;
    }
    return {
      code: room.code,
      name: room.name,
      hostName: host?.name ?? 'ANFITRIÓN',
      trackId: room.trackId,
      laps: room.laps,
      botCount: room.botCount,
      difficulty: room.difficulty,
      initialReality: room.initialReality,
      status: room.status,
      playerCount: connectedCount,
      maxPlayers: room.maxPlayers,
    };
  }

  private toRoomState(room: InternalRoom): LanRoomState {
    const players: LanPlayerSummary[] = Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      vehicleId: p.vehicleId,
      vehicleName: p.vehicleName,
      isHost: p.id === room.hostId,
      ready: p.ready,
      connected: p.connected,
      gridSlot: p.gridSlot,
      finished: p.finished,
      finishTimeMs: p.finishTimeMs,
      bestLapMs: p.bestLapMs,
    }));
    players.sort((a, b) => a.gridSlot - b.gridSlot);

    return {
      ...this.toSummary(room),
      players,
      realityState: room.realityState,
      countdownEndsAt: room.countdownEndsAt,
      raceStartedAt: room.raceStartedAt,
    };
  }

  private sendJson(ws: WebSocket | null, payload: unknown): void {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private broadcastRoom(room: InternalRoom, payload: unknown): void {
    const text = JSON.stringify(payload);
    for (const p of room.players.values()) {
      if (p.socket && p.socket.readyState === WebSocket.OPEN) {
        p.socket.send(text);
      }
    }
  }

  private reassignGridSlots(room: InternalRoom): void {
    let slot = 0;
    for (const p of room.players.values()) {
      p.gridSlot = slot++;
    }
  }

  private migrateHostIfNeeded(room: InternalRoom): void {
    const host = room.players.get(room.hostId);
    if (host && host.connected) return;
    for (const p of room.players.values()) {
      if (p.connected) {
        room.hostId = p.id;
        return;
      }
    }
  }

  private handleConnection(ws: WebSocket): void {
    let boundRoomCode: string | null = null;
    let boundPlayerId: string | null = null;

    ws.on('message', (raw) => {
      try {
        const text = raw.toString('utf8');
        if (text.length > MAX_PAYLOAD_BYTES) return;
        const msg = JSON.parse(text) as Record<string, unknown>;
        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'ping') {
          this.sendJson(ws, { type: 'pong', t: Date.now() });
          return;
        }

        // CREATE ROOM
        if (type === 'create_room') {
          if (this.rooms.size >= MAX_ROOMS) {
            this.sendJson(ws, { type: 'error', message: 'Límite máximo de salas LAN alcanzado.' });
            return;
          }
          let code = generateRoomCode();
          while (this.rooms.has(code)) code = generateRoomCode();

          const playerId = crypto.randomUUID();
          const reconnectToken = crypto.randomBytes(20).toString('hex');
          const playerName = safeText(msg.playerName, 'PILOTO-1', 20);
          const vehicleId = safeText(msg.vehicleId, 'valkyrie-ix', 48);
          const vehicleName = safeText(msg.vehicleName, 'VALKYRIE-IX', 32);

          const room: InternalRoom = {
            code,
            name: safeText(msg.roomName, `SALA ${code}`, 28),
            hostId: playerId,
            trackId: safeText(msg.trackId, 'nexus-sector-01', 40),
            laps: Math.max(1, Math.min(10, Math.round(safeFinite(msg.laps, 3, 10)))),
            botCount: Math.max(0, Math.min(4, Math.round(safeFinite(msg.botCount, 2, 4)))),
            difficulty: safeDifficulty(msg.difficulty),
            initialReality: safeReality(msg.initialReality),
            realityState: safeReality(msg.initialReality),
            status: 'lobby',
            countdownEndsAt: null,
            raceStartedAt: null,
            maxPlayers: 6,
            players: new Map(),
            createdAt: Date.now(),
            countdownTimer: null,
          };

          const hostPlayer: InternalPlayer = {
            id: playerId,
            name: playerName,
            vehicleId,
            vehicleName,
            isHost: true,
            ready: true,
            connected: true,
            gridSlot: 0,
            finished: false,
            finishTimeMs: null,
            bestLapMs: null,
            reconnectToken,
            socket: ws,
            disconnectedAt: null,
            latestState: null,
            lastStateSentAt: 0,
          };

          room.players.set(playerId, hostPlayer);
          this.rooms.set(code, room);
          boundRoomCode = code;
          boundPlayerId = playerId;

          this.sendJson(ws, {
            type: 'welcome',
            playerId,
            reconnectToken,
            room: this.toRoomState(room),
          });
          return;
        }

        // JOIN ROOM
        if (type === 'join_room') {
          const code = safeText(msg.roomCode, '', 8).toUpperCase();
          const room = this.rooms.get(code);
          if (!room) {
            this.sendJson(ws, { type: 'error', message: `No se encontró la sala "${code}".` });
            return;
          }
          if (room.players.size >= room.maxPlayers) {
            this.sendJson(ws, { type: 'error', message: 'La sala está llena.' });
            return;
          }
          if (room.status === 'racing' || room.status === 'countdown') {
            this.sendJson(ws, { type: 'error', message: 'La carrera ya comenzó en esta sala.' });
            return;
          }

          const playerId = crypto.randomUUID();
          const reconnectToken = crypto.randomBytes(20).toString('hex');
          const player: InternalPlayer = {
            id: playerId,
            name: safeText(msg.playerName, `PILOTO-${room.players.size + 1}`, 20),
            vehicleId: safeText(msg.vehicleId, 'valkyrie-ix', 48),
            vehicleName: safeText(msg.vehicleName, 'VALKYRIE-IX', 32),
            isHost: false,
            ready: false,
            connected: true,
            gridSlot: room.players.size,
            finished: false,
            finishTimeMs: null,
            bestLapMs: null,
            reconnectToken,
            socket: ws,
            disconnectedAt: null,
            latestState: null,
            lastStateSentAt: 0,
          };

          room.players.set(playerId, player);
          this.reassignGridSlots(room);
          boundRoomCode = code;
          boundPlayerId = playerId;

          const state = this.toRoomState(room);
          this.sendJson(ws, {
            type: 'welcome',
            playerId,
            reconnectToken,
            room: state,
          });
          this.broadcastRoom(room, { type: 'room_update', room: state });
          return;
        }

        // RECONNECT WITH TOKEN
        if (type === 'reconnect') {
          const code = safeText(msg.roomCode, '', 8).toUpperCase();
          const pid = typeof msg.playerId === 'string' ? msg.playerId : '';
          const token = typeof msg.reconnectToken === 'string' ? msg.reconnectToken : '';
          const room = this.rooms.get(code);
          const player = room?.players.get(pid);
          if (!room || !player || !safeTokenEqual(player.reconnectToken, token)) {
            this.sendJson(ws, { type: 'error', message: 'La sesión expiró y no se pudo reconectar.' });
            return;
          }
          player.socket = ws;
          player.connected = true;
          player.disconnectedAt = null;
          boundRoomCode = code;
          boundPlayerId = pid;

          const state = this.toRoomState(room);
          this.sendJson(ws, {
            type: 'welcome',
            playerId: pid,
            reconnectToken: player.reconnectToken,
            room: state,
          });
          this.broadcastRoom(room, { type: 'player_reconnected', playerId: pid });
          this.broadcastRoom(room, { type: 'room_update', room: state });
          return;
        }

        // Room-bound commands
        if (!boundRoomCode || !boundPlayerId) return;
        const room = this.rooms.get(boundRoomCode);
        const player = room?.players.get(boundPlayerId);
        if (!room || !player) return;

        if (type === 'leave_room') {
          this.removePlayer(room, boundPlayerId, 'left');
          boundRoomCode = null;
          boundPlayerId = null;
          return;
        }

        if (type === 'set_ready') {
          player.ready = Boolean(msg.ready);
          this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
          return;
        }

        if (type === 'set_vehicle') {
          player.vehicleId = safeText(msg.vehicleId, player.vehicleId, 48);
          player.vehicleName = safeText(msg.vehicleName, player.vehicleName, 32);
          this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
          return;
        }

        if (type === 'update_room_config' && room.hostId === boundPlayerId && room.status === 'lobby') {
          if (typeof msg.trackId === 'string') room.trackId = safeText(msg.trackId, room.trackId, 40);
          if (msg.laps !== undefined) room.laps = Math.max(1, Math.min(10, Math.round(safeFinite(msg.laps, room.laps, 10))));
          if (msg.botCount !== undefined) room.botCount = Math.max(0, Math.min(4, Math.round(safeFinite(msg.botCount, room.botCount, 4))));
          if (msg.difficulty !== undefined) room.difficulty = safeDifficulty(msg.difficulty);
          if (msg.initialReality !== undefined) {
            room.initialReality = safeReality(msg.initialReality);
            room.realityState = room.initialReality;
          }
          this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
          return;
        }

        if (type === 'start_race' && room.hostId === boundPlayerId && (room.status === 'lobby' || room.status === 'finished')) {
          if (room.countdownTimer) clearTimeout(room.countdownTimer);
          room.status = 'countdown';
          room.realityState = room.initialReality;
          room.countdownEndsAt = Date.now() + 3200;
          room.raceStartedAt = null;
          let slot = 0;
          for (const p of room.players.values()) {
            p.gridSlot = slot++;
            p.finished = false;
            p.finishTimeMs = null;
            p.bestLapMs = null;
            p.latestState = null;
          }

          this.broadcastRoom(room, {
            type: 'race_countdown',
            room: this.toRoomState(room),
            countdownMs: 3200,
          });

          room.countdownTimer = setTimeout(() => {
            room.countdownTimer = null;
            if (!this.rooms.has(room.code)) return;
            room.status = 'racing';
            room.raceStartedAt = Date.now();
            this.broadcastRoom(room, { type: 'race_start', room: this.toRoomState(room) });
          }, 3200);
          return;
        }

        if (type === 'return_to_lobby' && room.hostId === boundPlayerId) {
          if (room.countdownTimer) {
            clearTimeout(room.countdownTimer);
            room.countdownTimer = null;
          }
          room.status = 'lobby';
          room.countdownEndsAt = null;
          room.raceStartedAt = null;
          for (const p of room.players.values()) {
            p.finished = false;
            p.finishTimeMs = null;
            p.latestState = null;
            p.ready = p.id === room.hostId;
          }
          this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
          return;
        }

        if (type === 'toggle_reality') {
          const next: RealityState =
            msg.realityState === 'CORRUPT' || msg.realityState === 'STABLE'
              ? msg.realityState
              : room.realityState === 'STABLE'
                ? 'CORRUPT'
                : 'STABLE';
          room.realityState = next;
          this.broadcastRoom(room, {
            type: 'reality_changed',
            realityState: next,
            byPlayerId: boundPlayerId,
          });
          return;
        }

        if (type === 'player_state') {
          const now = Date.now();
          if (now - player.lastStateSentAt < 25) return; // Cap inbound rate ~40 Hz
          player.lastStateSentAt = now;

          const snap: LanVehicleNetSnapshot = {
            playerId: boundPlayerId,
            x: safeFinite(msg.x, 0, 5000),
            y: safeFinite(msg.y, 0, 500),
            z: safeFinite(msg.z, 0, 5000),
            heading: safeFinite(msg.heading, 0, 100),
            speedKmh: Math.max(0, Math.min(600, Math.round(safeFinite(msg.speedKmh, 0, 600)))),
            steerAngle: Math.max(-1.5, Math.min(1.5, safeFinite(msg.steerAngle, 0, 1.5))),
            lap: Math.max(1, Math.min(99, Math.round(safeFinite(msg.lap, 1, 99)))),
            checkpoint: Math.max(0, Math.min(50, Math.round(safeFinite(msg.checkpoint, 0, 50)))),
            trackProgress: Math.max(0, Math.min(1, safeFinite(msg.trackProgress, 0, 1))),
            totalProgress: safeFinite(msg.totalProgress, 0, 200),
            finished: Boolean(msg.finished),
            finishTimeMs: msg.finishTimeMs !== null && msg.finishTimeMs !== undefined ? Math.max(0, safeFinite(msg.finishTimeMs, 0, 86400000)) : null,
            bestLapMs: msg.bestLapMs !== null && msg.bestLapMs !== undefined ? Math.max(0, safeFinite(msg.bestLapMs, 0, 86400000)) : null,
            glitchIntensity: Math.max(0, Math.min(1, safeFinite(msg.glitchIntensity, 0, 1))),
            t: now,
          };

          player.latestState = snap;
          if (snap.finished && !player.finished) {
            player.finished = true;
            player.finishTimeMs = snap.finishTimeMs ?? (room.raceStartedAt ? now - room.raceStartedAt : 0);
            player.bestLapMs = snap.bestLapMs;
            this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });

            // Check if all connected players finished
            const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);
            if (connectedPlayers.length > 0 && connectedPlayers.every((p) => p.finished)) {
              room.status = 'finished';
              this.broadcastRoom(room, { type: 'race_finished', room: this.toRoomState(room) });
            }
          }
        }
      } catch {
        // Ignore malformed JSON frames safely
      }
    });

    ws.on('close', () => {
      if (!boundRoomCode || !boundPlayerId) return;
      const room = this.rooms.get(boundRoomCode);
      const player = room?.players.get(boundPlayerId);
      if (!room || !player || player.socket !== ws) return;

      player.socket = null;
      player.connected = false;
      player.disconnectedAt = Date.now();
      this.migrateHostIfNeeded(room);
      this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
    });
  }

  private removePlayer(room: InternalRoom, playerId: string, reason: string): void {
    const player = room.players.get(playerId);
    if (!player) return;
    room.players.delete(playerId);
    this.broadcastRoom(room, { type: 'player_left', playerId, reason });

    if (room.players.size === 0) {
      if (room.countdownTimer) clearTimeout(room.countdownTimer);
      this.rooms.delete(room.code);
      return;
    }

    this.migrateHostIfNeeded(room);
    this.reassignGridSlots(room);
    this.broadcastRoom(room, { type: 'room_update', room: this.toRoomState(room) });
  }

  private broadcastDeltas(): void {
    const now = Date.now();
    for (const room of this.rooms.values()) {
      if (room.status !== 'racing' && room.status !== 'countdown' && room.status !== 'finished') {
        continue;
      }
      const states: LanVehicleNetSnapshot[] = [];
      for (const p of room.players.values()) {
        if (p.latestState) {
          states.push(p.latestState);
        }
      }
      if (states.length === 0) continue;
      this.broadcastRoom(room, {
        type: 'state_batch',
        states,
        realityState: room.realityState,
        t: now,
      });
    }
  }

  private sweepDisconnected(): void {
    const now = Date.now();
    for (const room of Array.from(this.rooms.values())) {
      for (const p of Array.from(room.players.values())) {
        if (!p.connected && p.disconnectedAt !== null && now - p.disconnectedAt > RECONNECT_GRACE_MS) {
          this.removePlayer(room, p.id, 'timeout');
        }
      }
      if (this.rooms.has(room.code) && room.players.size === 0 && now - room.createdAt > ROOM_TTL_EMPTY_MS) {
        if (room.countdownTimer) clearTimeout(room.countdownTimer);
        this.rooms.delete(room.code);
      }
    }
  }

  public dispose(): void {
    clearInterval(this.broadcastTimer);
    clearInterval(this.sweepTimer);
    for (const room of this.rooms.values()) {
      if (room.countdownTimer) clearTimeout(room.countdownTimer);
      for (const p of room.players.values()) {
        p.socket?.close(1001, 'Server shutting down');
      }
    }
    this.rooms.clear();
    this.wss.close();
  }
}
