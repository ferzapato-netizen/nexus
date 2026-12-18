import { MotionController, MotionState } from './MotionController';

export type MobileControlMode = 'motion' | 'touch';

export type MobileConnectionStatus =
  | 'connecting'
  | 'paired'
  | 'rejected'
  | 'disconnected'
  | 'ended';

export interface MobileClientSnapshot {
  status: MobileConnectionStatus;
  reason: string | null;
  mode: MobileControlMode;
  steer: number;
  throttle: number;
  brake: number;
  drift: boolean;
  wakeLockActive: boolean;
  motion: MotionState;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

/**
 * Mobile web controller client communicating with MobileControllerServer over WebSocket.
 * Handles pairing auth, 60Hz input streaming, WakeLock screen keep-alive, and safe disconnect.
 */
export class MobileControllerClient {
  public readonly motion: MotionController;

  private readonly sessionId: string;
  private readonly authToken: string;
  private ws: WebSocket | null = null;
  private sendTimer: number | null = null;
  private pingTimer: number | null = null;
  private wakeLock: WakeLockSentinelLike | null = null;

  private status: MobileConnectionStatus = 'connecting';
  private reason: string | null = null;
  private mode: MobileControlMode = 'motion';
  private wakeLockActive = false;

  private throttle = 0;
  private brake = 0;
  private touchSteerLeft = false;
  private touchSteerRight = false;
  private drift = false;

  private listeners = new Set<(snap: MobileClientSnapshot) => void>();

  constructor(sessionId: string, authToken: string) {
    this.sessionId = sessionId;
    this.authToken = authToken;
    this.motion = new MotionController();

    this.motion.onChange(() => {
      this.emit();
    });
  }

  public connect(): void {
    if (!this.sessionId || !this.authToken) {
      this.status = 'rejected';
      this.reason = 'Enlace QR incompleto o inválido.';
      this.emit();
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/mobile-controller`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      const deviceLabel = /iPhone|iPad/i.test(navigator.userAgent)
        ? 'iPhone / iOS'
        : /Android/i.test(navigator.userAgent)
          ? 'Android'
          : 'Móvil Web';

      ws.send(
        JSON.stringify({
          type: 'mobile_auth',
          sessionId: this.sessionId,
          authToken: this.authToken,
          mode: this.mode,
          deviceLabel,
        })
      );
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
        if (msg.type === 'pair_accepted') {
          this.status = 'paired';
          this.reason = null;
          if (!this.motion.requiresExplicitPermission()) {
            this.motion.start();
          }
          void this.requestWakeLock();
          this.startStreaming();
          this.emit();
        } else if (msg.type === 'pair_rejected') {
          this.status = 'rejected';
          const code = String(msg.reason ?? '');
          this.reason =
            code === 'session_locked'
              ? 'Ya hay otro dispositivo controlando esta sesión.'
              : code === 'expired'
                ? 'Este código QR ha caducado. Genera uno nuevo en el ordenador.'
                : 'Token de emparejamiento inválido.';
          this.emit();
        } else if (msg.type === 'host_set_mode') {
          const next = msg.mode === 'touch' ? 'touch' : 'motion';
          this.setMode(next, false);
        } else if (msg.type === 'session_ended') {
          this.status = 'ended';
          this.reason = 'La sesión finalizó en el ordenador.';
          this.stopStreaming();
          this.emit();
        }
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      this.stopStreaming();
      if (this.status === 'paired' || this.status === 'connecting') {
        this.status = 'disconnected';
        this.reason = 'Conexión cerrada.';
        this.emit();
      }
    };
  }

  public setMode(nextMode: MobileControlMode, notifyHost = true): void {
    this.mode = nextMode;
    if (nextMode === 'motion') {
      if (!this.motion.requiresExplicitPermission()) {
        this.motion.start();
      }
    } else {
      this.motion.stop();
    }

    if (notifyHost && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'mobile_mode', mode: nextMode }));
    }
    this.emit();
  }

  public async activateMotionSensors(): Promise<boolean> {
    const ok = await this.motion.requestPermissionAndStart();
    if (!ok) {
      this.setMode('touch');
    } else {
      this.motion.calibrate();
      this.setMode('motion');
    }
    return ok;
  }

  public calibrateSteering(): void {
    this.motion.calibrate();
  }

  public setThrottle(pressed: boolean): void {
    this.throttle = pressed ? 1 : 0;
    this.sendInputPacket();
    this.emit();
  }

  public setBrake(pressed: boolean): void {
    this.brake = pressed ? 1 : 0;
    this.sendInputPacket();
    this.emit();
  }

  public setTouchSteer(dir: 'left' | 'right', pressed: boolean): void {
    if (dir === 'left') this.touchSteerLeft = pressed;
    else this.touchSteerRight = pressed;
    this.sendInputPacket();
    this.emit();
  }

  public setDrift(pressed: boolean): void {
    this.drift = pressed;
    this.sendInputPacket();
    this.emit();
  }

  public sendAction(action: 'pause' | 'camera' | 'reality' | 'reset'): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'mobile_action', action }));
    }
  }

  public disconnect(): void {
    this.throttle = 0;
    this.brake = 0;
    this.drift = false;
    this.touchSteerLeft = false;
    this.touchSteerRight = false;
    this.sendInputPacket();

    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'mobile_disconnect' }));
      this.ws.close(1000, 'User disconnect');
    }
    this.stopStreaming();
    this.status = 'disconnected';
    this.reason = 'Desconectado manualmente.';
    this.emit();
  }

  public getSteerValue(): number {
    if (this.mode === 'motion') {
      return this.motion.getState().steerOutput;
    }
    return (this.touchSteerRight ? 1 : 0) - (this.touchSteerLeft ? 1 : 0);
  }

  private startStreaming(): void {
    this.stopStreaming();
    // 50Hz smooth streaming
    this.sendTimer = window.setInterval(() => {
      this.sendInputPacket();
    }, 20);

    // Heartbeat keep-alive
    this.pingTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'mobile_ping' }));
      }
    }, 1000);
  }

  private stopStreaming(): void {
    if (this.sendTimer !== null) {
      clearInterval(this.sendTimer);
      this.sendTimer = null;
    }
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    void this.releaseWakeLock();
  }

  private sendInputPacket(): void {
    if (this.ws?.readyState !== WebSocket.OPEN || this.status !== 'paired') return;
    this.ws.send(
      JSON.stringify({
        type: 'mobile_input',
        throttle: this.throttle,
        brake: this.brake,
        steer: this.getSteerValue(),
        drift: this.drift,
        handbrake: false,
      })
    );
  }

  private async requestWakeLock(): Promise<void> {
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (nav.wakeLock?.request) {
        this.wakeLock = await nav.wakeLock.request('screen');
        this.wakeLockActive = true;
        this.emit();
      }
    } catch {
      this.wakeLockActive = false;
    }
  }

  private async releaseWakeLock(): Promise<void> {
    if (this.wakeLock) {
      try {
        await this.wakeLock.release();
      } catch {
        // Ignore
      }
      this.wakeLock = null;
      this.wakeLockActive = false;
    }
  }

  public onChange(listener: (snap: MobileClientSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  public getSnapshot(): MobileClientSnapshot {
    return {
      status: this.status,
      reason: this.reason,
      mode: this.mode,
      steer: this.getSteerValue(),
      throttle: this.throttle,
      brake: this.brake,
      drift: this.drift,
      wakeLockActive: this.wakeLockActive,
      motion: this.motion.getState(),
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  public dispose(): void {
    this.stopStreaming();
    this.motion.dispose();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.listeners.clear();
  }
}
