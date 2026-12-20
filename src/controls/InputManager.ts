import {
  ControlModality,
  InputActionEvents,
  MobilePairingInfo,
  UnifiedVehicleInput,
} from '../types/controls';
import { KeyboardController } from './KeyboardController';
import { GamepadController } from './GamepadController';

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

  constructor() {
    this.keyboard = new KeyboardController();
    this.gamepad = new GamepadController();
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

  public triggerImpactFeedback(intensity: number): void {
    if (this.activeModality === 'xbox') {
      this.gamepad.triggerVibration(intensity * 0.85, intensity * 0.45, 130);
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
