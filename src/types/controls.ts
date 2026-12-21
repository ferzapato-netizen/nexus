export type ControlModality =
  | 'keyboard'
  | 'xbox'
  | 'mobile-motion'
  | 'mobile-touch';

export interface UnifiedVehicleInput {
  throttle: number; // 0..1 analog
  brake: number; // 0..1 analog
  steer: number; // -1 (left) .. +1 (right)
  drift: boolean;
  handbrake: boolean;
}

export interface InputActionEvents {
  pause: boolean;
  camera: boolean;
  reality: boolean;
  reset: boolean;
}

export interface KeyboardBindings {
  forward: string;
  forwardAlt: string;
  backward: string;
  backwardAlt: string;
  left: string;
  leftAlt: string;
  right: string;
  rightAlt: string;
  drift: string;
  handbrake: string;
  pause: string;
  camera: string;
  reality: string;
  reset: string;
}

export interface GamepadButtonBindings {
  drift: number;     // default 0 (A)
  handbrake: number; // default 1 (B)
  camera: number;    // default 3 (Y)
  reality: number;   // default 2 (X)
  reset: number;     // default 8 (View/Back)
  pause: number;     // default 9 (Menu/Start)
}

export interface GamepadSettings {
  deadzone: number;
  sensitivity: number;
  vibrationEnabled: boolean;
  bindings: GamepadButtonBindings;
}

export type SplitPlayerInputSource =
  | 'kb-wasd'
  | 'kb-arrows'
  | 'gamepad-0'
  | 'gamepad-1'
  | 'mobile';

export interface SplitScreenControlConfig {
  p1Source: SplitPlayerInputSource;
  p2Source: SplitPlayerInputSource;
}

export interface ConnectedGamepadInfo {
  index: number;
  id: string;
  vibrationSupported: boolean;
}

export interface GamepadStatus {
  connected: boolean;
  id: string | null;
  vibrationSupported: boolean;
  connectedPads: ConnectedGamepadInfo[];
}

export interface MotionSettings {
  deadzoneDeg: number;
  maxAngleDeg: number;
  sensitivity: number;
  smoothing: number;
}

export type MobilePairingStatus =
  | 'idle'
  | 'waiting'
  | 'paired'
  | 'disconnected'
  | 'expired'
  | 'error';

export interface MobilePairingInfo {
  status: MobilePairingStatus;
  sessionId: string | null;
  connectUrl: string | null;
  lanUrl: string | null;
  qrDataUrl: string | null;
  expiresAt: number | null;
  deviceLabel: string | null;
  mobileSubMode: 'motion' | 'touch';
  errorMessage: string | null;
}

export interface InputManagerSnapshot {
  activeModality: ControlModality;
  vehicleInput: UnifiedVehicleInput;
  gamepad: GamepadStatus;
  mobile: MobilePairingInfo;
}

export const DEFAULT_KEYBOARD_BINDINGS: KeyboardBindings = {
  forward: 'KeyW',
  forwardAlt: 'ArrowUp',
  backward: 'KeyS',
  backwardAlt: 'ArrowDown',
  left: 'KeyA',
  leftAlt: 'ArrowLeft',
  right: 'KeyD',
  rightAlt: 'ArrowRight',
  drift: 'Space',
  handbrake: 'ShiftLeft',
  pause: 'Escape',
  camera: 'KeyC',
  reality: 'KeyR',
  reset: 'Backspace',
};

export const DEFAULT_GAMEPAD_SETTINGS: GamepadSettings = {
  deadzone: 0.14,
  sensitivity: 1.05,
  vibrationEnabled: true,
  bindings: {
    drift: 0,      // A
    handbrake: 1,  // B
    reality: 2,    // X
    camera: 3,     // Y
    reset: 8,      // View
    pause: 9,      // Start / Menu
  },
};

export const DEFAULT_MOTION_SETTINGS: MotionSettings = {
  deadzoneDeg: 3.5,
  maxAngleDeg: 36,
  sensitivity: 1.15,
  smoothing: 0.28,
};
