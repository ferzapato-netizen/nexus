export type RealityState = 'STABLE' | 'CORRUPT';

export type CameraMode = 'chase' | 'hood' | 'orbit';

export type ShowcaseCameraAngle =
  | 'orbit'
  | 'front_3_4'
  | 'rear_3_4'
  | 'low_side'
  | 'asphalt_vista';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type WebGLContextState = 'ready' | 'lost' | 'restoring' | 'failed';

export interface WebGLContextStatus {
  state: WebGLContextState;
  lossCount: number;
  reason?: string;
}

export type GamePhase =
  | 'menu'
  | 'prep'
  | 'countdown'
  | 'racing'
  | 'paused'
  | 'finished'
  | 'results';

export type GameModeId = 'practice' | 'race';

export type BotDifficulty = 'easy' | 'normal' | 'hard';

export type ParticipantKind = 'human' | 'bot' | 'remote';

export type AudioSceneState =
  | 'menu'
  | 'prep'
  | 'countdown'
  | 'race'
  | 'paused'
  | 'victory'
  | 'defeat';

export interface RaceConfig {
  mode: GameModeId;
  trackId: string;
  vehicleId: string;
  laps: number;
  botCount: number;
  difficulty: BotDifficulty;
  playerGridOrder: 'back' | 'middle' | 'front';
  initialReality: RealityState;
  graphicsQuality: GraphicsQuality;
}

export interface VehiclePhysicsConfig {
  maxSpeed: number; // m/s
  reverseSpeed: number; // m/s
  acceleration: number; // m/s^2
  braking: number; // m/s^2
  drag: number;
  steeringSpeed: number; // rad/s max angular velocity factor
  maxSteerAngle: number; // visual wheel steer angle (rad)
  grip: number; // normal lateral grip
  driftGrip: number; // lateral grip while drifting
  mass: number;
  wheelRadius: number;
  wheelBase: number;
  trackWidth: number;
  suspensionTravel: number;
}

export interface VehicleVisualConfig {
  archetype: 'valkyrie' | 'spectre';
  bodyColor: number;
  secondaryColor: number;
  trimColor: number;
  accentEmissive: number;
  rimAccentEmissive: number;
  tailEmissive: number;
  headlightColor: number;
  glassTint: number;
}

export interface VehicleAudioConfig {
  baseFrequency: number;
  harmonicRatio: number;
  filterMaxHz: number;
}

export interface VehicleSpec {
  id: string;
  name: string;
  codename: string;
  manufacturer: string;
  description: string;
  modelSource: 'procedural' | 'glb';
  glbUrl?: string;
  physics: VehiclePhysicsConfig;
  visuals: VehicleVisualConfig;
  audio: VehicleAudioConfig;
}

export interface TrackDefinition {
  id: string;
  name: string;
  sectorCode: string;
  description: string;
  difficultyLabel: string;
  roadWidth: number;
  totalLaps: number;
  checkpointCount: number;
  controlPoints: Array<[number, number, number]>;
  tunnelIntervals: Array<[number, number]>; // normalized t [0..1]
  cathedralIntervals: Array<[number, number]>; // normalized t [0..1]
}

export interface ParticipantSnapshot {
  id: string;
  name: string;
  kind: ParticipantKind;
  vehicleId: string;
  vehicleName: string;
  gridSlot: number;
  position: number; // 1..N
  lap: number;
  checkpoint: number;
  trackProgress: number; // 0..1 within lap
  totalProgress: number; // monotonic race progress
  finished: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
  lastLapMs: number | null;
  normX: number; // 0..1 for minimap
  normZ: number; // 0..1 for minimap
}

export interface RaceResultsSummary {
  outcome: 'victory' | 'defeat' | 'practice_complete' | 'abandoned';
  mode: GameModeId;
  trackName: string;
  vehicleName: string;
  finalRank: number;
  totalParticipants: number;
  totalTimeMs: number;
  bestLapMs: number | null;
  completedLaps: number;
  totalLaps: number;
  standings: ParticipantSnapshot[];
}

export interface MinimapPoint {
  x: number; // 0..1 normalized
  z: number; // 0..1 normalized
}

export interface RenderDiagnosticsSnapshot {
  fpsCurrent: number;
  fpsAverage: number;
  frameTimeMs: number;
  renderTimeMs: number;
  drawCalls: number;
  triangles: number;
  geometriesMemory: number;
  texturesMemory: number;
  jsHeapMb: number | null;
  effectiveDpr: number;
  quality: GraphicsQuality;
  shadowMapSize: number;
  bloomActive: boolean;
  gtaoActive: boolean;
  cinematicActive: boolean;
  normalMappedMaterials: number;
  gpuRenderer: string;
  showcaseAngle: ShowcaseCameraAngle;
  contextState: WebGLContextState;
  contextLossCount: number;
  bloomScale: number;
  aoScale: number;
  estimatedPostVramMb: number;
  postFallbackActive: boolean;
}

export interface TelemetrySnapshot {
  phase: GamePhase;
  mode: GameModeId;
  trackId: string;
  trackName: string;
  vehicleId: string;
  vehicleName: string;
  countdownValue: number; // 3, 2, 1, 0 (GO)
  speedKmh: number;
  speedNormalized: number;
  rpmNormalized: number;
  gear: number;
  isDrifting: boolean;
  driftIntensity: number;
  throttle: number;
  brake: number;
  steer: number;
  lap: number;
  totalLaps: number;
  checkpoint: number;
  totalCheckpoints: number;
  trackProgress: number; // 0..1
  lapTimeMs: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  totalTimeMs: number;
  playerRank: number;
  totalParticipants: number;
  standings: ParticipantSnapshot[];
  minimapPath: MinimapPoint[];
  realityState: RealityState;
  realityBlend: number; // 0 = stable, 1 = corrupt
  cameraMode: CameraMode;
  audioEnabled: boolean;
  musicIntensityLabel: string;
  wrongWay: boolean;
  paused: boolean;
  activeModality: 'keyboard' | 'xbox' | 'mobile-motion' | 'mobile-touch';
  gamepadConnected: boolean;
  mobilePaired: boolean;
  graphicsQuality: GraphicsQuality;
  diagnostics: RenderDiagnosticsSnapshot;
  results: RaceResultsSummary | null;
  splitScreen: boolean;
  lanRoomCode: string | null;
  player1InputLabel?: string;
  player1Finished?: boolean;
  player2?: {
    vehicleName: string;
    speedKmh: number;
    gear: number;
    lap: number;
    checkpoint: number;
    trackProgress: number;
    rank: number;
    isDrifting: boolean;
    wrongWay: boolean;
    finished: boolean;
    finishTimeMs: number | null;
    bestLapMs: number | null;
    inputLabel: string;
  };
}

export interface ControlInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
}
