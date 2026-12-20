import {
  DEFAULT_GAMEPAD_SETTINGS,
  GamepadButtonBindings,
  GamepadSettings,
  GamepadStatus,
  InputActionEvents,
  UnifiedVehicleInput,
} from '../types/controls';

const STORAGE_KEY = 'nexus_gamepad_settings_v1';

interface HapticActuatorLike {
  playEffect?: (
    type: string,
    params: {
      startDelay?: number;
      duration: number;
      weakMagnitude?: number;
      strongMagnitude?: number;
    }
  ) => Promise<string>;
}

interface ExtendedGamepad extends Omit<Gamepad, 'vibrationActuator'> {
  vibrationActuator?: HapticActuatorLike;
}

export class GamepadController {
  private settings: GamepadSettings;
  private activeIndex: number | null = null;
  private prevButtons: boolean[] = [];
  private statusListeners = new Set<(status: GamepadStatus) => void>();
  private lastStatus: GamepadStatus = {
    connected: false,
    id: null,
    vibrationSupported: false,
  };
  private rebindCallback: ((btnIndex: number) => void) | null = null;

  constructor() {
    this.settings = this.loadSettings();
    window.addEventListener('gamepadconnected', this.handleConnected);
    window.addEventListener('gamepaddisconnected', this.handleDisconnected);
    this.scanExistingGamepads();
  }

  private loadSettings(): GamepadSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_GAMEPAD_SETTINGS,
          ...parsed,
          bindings: {
            ...DEFAULT_GAMEPAD_SETTINGS.bindings,
            ...(parsed.bindings ?? {}),
          },
        };
      }
    } catch {
      // Ignore storage errors
    }
    return {
      ...DEFAULT_GAMEPAD_SETTINGS,
      bindings: { ...DEFAULT_GAMEPAD_SETTINGS.bindings },
    };
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage errors
    }
  }

  public getSettings(): GamepadSettings {
    return {
      ...this.settings,
      bindings: { ...this.settings.bindings },
    };
  }

  public updateSettings(partial: Partial<Omit<GamepadSettings, 'bindings'>>): void {
    this.settings = { ...this.settings, ...partial };
    this.saveSettings();
  }

  public setButtonBinding(action: keyof GamepadButtonBindings, buttonIndex: number): void {
    this.settings.bindings[action] = buttonIndex;
    this.saveSettings();
  }

  public resetSettings(): GamepadSettings {
    this.settings = {
      ...DEFAULT_GAMEPAD_SETTINGS,
      bindings: { ...DEFAULT_GAMEPAD_SETTINGS.bindings },
    };
    this.saveSettings();
    return this.getSettings();
  }

  public captureNextButton(callback: (btnIndex: number) => void): void {
    this.rebindCallback = callback;
  }

  public cancelButtonCapture(): void {
    this.rebindCallback = null;
  }

  public onStatusChange(listener: (status: GamepadStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.lastStatus);
    return () => this.statusListeners.delete(listener);
  }

  public getStatus(): GamepadStatus {
    return { ...this.lastStatus };
  }

  private scanExistingGamepads(): void {
    const pads = navigator.getGamepads?.() ?? [];
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (gp && gp.connected) {
        this.activeIndex = gp.index;
        this.emitStatus(gp as ExtendedGamepad);
        return;
      }
    }
  }

  private handleConnected = (e: GamepadEvent): void => {
    this.activeIndex = e.gamepad.index;
    this.prevButtons = [];
    this.emitStatus(e.gamepad as ExtendedGamepad);
  };

  private handleDisconnected = (e: GamepadEvent): void => {
    if (this.activeIndex === e.gamepad.index) {
      this.activeIndex = null;
      this.prevButtons = [];
      this.scanExistingGamepads();
      if (this.activeIndex === null) {
        this.lastStatus = {
          connected: false,
          id: null,
          vibrationSupported: false,
        };
        this.statusListeners.forEach((fn) => fn(this.lastStatus));
      }
    }
  };

  private emitStatus(gp: ExtendedGamepad): void {
    const vibrationSupported = Boolean(gp.vibrationActuator?.playEffect);
    this.lastStatus = {
      connected: true,
      id: gp.id,
      vibrationSupported,
    };
    this.statusListeners.forEach((fn) => fn(this.lastStatus));
  }

  private getActiveGamepad(): ExtendedGamepad | null {
    const pads = navigator.getGamepads?.();
    if (!pads) return null;
    if (this.activeIndex !== null && pads[this.activeIndex]?.connected) {
      return pads[this.activeIndex] as ExtendedGamepad;
    }
    for (let i = 0; i < pads.length; i++) {
      if (pads[i]?.connected) {
        this.activeIndex = pads[i]!.index;
        this.emitStatus(pads[i] as ExtendedGamepad);
        return pads[i] as ExtendedGamepad;
      }
    }
    return null;
  }

  private applyDeadzone(raw: number, deadzone: number): number {
    const abs = Math.abs(raw);
    if (abs <= deadzone) return 0;
    const normalized = (abs - deadzone) / Math.max(0.001, 1 - deadzone);
    return Math.sign(raw) * Math.min(1, normalized);
  }

  public poll(): { input: UnifiedVehicleInput; actions: InputActionEvents } {
    const gp = this.getActiveGamepad();
    const actions: InputActionEvents = {
      pause: false,
      camera: false,
      reality: false,
      reset: false,
    };

    if (!gp) {
      return {
        input: { throttle: 0, brake: 0, steer: 0, drift: false, handbrake: false },
        actions,
      };
    }

    const buttons = gp.buttons;
    // Handle interactive button rebind capture
    if (this.rebindCallback) {
      for (let i = 0; i < buttons.length; i++) {
        const pressed = Boolean(buttons[i]?.pressed);
        const wasPressed = this.prevButtons[i] ?? false;
        if (pressed && !wasPressed) {
          const cb = this.rebindCallback;
          this.rebindCallback = null;
          cb(i);
          break;
        }
      }
    }

    const b = this.settings.bindings;

    // Standard Xbox triggers: buttons[7] = RT (throttle), buttons[6] = LT (brake)
    // Fallback if browser maps triggers as axes or digital buttons
    const rtVal = buttons[7]?.value ?? (buttons[7]?.pressed ? 1 : 0);
    const ltVal = buttons[6]?.value ?? (buttons[6]?.pressed ? 1 : 0);

    const rawStickX = gp.axes[0] ?? 0;
    const deadzonedX = this.applyDeadzone(rawStickX, this.settings.deadzone);
    const steer = Math.max(-1, Math.min(1, deadzonedX * this.settings.sensitivity));

    const drift = Boolean(buttons[b.drift]?.pressed);
    const handbrake = Boolean(buttons[b.handbrake]?.pressed);

    // Edge-triggered utility actions
    const justPressed = (idx: number): boolean => {
      const now = Boolean(buttons[idx]?.pressed);
      const prev = this.prevButtons[idx] ?? false;
      return now && !prev;
    };

    actions.pause = justPressed(b.pause);
    actions.camera = justPressed(b.camera);
    actions.reality = justPressed(b.reality);
    actions.reset = justPressed(b.reset);

    for (let i = 0; i < buttons.length; i++) {
      this.prevButtons[i] = Boolean(buttons[i]?.pressed);
    }

    return {
      input: {
        throttle: Math.max(0, Math.min(1, rtVal)),
        brake: Math.max(0, Math.min(1, ltVal)),
        steer,
        drift,
        handbrake,
      },
      actions,
    };
  }

  public triggerVibration(strongMagnitude: number, weakMagnitude: number, durationMs = 140): void {
    if (!this.settings.vibrationEnabled) return;
    const gp = this.getActiveGamepad();
    const actuator = gp?.vibrationActuator;
    if (!actuator?.playEffect) return;

    try {
      void actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: Math.max(30, Math.min(600, durationMs)),
        strongMagnitude: Math.max(0, Math.min(1, strongMagnitude)),
        weakMagnitude: Math.max(0, Math.min(1, weakMagnitude)),
      });
    } catch {
      // Ignore if browser or controller rejects haptic call
    }
  }

  public dispose(): void {
    window.removeEventListener('gamepadconnected', this.handleConnected);
    window.removeEventListener('gamepaddisconnected', this.handleDisconnected);
    this.statusListeners.clear();
  }
}
