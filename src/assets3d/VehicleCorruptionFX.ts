import * as THREE from 'three';
import { RiggedVehicleModel } from './ModelLoader';

interface SavedMaterialSnapshot {
  mat: THREE.MeshStandardMaterial;
  color: THREE.Color;
  emissive: THREE.Color;
  emissiveIntensity: number;
}

const _glitchEmerald = new THREE.Color(0x00ff9d);
const _glitchCrimson = new THREE.Color(0xff1e42);
const _glitchVoid = new THREE.Color(0x091614);

/**
 * Zero-GC dynamic corruption FX controller attached per vehicle actor.
 * While realityBlend > 0.08, fires brief intermittent glitch bursts (0.12–0.36s):
 * - Shifts body paint toward inverted void/emerald-crimson surge
 * - Pulses accent emissive strips
 * - Reveals pooled wireframe ghost shell with subtle micro-shear jitter
 * Always restores exact original material values and chassis offset cleanly after each burst.
 */
export class VehicleCorruptionFX {
  private modelRef: RiggedVehicleModel | null = null;
  private bodySnapshots: SavedMaterialSnapshot[] = [];
  private accentSnapshots: SavedMaterialSnapshot[] = [];
  private shellBasePos = new THREE.Vector3();

  private burstTimer = 0;
  private burstDuration = 0;
  private cooldownTimer = 0.8;
  private phaseSeed: number;
  private wasActive = false;

  public burstActive = false;
  public burstIntensity = 0;

  constructor(seedIndex = 0) {
    this.phaseSeed = (seedIndex + 1) * 1.73205;
    this.cooldownTimer = 0.55 + ((seedIndex * 0.41) % 1.1);
  }

  public bind(model: RiggedVehicleModel): void {
    if (this.modelRef === model) return;
    this.restore();
    this.modelRef = model;
    this.bodySnapshots = (model.bodyPaintMaterials ?? []).map((mat) => ({
      mat,
      color: mat.color.clone(),
      emissive: mat.emissive.clone(),
      emissiveIntensity: mat.emissiveIntensity,
    }));
    this.accentSnapshots = (model.accentEmissiveMaterials ?? []).map((mat) => ({
      mat,
      color: mat.color.clone(),
      emissive: mat.emissive.clone(),
      emissiveIntensity: mat.emissiveIntensity,
    }));
    if (model.corruptionShell) {
      this.shellBasePos.copy(model.corruptionShell.position);
    }
    this.wasActive = false;
  }

  public update(
    dt: number,
    elapsedTime: number,
    realityBlend: number,
    model: RiggedVehicleModel,
    remoteOverrideIntensity?: number
  ): void {
    this.bind(model);

    if (remoteOverrideIntensity !== undefined) {
      // Remote LAN vehicles mirror exact synchronized glitch burst state
      this.burstIntensity = THREE.MathUtils.clamp(remoteOverrideIntensity, 0, 1);
      this.burstActive = this.burstIntensity > 0.05;
    } else if (realityBlend < 0.08) {
      this.burstActive = false;
      this.burstIntensity = 0;
      this.burstTimer = 0;
      this.cooldownTimer = Math.min(this.cooldownTimer, 0.9);
    } else if (this.burstTimer > 0) {
      this.burstTimer -= dt;
      const norm = this.burstDuration > 0 ? THREE.MathUtils.clamp(this.burstTimer / this.burstDuration, 0, 1) : 0;
      // Sharp attack/decay envelope with high-frequency digital flicker
      const flicker = Math.sin(elapsedTime * 68 + this.phaseSeed) > -0.35 ? 1.0 : 0.35;
      this.burstIntensity = Math.min(1, norm * 1.35) * realityBlend * flicker;
      this.burstActive = this.burstTimer > 0;
      if (this.burstTimer <= 0) {
        const minCd = THREE.MathUtils.lerp(2.4, 0.72, realityBlend);
        const maxCd = THREE.MathUtils.lerp(4.2, 2.05, realityBlend);
        this.cooldownTimer = minCd + Math.abs(Math.sin(elapsedTime * 11.3 + this.phaseSeed)) * (maxCd - minCd);
      }
    } else {
      this.cooldownTimer -= dt;
      this.burstActive = false;
      this.burstIntensity = 0;
      if (this.cooldownTimer <= 0) {
        this.burstDuration = 0.14 + Math.abs(Math.cos(elapsedTime * 7.7 + this.phaseSeed)) * 0.22;
        this.burstTimer = this.burstDuration;
        this.burstActive = true;
        this.burstIntensity = realityBlend;
      }
    }

    if (this.burstIntensity > 0.04) {
      const k = this.burstIntensity;
      const isCrimson = Math.sin(elapsedTime * 34 + this.phaseSeed * 2.1) > 0.42;
      const targetColor = isCrimson ? _glitchCrimson : _glitchEmerald;

      for (let i = 0; i < this.bodySnapshots.length; i++) {
        const s = this.bodySnapshots[i];
        s.mat.color.copy(s.color).lerp(_glitchVoid, k * 0.65);
        s.mat.emissive.copy(s.emissive).lerp(targetColor, k * 0.85);
        s.mat.emissiveIntensity = THREE.MathUtils.lerp(s.emissiveIntensity, 1.35, k);
      }

      for (let i = 0; i < this.accentSnapshots.length; i++) {
        const s = this.accentSnapshots[i];
        s.mat.emissive.copy(s.emissive).lerp(targetColor, k);
        s.mat.emissiveIntensity = s.emissiveIntensity + k * 1.45;
      }

      if (model.corruptionShell) {
        model.corruptionShell.visible = true;
        const shellMat = model.corruptionShell.material as THREE.MeshBasicMaterial;
        shellMat.color.copy(targetColor);
        shellMat.opacity = Math.min(0.68, k * 0.62);
        const jitterX = Math.sin(elapsedTime * 97 + this.phaseSeed) * 0.065 * k;
        const jitterY = Math.cos(elapsedTime * 83 + this.phaseSeed) * 0.025 * k;
        const jitterZ = Math.sin(elapsedTime * 71 - this.phaseSeed) * 0.045 * k;
        model.corruptionShell.position.set(
          this.shellBasePos.x + jitterX,
          this.shellBasePos.y + jitterY,
          this.shellBasePos.z + jitterZ
        );
      }
      this.wasActive = true;
    } else if (this.wasActive) {
      this.restore();
    }
  }

  public restore(): void {
    for (let i = 0; i < this.bodySnapshots.length; i++) {
      const s = this.bodySnapshots[i];
      s.mat.color.copy(s.color);
      s.mat.emissive.copy(s.emissive);
      s.mat.emissiveIntensity = s.emissiveIntensity;
    }
    for (let i = 0; i < this.accentSnapshots.length; i++) {
      const s = this.accentSnapshots[i];
      s.mat.color.copy(s.color);
      s.mat.emissive.copy(s.emissive);
      s.mat.emissiveIntensity = s.emissiveIntensity;
    }
    if (this.modelRef?.corruptionShell) {
      this.modelRef.corruptionShell.visible = false;
      this.modelRef.corruptionShell.position.copy(this.shellBasePos);
      const shellMat = this.modelRef.corruptionShell.material as THREE.MeshBasicMaterial;
      shellMat.opacity = 0;
    }
    this.wasActive = false;
    this.burstActive = false;
    this.burstIntensity = 0;
  }
}
