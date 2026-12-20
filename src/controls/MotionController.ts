import { DEFAULT_MOTION_SETTINGS, MotionSettings } from '../types/controls';

export interface MotionState {
  supported: boolean;
  permissionState: 'unknown' | 'granted' | 'denied' | 'not_needed';
  active: boolean;
  rawAngleDeg: number;
  relativeAngleDeg: number;
  steerOutput: number; // -1 (left) .. +1 (right)
}

interface DeviceOrientationStatic {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function normalizeAngleDelta(angle: number, reference: number): number {
  let diff = angle - reference;
  while (diff > 180) diff -= 360;
  while (diff < -180) diff += 360;
  return diff;
}

export class MotionController {
  private settings: MotionSettings = { ...DEFAULT_MOTION_SETTINGS };
  private neutralAngleDeg: number | null = null;
  private smoothedSteer = 0;
  private state: MotionState = {
    supported: typeof window !== 'undefined' && 'DeviceOrientationEvent' in window,
    permissionState: 'unknown',
    active: false,
    rawAngleDeg: 0,
    relativeAngleDeg: 0,
    steerOutput: 0,
  };
  private listeners = new Set<(s: MotionState) => void>();
  private hasReceivedData = false;
  private listening = false;

  constructor() {
    const devOrient = (typeof window !== 'undefined'
      ? (window.DeviceOrientationEvent as unknown as DeviceOrientationStatic | undefined)
      : undefined);

    if (!this.state.supported) {
      this.state.permissionState = 'denied';
    } else if (typeof devOrient?.requestPermission === 'function') {
      this.state.permissionState = 'unknown';
    } else {
      this.state.permissionState = 'not_needed';
    }
  }

  public getSettings(): MotionSettings {
    return { ...this.settings };
  }

  public updateSettings(partial: Partial<MotionSettings>): void {
    this.settings = { ...this.settings, ...partial };
  }

  public getState(): MotionState {
    return { ...this.state };
  }

  public onChange(listener: (state: MotionState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => this.listeners.delete(listener);
  }

  public requiresExplicitPermission(): boolean {
    const devOrient = window.DeviceOrientationEvent as unknown as DeviceOrientationStatic | undefined;
    return typeof devOrient?.requestPermission === 'function' && this.state.permissionState !== 'granted';
  }

  public async requestPermissionAndStart(): Promise<boolean> {
    if (!this.state.supported) return false;

    const devOrient = window.DeviceOrientationEvent as unknown as DeviceOrientationStatic | undefined;
    if (typeof devOrient?.requestPermission === 'function') {
      try {
        const result = await devOrient.requestPermission();
        this.state.permissionState = result === 'granted' ? 'granted' : 'denied';
        if (result !== 'granted') {
          this.emit();
          return false;
        }
      } catch {
        this.state.permissionState = 'denied';
        this.emit();
        return false;
      }
    }

    this.start();
    return true;
  }

  public start(): void {
    if (!this.state.supported || this.listening) return;
    this.listening = true;
    window.addEventListener('deviceorientation', this.handleOrientation);
    this.emit();
  }

  public stop(): void {
    if (!this.listening) return;
    this.listening = false;
    window.removeEventListener('deviceorientation', this.handleOrientation);
    this.state.active = false;
    this.state.steerOutput = 0;
    this.smoothedSteer = 0;
    this.emit();
  }

  public calibrate(): void {
    if (this.hasReceivedData) {
      this.neutralAngleDeg = this.state.rawAngleDeg;
      this.state.relativeAngleDeg = 0;
      this.smoothedSteer = 0;
      this.state.steerOutput = 0;
      this.emit();
    } else {
      this.neutralAngleDeg = null; // Will capture on next sensor reading
    }
  }

  private getScreenAngle(): number {
    if (window.screen?.orientation && typeof window.screen.orientation.angle === 'number') {
      return window.screen.orientation.angle;
    }
    const winOrient = (window as unknown as { orientation?: number }).orientation;
    return typeof winOrient === 'number' ? winOrient : 0;
  }

  private handleOrientation = (e: DeviceOrientationEvent): void => {
    if (e.beta === null && e.gamma === null) return;

    const screenAngle = this.getScreenAngle();
    let steeringRaw = 0;

    // Landscape-primary (90 deg) & Landscape-secondary (-90 / 270 deg) use beta as steering wheel tilt
    if (screenAngle === 90) {
      steeringRaw = e.beta ?? 0;
    } else if (screenAngle === -90 || screenAngle === 270) {
      steeringRaw = -(e.beta ?? 0);
    } else {
      // Portrait fallback uses gamma (left/right roll)
      steeringRaw = e.gamma ?? 0;
    }

    this.hasReceivedData = true;
    this.state.active = true;
    this.state.rawAngleDeg = steeringRaw;

    if (this.neutralAngleDeg === null) {
      this.neutralAngleDeg = steeringRaw;
    }

    const relDeg = normalizeAngleDelta(steeringRaw, this.neutralAngleDeg);
    this.state.relativeAngleDeg = relDeg;

    const { deadzoneDeg, maxAngleDeg, sensitivity, smoothing } = this.settings;
    const absDeg = Math.abs(relDeg);

    let targetSteer = 0;
    if (absDeg > deadzoneDeg) {
      const clamped = Math.min(absDeg, maxAngleDeg);
      const norm = (clamped - deadzoneDeg) / Math.max(1, maxAngleDeg - deadzoneDeg);
      targetSteer = Math.sign(relDeg) * Math.min(1, norm * sensitivity);
    }

    const alpha = 1 - Math.max(0.05, Math.min(0.92, smoothing));
    this.smoothedSteer = this.smoothedSteer + (targetSteer - this.smoothedSteer) * alpha;
    this.state.steerOutput = Math.max(-1, Math.min(1, this.smoothedSteer));

    this.emit();
  };

  private emit(): void {
    const snap = this.getState();
    this.listeners.forEach((fn) => fn(snap));
  }

  public dispose(): void {
    this.stop();
    this.listeners.clear();
  }
}
