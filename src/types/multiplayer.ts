import { BotDifficulty, RealityState } from './game';

export type LanRoomStatus = 'lobby' | 'countdown' | 'racing' | 'finished';

export interface LanPlayerSummary {
  id: string;
  name: string;
  vehicleId: string;
  vehicleName: string;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  gridSlot: number;
  finished: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
}

export interface LanRoomSummary {
  code: string;
  name: string;
  hostName: string;
  trackId: string;
  laps: number;
  botCount: number;
  difficulty: BotDifficulty;
  initialReality: RealityState;
  status: LanRoomStatus;
  playerCount: number;
  maxPlayers: number;
}

export interface LanRoomState extends LanRoomSummary {
  players: LanPlayerSummary[];
  realityState: RealityState;
  countdownEndsAt: number | null;
  raceStartedAt: number | null;
}

export interface LanVehicleNetSnapshot {
  playerId: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  speedKmh: number;
  steerAngle: number;
  lap: number;
  checkpoint: number;
  trackProgress: number;
  totalProgress: number;
  finished: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
  glitchIntensity: number; // synchronized corruption burst [0..1]
  t: number;
}

export interface LanInfoResponse {
  lanIp: string | null;
  port: number;
  lanUrl: string | null;
  wsPath: string;
  firewallNote: string;
}

export type LanServerMessage =
  | {
      type: 'welcome';
      playerId: string;
      reconnectToken: string;
      room: LanRoomState;
    }
  | { type: 'room_update'; room: LanRoomState }
  | { type: 'race_countdown'; room: LanRoomState; countdownMs: number }
  | { type: 'race_start'; room: LanRoomState }
  | { type: 'state_batch'; states: LanVehicleNetSnapshot[]; realityState: RealityState; t: number }
  | { type: 'reality_changed'; realityState: RealityState; byPlayerId: string }
  | { type: 'player_left'; playerId: string; reason: string }
  | { type: 'player_reconnected'; playerId: string }
  | { type: 'race_finished'; room: LanRoomState }
  | { type: 'error'; message: string };
