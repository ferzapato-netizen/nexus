import {
  DEFAULT_KEYBOARD_BINDINGS,
  InputActionEvents,
  KeyboardBindings,
  UnifiedVehicleInput,
} from '../types/controls';

const STORAGE_KEY = 'nexus_keyboard_bindings_v1';

export class KeyboardController {
  private bindings: KeyboardBindings;
  private pressedKeys = new Set<string>();
  private queuedActions: InputActionEvents = {
    pause: false,
    camera: false,
    reality: false,
    reset: false,
  };
  private preventGameKeys = false;
  private listeningForRebind: ((code: string) => void) | null = null;

  constructor() {
    this.bindings = this.loadBindings();
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  private loadBindings(): KeyboardBindings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_KEYBOARD_BINDINGS, ...JSON.parse(raw) };
      }
    } catch {
      // Ignore storage errors
    }
    return { ...DEFAULT_KEYBOARD_BINDINGS };
  }

  public getBindings(): KeyboardBindings {
    return { ...this.bindings };
  }

  public setBinding(action: keyof KeyboardBindings, keyCode: string): void {
    this.bindings[action] = keyCode;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bindings));
    } catch {
      // Ignore storage errors
    }
  }

  public resetBindings(): KeyboardBindings {
    this.bindings = { ...DEFAULT_KEYBOARD_BINDINGS };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bindings));
    } catch {
      // Ignore storage errors
    }
    return this.getBindings();
  }

  public captureNextKey(callback: (code: string) => void): void {
    this.listeningForRebind = callback;
  }

  public cancelKeyCapture(): void {
    this.listeningForRebind = null;
  }

  public setPreventGameKeys(enabled: boolean): void {
    this.preventGameKeys = enabled;
  }

  private handleBlur = (): void => {
    this.pressedKeys.clear();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.listeningForRebind) {
      e.preventDefault();
      e.stopPropagation();
      const cb = this.listeningForRebind;
      this.listeningForRebind = null;
      cb(e.code);
      return;
    }

    const code = e.code;

    if (
      this.preventGameKeys &&
      (code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space')
    ) {
      e.preventDefault();
    }

    this.pressedKeys.add(code);

    if (!e.repeat) {
      if (code === this.bindings.pause) this.queuedActions.pause = true;
      if (code === this.bindings.camera) this.queuedActions.camera = true;
      if (code === this.bindings.reality) this.queuedActions.reality = true;
      if (code === this.bindings.reset) this.queuedActions.reset = true;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.pressedKeys.delete(e.code);
  };

  public readInput(): UnifiedVehicleInput {
    const b = this.bindings;
    const forward = this.pressedKeys.has(b.forward) || this.pressedKeys.has(b.forwardAlt);
    const backward = this.pressedKeys.has(b.backward) || this.pressedKeys.has(b.backwardAlt);
    const left = this.pressedKeys.has(b.left) || this.pressedKeys.has(b.leftAlt);
    const right = this.pressedKeys.has(b.right) || this.pressedKeys.has(b.rightAlt);
    const drift = this.pressedKeys.has(b.drift);
    const handbrake = this.pressedKeys.has(b.handbrake);

    return {
      throttle: forward ? 1 : 0,
      brake: backward ? 1 : 0,
      steer: (right ? 1 : 0) - (left ? 1 : 0),
      drift,
      handbrake,
    };
  }

  /**
   * Local Split-Screen Player 1: WASD + Space / ShiftLeft
   */
  public readPlayer1Input(): UnifiedVehicleInput {
    const forward = this.pressedKeys.has('KeyW');
    const backward = this.pressedKeys.has('KeyS');
    const left = this.pressedKeys.has('KeyA');
    const right = this.pressedKeys.has('KeyD');
    const drift = this.pressedKeys.has('Space');
    const handbrake = this.pressedKeys.has('ShiftLeft');

    return {
      throttle: forward ? 1 : 0,
      brake: backward ? 1 : 0,
      steer: (right ? 1 : 0) - (left ? 1 : 0),
      drift,
      handbrake,
    };
  }

  /**
   * Local Split-Screen Player 2: Arrow Keys + ShiftRight / Slash
   */
  public readPlayer2Input(): UnifiedVehicleInput {
    const forward = this.pressedKeys.has('ArrowUp');
    const backward = this.pressedKeys.has('ArrowDown');
    const left = this.pressedKeys.has('ArrowLeft');
    const right = this.pressedKeys.has('ArrowRight');
    const drift = this.pressedKeys.has('ShiftRight') || this.pressedKeys.has('Slash');
    const handbrake = this.pressedKeys.has('ControlRight');

    return {
      throttle: forward ? 1 : 0,
      brake: backward ? 1 : 0,
      steer: (right ? 1 : 0) - (left ? 1 : 0),
      drift,
      handbrake,
    };
  }

  public consumeActions(): InputActionEvents {
    const snapshot = { ...this.queuedActions };
    this.queuedActions.pause = false;
    this.queuedActions.camera = false;
    this.queuedActions.reality = false;
    this.queuedActions.reset = false;
    return snapshot;
  }

  public clearState(): void {
    this.pressedKeys.clear();
    this.consumeActions();
  }

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }
}
