import {
  LanInfoResponse,
  LanRoomState,
  LanRoomSummary,
  LanServerMessage,
  LanVehicleNetSnapshot,
} from '../types/multiplayer';
import { BotDifficulty, RealityState } from '../types/game';

export interface LanClientCallbacks {
  onRoomChange?: (room: LanRoomState | null, playerId: string | null) => void;
  onRaceCountdown?: (room: LanRoomState, countdownMs: number) => void;
  onRaceStart?: (room: LanRoomState) => void;
  onRaceFinished?: (room: LanRoomState) => void;
  onRealityChanged?: (state: RealityState, byPlayerId: string) => void;
  onError?: (message: string) => void;
  onConnectionChange?: (connected: boolean) => void;
}

/**
 * Browser WebSocket client for NEXUS LAN Multiplayer (/ws/multiplayer).
 * Supports room creation/listing/joining, reconnect tokens, 20 Hz throttled local state sync,
 * remote state snapshots map, and synchronized reality/corruption-glitch events.
 */
function normalizeServerBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^wss?:\/\//i.test(trimmed)) return trimmed.replace(/^ws/i, 'http');
  return `http://${trimmed}`;
}

function buildWsUrlFromBase(baseHttpUrl: string): string {
  if (!baseHttpUrl) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws/multiplayer`;
  }
  const url = new URL(baseHttpUrl);
  const wsProto = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${wsProto}//${url.host}/ws/multiplayer`;
}

export class LanMultiplayerClient {
  private ws: WebSocket | null = null;
  private reconnectToken: string | null = null;
  private reconnectTimer: number | null = null;
  private lastSendAt = 0;
  private manualDisconnect = false;
  private serverBaseUrl = '';

  public playerId: string | null = null;
  public room: LanRoomState | null = null;
  public connected = false;
  public readonly remoteStates = new Map<string, LanVehicleNetSnapshot>();

  private readonly callbacks: LanClientCallbacks;

  constructor(callbacks: LanClientCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public getServerBaseUrl(): string {
    return this.serverBaseUrl;
  }

  public setServerBaseUrl(rawUrl: string): void {
    this.serverBaseUrl = normalizeServerBaseUrl(rawUrl);
  }

  public async fetchLanInfo(overrideHostUrl?: string): Promise<LanInfoResponse> {
    const base = overrideHostUrl !== undefined ? normalizeServerBaseUrl(overrideHostUrl) : this.serverBaseUrl;
    const res = await fetch(`${base}/api/multiplayer/lan-info`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as LanInfoResponse;
  }

  public async fetchRooms(overrideHostUrl?: string): Promise<LanRoomSummary[]> {
    const base = overrideHostUrl !== undefined ? normalizeServerBaseUrl(overrideHostUrl) : this.serverBaseUrl;
    const res = await fetch(`${base}/api/multiplayer/rooms`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { rooms: LanRoomSummary[] };
    return data.rooms ?? [];
  }

  private ensureSocket(overrideHostUrl?: string): Promise<WebSocket> {
    if (overrideHostUrl !== undefined) {
      const normalized = normalizeServerBaseUrl(overrideHostUrl);
      if (normalized !== this.serverBaseUrl && this.ws) {
        this.ws.close();
        this.ws = null;
      }
      this.serverBaseUrl = normalized;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve(this.ws);
    }
    this.manualDisconnect = false;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(buildWsUrlFromBase(this.serverBaseUrl));
      this.ws = ws;

      const onOpen = () => {
        ws.removeEventListener('error', onErr);
        this.connected = true;
        this.callbacks.onConnectionChange?.(true);
        resolve(ws);
      };
      const onErr = () => {
        ws.removeEventListener('open', onOpen);
        reject(new Error('No se pudo conectar al servidor WebSocket LAN.'));
      };

      ws.addEventListener('open', onOpen, { once: true });
      ws.addEventListener('error', onErr, { once: true });

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as LanServerMessage;
          this.handleMessage(msg);
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
        this.connected = false;
        this.callbacks.onConnectionChange?.(false);

        // Attempt token reconnect during active room if not intentionally left
        if (!this.manualDisconnect && this.room && this.playerId && this.reconnectToken) {
          if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
          const roomCode = this.room.code;
          const playerId = this.playerId;
          const token = this.reconnectToken;
          this.reconnectTimer = window.setTimeout(() => {
            this.reconnectTimer = null;
            this.ensureSocket()
              .then((nextWs) => {
                nextWs.send(
                  JSON.stringify({
                    type: 'reconnect',
                    roomCode,
                    playerId,
                    reconnectToken: token,
                  })
                );
              })
              .catch(() => {});
          }, 1200);
        }
      };
    });
  }

  private handleMessage(msg: LanServerMessage): void {
    switch (msg.type) {
      case 'welcome':
        this.playerId = msg.playerId;
        this.reconnectToken = msg.reconnectToken;
        this.room = msg.room;
        this.callbacks.onRoomChange?.(this.room, this.playerId);
        this.callbacks.onRealityChanged?.(msg.room.realityState, 'server');
        break;
      case 'room_update':
        this.room = msg.room;
        this.callbacks.onRoomChange?.(this.room, this.playerId);
        break;
      case 'race_countdown':
        this.room = msg.room;
        this.remoteStates.clear();
        this.callbacks.onRoomChange?.(this.room, this.playerId);
        this.callbacks.onRaceCountdown?.(msg.room, msg.countdownMs);
        break;
      case 'race_start':
        this.room = msg.room;
        this.callbacks.onRoomChange?.(this.room, this.playerId);
        this.callbacks.onRaceStart?.(msg.room);
        break;
      case 'race_finished':
        this.room = msg.room;
        this.callbacks.onRoomChange?.(this.room, this.playerId);
        this.callbacks.onRaceFinished?.(msg.room);
        break;
      case 'state_batch':
        for (const s of msg.states) {
          if (s.playerId !== this.playerId) {
            this.remoteStates.set(s.playerId, s);
          }
        }
        break;
      case 'reality_changed':
        if (this.room) {
          this.room = { ...this.room, realityState: msg.realityState };
        }
        this.callbacks.onRealityChanged?.(msg.realityState, msg.byPlayerId);
        break;
      case 'player_left':
        this.remoteStates.delete(msg.playerId);
        break;
      case 'error':
        this.callbacks.onError?.(msg.message);
        break;
      default:
        break;
    }
  }

  public async createRoom(params: {
    roomName: string;
    playerName: string;
    vehicleId: string;
    vehicleName: string;
    trackId: string;
    laps: number;
    botCount: number;
    difficulty: BotDifficulty;
    initialReality: RealityState;
    serverHostUrl?: string;
  }): Promise<void> {
    const { serverHostUrl, ...payload } = params;
    const ws = await this.ensureSocket(serverHostUrl);
    ws.send(JSON.stringify({ type: 'create_room', ...payload }));
  }

  public async joinRoom(params: {
    roomCode: string;
    playerName: string;
    vehicleId: string;
    vehicleName: string;
    serverHostUrl?: string;
  }): Promise<void> {
    const { serverHostUrl, ...payload } = params;
    const ws = await this.ensureSocket(serverHostUrl);
    ws.send(JSON.stringify({ type: 'join_room', ...payload }));
  }

  public leaveRoom(): void {
    this.manualDisconnect = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'leave_room' }));
      this.ws.close();
    }
    this.ws = null;
    this.room = null;
    this.playerId = null;
    this.reconnectToken = null;
    this.remoteStates.clear();
    this.connected = false;
    this.callbacks.onRoomChange?.(null, null);
    this.callbacks.onConnectionChange?.(false);
  }

  public setReady(ready: boolean): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'set_ready', ready }));
    }
  }

  public setVehicle(vehicleId: string, vehicleName: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'set_vehicle', vehicleId, vehicleName }));
    }
  }

  public updateRoomConfig(partial: {
    trackId?: string;
    laps?: number;
    botCount?: number;
    difficulty?: BotDifficulty;
    initialReality?: RealityState;
  }): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'update_room_config', ...partial }));
    }
  }

  public startRace(): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'start_race' }));
    }
  }

  public returnToLobby(): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'return_to_lobby' }));
    }
  }

  public broadcastReality(realityState: RealityState): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'toggle_reality', realityState }));
    }
  }

  public sendLocalState(snap: Omit<LanVehicleNetSnapshot, 'playerId' | 't'>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.room) return;
    const now = performance.now();
    // Throttle to ~20 Hz to keep LAN Wi-Fi silky smooth
    if (!snap.finished && now - this.lastSendAt < 50) return;
    this.lastSendAt = now;
    this.ws.send(JSON.stringify({ type: 'player_state', ...snap }));
  }

  public dispose(): void {
    this.leaveRoom();
  }
}
