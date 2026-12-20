import * as THREE from 'three';
import { RealityState } from '../types/game';

/**
 * Manages the simulation's dual-state reality (STABLE vs CORRUPT).
 * Stage 2 provides the state machine, smooth transition blend, and environmental previews;
 * Stage 4 will attach full alternate track geometry and collapsing segments to this controller.
 */
export class RealitySystem {
  public state: RealityState = 'STABLE';
  public blend = 0; // 0 = Stable, 1 = Corrupt
  private targetBlend = 0;

  public toggle(): RealityState {
    this.state = this.state === 'STABLE' ? 'CORRUPT' : 'STABLE';
    this.targetBlend = this.state === 'CORRUPT' ? 1 : 0;
    return this.state;
  }

  public setState(next: RealityState): void {
    this.state = next;
    this.targetBlend = next === 'CORRUPT' ? 1 : 0;
  }

  public update(dt: number): void {
    this.blend = THREE.MathUtils.damp(this.blend, this.targetBlend, 4.5, dt);
  }
}
