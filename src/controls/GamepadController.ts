import {
  ConnectedGamepadInfo,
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
  private prevButtonsByIndex = new Map<number, boolean[]>();
  private statusListeners = new Set<(status: GamepadStatus) => void>();
  private lastStatus: GamepadStatus = {
    connected: false,
    id: null,
    vibrationSupported: false,
    connectedPads: [],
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
    listener(this.getStatus());
    return () => this.statusListeners.delete(listener);
  }

  public getConnectedGamepads(): ConnectedGamepadInfo[] {
    const pads = navigator.getGamepads?.() ?? [];
    const list: ConnectedGamepadInfo[] = [];
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i] as ExtendedGamepad | null;
      if (gp && gp.connected) {
        list.push({
          index: gp.index,
          id: gp.id || `Mando ${gp.index + 1}`,
          vibrationSupported: Boolean(gp.vibrationActuator?.playEffect),
        });
      }
    }
    return list;
  }

  public getStatus(): GamepadStatus {
    return {
      ...this.lastStatus,
      connectedPads: [...this.lastStatus.connectedPads],
    };
  }

  private refreshStatus(): void {
    const list = this.getConnectedGamepads();
    if (list.length === 0) {
      this.activeIndex = null;
      this.lastStatus = {
        connected: false,
        id: null,
        vibrationSupported: false,
        connectedPads: [],
      };
    } else {
      const active = list.find((p) => p.index === this.activeIndex) ?? list[0];
      this.activeIndex = active.index;
      this.lastStatus = {
        connected: true,
        id: active.id,
        vibrationSupported: active.vibrationSupported,
        connectedPads: list,
      };
    }
    this.statusListeners.forEach((fn) => fn(this.getStatus()));
  }

  private scanExistingGamepads(): void {
    this.refreshStatus();
  }

  private handleConnected = (e: GamepadEvent): void => {
    if (this.activeIndex === null) {
      this.activeIndex = e.gamepad.index;
    }
    this.prevButtonsByIndex.delete(e.gamepad.index);
    this.refreshStatus();
  };

  private handleDisconnected = (e: GamepadEvent): void => {
    this.prevButtonsByIndex.delete(e.gamepad.index);
    if (this.activeIndex === e.gamepad.index) {
      this.activeIndex = null;
    }
    this.refreshStatus();
  };

  private getGamepadAtSlot(slotIndex: number): ExtendedGamepad | null {
    const pads = navigator.getGamepads?.();
    if (!pads) return null;
    // Match exact browser index first, or nth connected gamepad (e.g. slot 0 -> first connected, slot 1 -> second)
    const connected: ExtendedGamepad[] = [];
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i] as ExtendedGamepad | null;
      if (gp && gp.connected) {
        connected.push(gp);
      }
    }
    return connected[slotIndex] ?? null;
  }

  private getActiveGamepad(): ExtendedGamepad | null {
    const pads = navigator.getGamepads?.();
    if (!pads) return null;
    if (this.activeIndex !== null && pads[this.activeIndex]?.connected) {
      return pads[this.activeIndex] as ExtendedGamepad;
    }
    return this.getGamepadAtSlot(0);
  }

  private applyDeadzone(raw: number, deadzone: number): number {
    const abs = Math.abs(raw);
    if (abs <= deadzone) return 0;
    const normalized = (abs - deadzone) / Math.max(0.001, 1 - deadzone);
    return Math.sign(raw) * Math.min(1, normalized);
  }

  private pollGamepadObject(gp: ExtendedGamepad | null): {
    input: UnifiedVehicleInput;
    actions: InputActionEvents;
  } {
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

    const prevButtons = this.prevButtonsByIndex.get(gp.index) ?? [];
    const buttons = gp.buttons;

    if (this.rebindCallback) {
      for (let i = 0; i < buttons.length; i++) {
        const pressed = Boolean(buttons[i]?.pressed);
        const wasPressed = prevButtons[i] ?? false;
        if (pressed && !wasPressed) {
          const cb = this.rebindCallback;
          this.rebindCallback = null;
          cb(i);
          break;
        }
      }
    }

    const b = this.settings.bindings;
    const rtVal = buttons[7]?.value ?? (buttons[7]?.pressed ? 1 : 0);
    const ltVal = buttons[6]?.value ?? (buttons[6]?.pressed ? 1 : 0);

    const rawStickX = gp.axes[0] ?? 0;
    const deadzonedX = this.applyDeadzone(rawStickX, this.settings.deadzone);
    const steer = Math.max(-1, Math.min(1, deadzonedX * this.settings.sensitivity));

    const drift = Boolean(buttons[b.drift]?.pressed);
    const handbrake = Boolean(buttons[b.handbrake]?.pressed);

    const justPressed = (idx: number): boolean => {
      const now = Boolean(buttons[idx]?.pressed);
      const prev = prevButtons[idx] ?? false;
      return now && !prev;
    };

    actions.pause = justPressed(b.pause);
    actions.camera = justPressed(b.camera);
    actions.reality = justPressed(b.reality);
    actions.reset = justPressed(b.reset);

    const nextPrev: boolean[] = [];
    for (let i = 0; i < buttons.length; i++) {
      nextPrev[i] = Boolean(buttons[i]?.pressed);
    }
    this.prevButtonsByIndex.set(gp.index, nextPrev);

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

  public poll(): { input: UnifiedVehicleInput; actions: InputActionEvents } {
    return this.pollGamepadObject(this.getActiveGamepad());
  }

  public pollAtSlot(slotIndex: number): {
    connected: boolean;
    input: UnifiedVehicleInput;
    actions: InputActionEvents;
  } {
    const gp = this.getGamepadAtSlot(slotIndex);
    const res = this.pollGamepadObject(gp);
    return {
      connected: Boolean(gp),
      ...res,
    };
  }

  public triggerVibrationAtSlot(
    slotIndex: number,
    strongMagnitude: number,
    weakMagnitude: number,
    durationMs = 140
  ): void {
    if (!this.settings.vibrationEnabled) return;
    const gp = this.getGamepadAtSlot(slotIndex);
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
    this.prevButtonsByIndex.clear();
    this.statusListeners.clear();
  }
}
