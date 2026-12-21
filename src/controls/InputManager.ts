import {
  ControlModality,
  InputActionEvents,
  MobilePairingInfo,
  SplitPlayerInputSource,
  SplitScreenControlConfig,
  UnifiedVehicleInput,
} from '../types/controls';
import { KeyboardController } from './KeyboardController';
import { GamepadController } from './GamepadController';

const SPLIT_CTRL_STORAGE_KEY = 'nexus_split_controls_v1';

const SPLIT_SOURCE_OPTIONS: SplitPlayerInputSource[] = [
  'kb-wasd',
  'kb-arrows',
  'gamepad-0',
  'gamepad-1',
  'mobile',
];

export function formatSplitInputLabel(source: SplitPlayerInputSource): string {
  switch (source) {
    case 'kb-wasd':
      return 'Teclado WASD';
    case 'kb-arrows':
      return 'Teclado Flechas';
    case 'gamepad-0':
      return 'Mando 1';
    case 'gamepad-1':
      return 'Mando 2';
    case 'mobile':
      return 'Teléfono QR';
  }
}

const EMPTY_VEHICLE_INPUT: UnifiedVehicleInput = {
  throttle: 0,
  brake: 0,
  steer: 0,
  drift: false,
  handbrake: false,
};

const EMPTY_ACTIONS: InputActionEvents = {
  pause: false,
  camera: false,
  reality: false,
  reset: false,
};

/**
 * Centralized Multi-Control InputManager.
 * Strictly isolates the active modality (Keyboard, Xbox, Mobile Motion, Mobile Touch)
 * so connected devices never bleed or interfere with each other, while providing
 * a continuous frame-loop interface independent of React rendering.
 */
export class InputManager {
  public readonly keyboard: KeyboardController;
  public readonly gamepad: GamepadController;

  private activeModality: ControlModality = 'keyboard';
  private latestInput: UnifiedVehicleInput = { ...EMPTY_VEHICLE_INPUT };
  private mobileInput: UnifiedVehicleInput = { ...EMPTY_VEHICLE_INPUT };
  private mobileActions: InputActionEvents = { ...EMPTY_ACTIONS };

  private hostWs: WebSocket | null = null;
  private hostSecret: string | null = null;
  private pairingInfo: MobilePairingInfo = {
    status: 'idle',
    sessionId: null,
    connectUrl: null,
    lanUrl: null,
    qrDataUrl: null,
    expiresAt: null,
    deviceLabel: null,
    mobileSubMode: 'motion',
    errorMessage: null,
  };

  private pairingListeners = new Set<(info: MobilePairingInfo) => void>();
  private modalityListeners = new Set<(modality: ControlModality) => void>();
  private splitConfig: SplitScreenControlConfig;

  constructor() {
    this.keyboard = new KeyboardController();
    this.gamepad = new GamepadController();
    this.splitConfig = this.loadSplitConfig();
  }

  private loadSplitConfig(): SplitScreenControlConfig {
    const fallback: SplitScreenControlConfig = {
      p1Source: 'kb-wasd',
      p2Source: 'kb-arrows',
    };
    try {
      const raw = localStorage.getItem(SPLIT_CTRL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SplitScreenControlConfig>;
        const p1 = SPLIT_SOURCE_OPTIONS.includes(parsed.p1Source as SplitPlayerInputSource)
          ? (parsed.p1Source as SplitPlayerInputSource)
          : fallback.p1Source;
        const p2 = SPLIT_SOURCE_OPTIONS.includes(parsed.p2Source as SplitPlayerInputSource)
          ? (parsed.p2Source as SplitPlayerInputSource)
          : fallback.p2Source;
        if (p1 !== p2) return { p1Source: p1, p2Source: p2 };
      }
    } catch {
      // Ignore storage errors
    }
    return fallback;
  }

  private saveSplitConfig(): void {
    try {
      localStorage.setItem(SPLIT_CTRL_STORAGE_KEY, JSON.stringify(this.splitConfig));
    } catch {
      // Ignore storage errors
    }
  }

  public getSplitControlConfig(): SplitScreenControlConfig {
    return { ...this.splitConfig };
  }

  public setSplitControlSource(player: 'p1' | 'p2', nextSource: SplitPlayerInputSource): SplitScreenControlConfig {
    const other: 'p1' | 'p2' = player === 'p1' ? 'p2' : 'p1';
    const currentOther = player === 'p1' ? this.splitConfig.p2Source : this.splitConfig.p1Source;
    const prevSelf = player === 'p1' ? this.splitConfig.p1Source : this.splitConfig.p2Source;

    // Anti-collision guard: swap cleanly if user picks the source already assigned to the other player
    const updated: SplitScreenControlConfig =
      player === 'p1'
        ? { p1Source: nextSource, p2Source: nextSource === currentOther ? prevSelf : currentOther }
        : { p1Source: nextSource === currentOther ? prevSelf : currentOther, p2Source: nextSource };
    if (updated.p1Source === updated.p2Source) {
      const fallback = SPLIT_SOURCE_OPTIONS.find((s) => s !== nextSource) ?? 'kb-arrows';
      updated[other === 'p1' ? 'p1Source' : 'p2Source'] = fallback;
    }
    this.splitConfig = updated;
    this.saveSplitConfig();
    return this.getSplitControlConfig();
  }

  public getActiveModality(): ControlModality {
    return this.activeModality;
  }

  public setActiveModality(modality: ControlModality): void {
    if (this.activeModality === modality) return;
    this.activeModality = modality;
    this.keyboard.clearState();
    this.latestInput = { ...EMPTY_VEHICLE_INPUT };

    // If switching between motion and touch while phone is paired, notify mobile client
    if (
      (modality === 'mobile-motion' || modality === 'mobile-touch') &&
      this.hostWs?.readyState === WebSocket.OPEN
    ) {
      const subMode = modality === 'mobile-motion' ? 'motion' : 'touch';
      this.pairingInfo = { ...this.pairingInfo, mobileSubMode: subMode };
      this.hostWs.send(JSON.stringify({ type: 'host_set_mode', mode: subMode }));
      this.emitPairingInfo();
    }

    this.modalityListeners.forEach((fn) => fn(modality));
  }

  public onModalityChange(listener: (modality: ControlModality) => void): () => void {
    this.modalityListeners.add(listener);
    listener(this.activeModality);
    return () => this.modalityListeners.delete(listener);
  }

  public onPairingChange(listener: (info: MobilePairingInfo) => void): () => void {
    this.pairingListeners.add(listener);
    listener(this.getPairingInfo());
    return () => this.pairingListeners.delete(listener);
  }

  public getPairingInfo(): MobilePairingInfo {
    return { ...this.pairingInfo };
  }

  public setPreventGameKeys(enabled: boolean): void {
    this.keyboard.setPreventGameKeys(enabled);
  }

  /**
   * Starts a local QR pairing session via the Express + ws backend.
   */
  public async startMobilePairing(): Promise<MobilePairingInfo> {
    this.closeMobileSession(false);
    this.pairingInfo = {
      ...this.pairingInfo,
      status: 'waiting',
      errorMessage: null,
      deviceLabel: null,
    };
    this.emitPairingInfo();

    try {
      const res = await fetch('/api/controller/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        sessionId: string;
        hostSecret: string;
        connectUrl: string;
        lanUrl: string | null;
        qrDataUrl: string;
        expiresAt: number;
      };

      this.hostSecret = data.hostSecret;
      this.pairingInfo = {
        status: 'waiting',
        sessionId: data.sessionId,
        connectUrl: data.connectUrl,
        lanUrl: data.lanUrl,
        qrDataUrl: data.qrDataUrl,
        expiresAt: data.expiresAt,
        deviceLabel: null,
        mobileSubMode: this.activeModality === 'mobile-touch' ? 'touch' : 'motion',
        errorMessage: null,
      };
      this.emitPairingInfo();
      this.connectHostWebSocket(data.sessionId, data.hostSecret);
    } catch (err) {
      this.pairingInfo = {
        ...this.pairingInfo,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : 'No se pudo iniciar el emparejamiento',
      };
      this.emitPairingInfo();
    }

    return this.getPairingInfo();
  }

  private connectHostWebSocket(sessionId: string, hostSecret: string): void {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/mobile-controller`;
    const ws = new WebSocket(wsUrl);
    this.hostWs = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'host_auth',
          sessionId,
          hostSecret,
        })
      );
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        if (msg.type === 'mobile_paired') {
          const mode = msg.mode === 'touch' ? 'touch' : 'motion';
          this.pairingInfo = {
            ...this.pairingInfo,
            status: 'paired',
            deviceLabel: typeof msg.deviceLabel === 'string' ? msg.deviceLabel : 'Teléfono emparejado',
            mobileSubMode: mode,
            errorMessage: null,
          };
          // Automatically switch active modality when phone pairs cleanly
          this.setActiveModality(mode === 'touch' ? 'mobile-touch' : 'mobile-motion');
          this.emitPairingInfo();
        } else if (msg.type === 'mobile_mode') {
          const mode = msg.mode === 'touch' ? 'touch' : 'motion';
          this.pairingInfo = { ...this.pairingInfo, mobileSubMode: mode };
          if (this.activeModality === 'mobile-motion' || this.activeModality === 'mobile-touch') {
            this.setActiveModality(mode === 'touch' ? 'mobile-touch' : 'mobile-motion');
          }
          this.emitPairingInfo();
        } else if (msg.type === 'mobile_input') {
          this.mobileInput = {
            throttle: clamp01(Number(msg.throttle ?? 0)),
            brake: clamp01(Number(msg.brake ?? 0)),
            steer: clampNeg1To1(Number(msg.steer ?? 0)),
            drift: Boolean(msg.drift),
            handbrake: Boolean(msg.handbrake),
          };
        } else if (msg.type === 'mobile_action') {
          if (msg.action === 'pause') this.mobileActions.pause = true;
          if (msg.action === 'camera') this.mobileActions.camera = true;
          if (msg.action === 'reality') this.mobileActions.reality = true;
          if (msg.action === 'reset') this.mobileActions.reset = true;
        } else if (msg.type === 'mobile_disconnected') {
          // Safe state: zero out mobile inputs immediately
          this.mobileInput = { ...EMPTY_VEHICLE_INPUT };
          this.pairingInfo = {
            ...this.pairingInfo,
            status: 'disconnected',
            deviceLabel: null,
          };
          this.emitPairingInfo();
        } else if (msg.type === 'session_expired') {
          this.mobileInput = { ...EMPTY_VEHICLE_INPUT };
          this.pairingInfo = {
            ...this.pairingInfo,
            status: 'expired',
            deviceLabel: null,
          };
          this.emitPairingInfo();
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      this.mobileInput = { ...EMPTY_VEHICLE_INPUT };
      if (this.hostWs === ws) {
        this.hostWs = null;
      }
    };
  }

  public closeMobileSession(resetStatus = true): void {
    this.mobileInput = { ...EMPTY_VEHICLE_INPUT };
    if (this.hostWs) {
      try {
        if (this.hostWs.readyState === WebSocket.OPEN) {
          this.hostWs.send(JSON.stringify({ type: 'host_close_session' }));
        }
        this.hostWs.close();
      } catch {
        // Ignore close errors
      }
      this.hostWs = null;
    }

    if (this.pairingInfo.sessionId && this.hostSecret) {
      fetch('/api/controller/session/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: this.pairingInfo.sessionId,
          hostSecret: this.hostSecret,
        }),
      }).catch(() => {});
    }

    this.hostSecret = null;

    if (resetStatus) {
      this.pairingInfo = {
        status: 'idle',
        sessionId: null,
        connectUrl: null,
        lanUrl: null,
        qrDataUrl: null,
        expiresAt: null,
        deviceLabel: null,
        mobileSubMode: 'motion',
        errorMessage: null,
      };
      if (this.activeModality === 'mobile-motion' || this.activeModality === 'mobile-touch') {
        this.setActiveModality('keyboard');
      }
      this.emitPairingInfo();
    }
  }

  private emitPairingInfo(): void {
    const snap = this.getPairingInfo();
    this.pairingListeners.forEach((fn) => fn(snap));
  }

  /**
   * Called once per simulation tick inside GameEngine.
   * Reads ONLY the active modality so devices never accidentally mix inputs.
   */
  public poll(): { input: UnifiedVehicleInput; actions: InputActionEvents } {
    if (this.activeModality === 'keyboard') {
      this.latestInput = this.keyboard.readInput();
      return {
        input: this.latestInput,
        actions: this.keyboard.consumeActions(),
      };
    }

    if (this.activeModality === 'xbox') {
      const gpResult = this.gamepad.poll();
      // Keep Escape available on keyboard as emergency pause even in Xbox mode
      const kbActions = this.keyboard.consumeActions();
      this.latestInput = gpResult.input;
      return {
        input: this.latestInput,
        actions: {
          pause: gpResult.actions.pause || kbActions.pause,
          camera: gpResult.actions.camera,
          reality: gpResult.actions.reality,
          reset: gpResult.actions.reset,
        },
      };
    }

    // Mobile Motion or Mobile Touch mode
    if (this.pairingInfo.status !== 'paired') {
      this.latestInput = { ...EMPTY_VEHICLE_INPUT };
      const kbActions = this.keyboard.consumeActions();
      return {
        input: this.latestInput,
        actions: {
          pause: kbActions.pause,
          camera: false,
          reality: false,
          reset: false,
        },
      };
    }

    const kbActions = this.keyboard.consumeActions();
    const actions: InputActionEvents = {
      pause: this.mobileActions.pause || kbActions.pause,
      camera: this.mobileActions.camera,
      reality: this.mobileActions.reality,
      reset: this.mobileActions.reset,
    };
    this.mobileActions = { ...EMPTY_ACTIONS };

    this.latestInput = { ...this.mobileInput };
    return {
      input: this.latestInput,
      actions,
    };
  }

  public getLatestInput(): UnifiedVehicleInput {
    return { ...this.latestInput };
  }

  private readSplitSource(source: SplitPlayerInputSource): {
    input: UnifiedVehicleInput;
    actions: InputActionEvents;
  } {
    switch (source) {
      case 'kb-wasd':
        return { input: this.keyboard.readPlayer1Input(), actions: { ...EMPTY_ACTIONS } };
      case 'kb-arrows':
        return { input: this.keyboard.readPlayer2Input(), actions: { ...EMPTY_ACTIONS } };
      case 'gamepad-0': {
        const res = this.gamepad.pollAtSlot(0);
        return { input: res.input, actions: res.actions };
      }
      case 'gamepad-1': {
        const res = this.gamepad.pollAtSlot(1);
        return { input: res.input, actions: res.actions };
      }
      case 'mobile': {
        const actions = { ...this.mobileActions };
        this.mobileActions = { ...EMPTY_ACTIONS };
        if (this.pairingInfo.status !== 'paired') {
          return { input: { ...EMPTY_VEHICLE_INPUT }, actions };
        }
        return { input: { ...this.mobileInput }, actions };
      }
    }
  }

  /**
   * Reads strictly isolated inputs for Local 2-Player Split-Screen using each player's assigned source.
   * Supports Keyboard+Keyboard (WASD/Arrows), Keyboard+Gamepad, Gamepad 1+Gamepad 2, and Mobile QR.
   */
  public pollSplitScreen(overrideConfig?: SplitScreenControlConfig): {
    p1: UnifiedVehicleInput;
    p2: UnifiedVehicleInput;
    p1Label: string;
    p2Label: string;
    actions: InputActionEvents;
  } {
    const cfg = overrideConfig ?? this.splitConfig;
    const kbActions = this.keyboard.consumeActions();
    const resP1 = this.readSplitSource(cfg.p1Source);
    const resP2 =
      cfg.p2Source === cfg.p1Source
        ? { input: { ...EMPTY_VEHICLE_INPUT }, actions: { ...EMPTY_ACTIONS } }
        : this.readSplitSource(cfg.p2Source);

    // Clear stale mobile actions if neither player uses mobile
    if (cfg.p1Source !== 'mobile' && cfg.p2Source !== 'mobile') {
      this.mobileActions = { ...EMPTY_ACTIONS };
    }

    const actions: InputActionEvents = {
      pause: kbActions.pause || resP1.actions.pause || resP2.actions.pause,
      camera: kbActions.camera || resP1.actions.camera,
      reality: kbActions.reality || resP1.actions.reality || resP2.actions.reality,
      reset: kbActions.reset || resP1.actions.reset,
    };

    this.latestInput = { ...resP1.input };
    return {
      p1: resP1.input,
      p2: resP2.input,
      p1Label: formatSplitInputLabel(cfg.p1Source),
      p2Label: formatSplitInputLabel(cfg.p2Source),
      actions,
    };
  }

  public triggerImpactFeedback(intensity: number): void {
    if (this.activeModality === 'xbox') {
      this.gamepad.triggerVibration(intensity * 0.85, intensity * 0.45, 130);
    }
  }

  public triggerPlayerImpactFeedback(player: 'p1' | 'p2', intensity: number): void {
    const source = player === 'p1' ? this.splitConfig.p1Source : this.splitConfig.p2Source;
    if (source === 'gamepad-0') {
      this.gamepad.triggerVibrationAtSlot(0, intensity * 0.85, intensity * 0.45, 130);
    } else if (source === 'gamepad-1') {
      this.gamepad.triggerVibrationAtSlot(1, intensity * 0.85, intensity * 0.45, 130);
    }
  }

  public dispose(): void {
    this.closeMobileSession(false);
    this.keyboard.dispose();
    this.gamepad.dispose();
    this.pairingListeners.clear();
    this.modalityListeners.clear();
  }
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

function clampNeg1To1(v: number): number {
  return Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
}
