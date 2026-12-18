import * as THREE from 'three';
import type { ProceduralTexturePack } from '../assets3d/ProceduralMaterials';

interface SparkParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface SprayParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  startScale: number;
  rotZ: number;
  heading: number;
}

const _dummy = new THREE.Object3D();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _vel = new THREE.Vector3();

/**
 * Zero-GC InstancedMesh particle manager for atmospheric two-layer rain,
 * wet rear-tire spray plumes, high-speed peripheral slipstream streaks,
 * and drift/wall-scrape sparks.
 */
export class ParticleSystem {
  public readonly group = new THREE.Group();

  private readonly rainCount = 320;
  private readonly rainMesh: THREE.InstancedMesh;
  private readonly rainPositions: Float32Array;
  private readonly rainSpeeds: Float32Array;

  private readonly streakCount = 56;
  private readonly streakMesh: THREE.InstancedMesh;
  private readonly streakMat: THREE.MeshBasicMaterial;
  private readonly streakOffsets: Float32Array;

  private readonly sprayCount = 36;
  private readonly sprayMesh: THREE.InstancedMesh;
  private readonly sprayMat: THREE.MeshBasicMaterial;
  private readonly sprays: SprayParticle[] = [];
  private sprayCursor = 0;
  private sprayEmitAccum = 0;

  private readonly sparkCount = 96;
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparks: SparkParticle[] = [];
  private sparkCursor = 0;

  private activeRainCount = 320;
  private activeSprayCount = 36;

  constructor(textures?: ProceduralTexturePack) {
    this.group.name = 'particle_system';

    // 1. Atmospheric rain streaks (near/far depth distribution)
    const rainGeo = new THREE.BoxGeometry(0.022, 1.55, 0.022);
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xb2cfe0,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, this.rainCount);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.userData.skipGtao = true;

    this.rainPositions = new Float32Array(this.rainCount * 3);
    this.rainSpeeds = new Float32Array(this.rainCount);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 76;
      this.rainPositions[i * 3 + 1] = Math.random() * 30;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 76;
      this.rainSpeeds[i] = 30 + Math.random() * 16;
    }
    this.group.add(this.rainMesh);

    // 2. High-speed peripheral slipstream lines (active above ~45% top speed)
    const streakGeo = new THREE.BoxGeometry(0.025, 0.025, 3.8);
    this.streakMat = new THREE.MeshBasicMaterial({
      color: 0xd8f3ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.streakMesh = new THREE.InstancedMesh(streakGeo, this.streakMat, this.streakCount);
    this.streakMesh.frustumCulled = false;
    this.streakMesh.userData.skipGtao = true;

    this.streakOffsets = new Float32Array(this.streakCount * 3);
    for (let i = 0; i < this.streakCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      this.streakOffsets[i * 3] = side * (3.2 + Math.random() * 5.8); // lateral outside center corridor
      this.streakOffsets[i * 3 + 1] = 0.5 + Math.random() * 3.6;
      this.streakOffsets[i * 3 + 2] = (Math.random() - 0.5) * 34;
    }
    this.group.add(this.streakMesh);

    // 3. Wet rear-tire aerodynamic spray plumes (NormalBlending, soft radial texture)
    const sprayGeo = new THREE.PlaneGeometry(1.15, 0.85);
    this.sprayMat = new THREE.MeshBasicMaterial({
      color: 0xcbe0f5,
      map: textures?.sprayMap ?? null,
      transparent: true,
      opacity: 0.30,
      blending: THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.sprayMesh = new THREE.InstancedMesh(sprayGeo, this.sprayMat, this.sprayCount);
    this.sprayMesh.frustumCulled = false;
    this.sprayMesh.visible = false;
    this.sprayMesh.userData.skipGtao = true;

    for (let i = 0; i < this.sprayCount; i++) {
      this.sprays.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.38,
        startScale: 1,
        rotZ: 0,
        heading: 0,
      });
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.sprayMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.sprayMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.sprayMesh);

    // 4. Sparks / Glitch motes pool
    const sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.38);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0x00ff9d,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, this.sparkCount);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.userData.skipGtao = true;

    for (let i = 0; i < this.sparkCount; i++) {
      this.sparks.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.4,
      });
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.sparkMesh);
  }

  private emitSpray(
    origin: THREE.Vector3,
    velocity: THREE.Vector3,
    heading: number,
    startScale: number,
    maxLife: number
  ): void {
    const p = this.sprays[this.sprayCursor];
    this.sprayCursor = (this.sprayCursor + 1) % this.activeSprayCount;
    p.active = true;
    p.pos.copy(origin);
    p.vel.copy(velocity);
    p.life = maxLife;
    p.maxLife = maxLife;
    p.startScale = startScale;
    p.rotZ = (Math.random() - 0.5) * 0.9;
    p.heading = heading;
  }

  public emitSpark(origin: THREE.Vector3, velocity: THREE.Vector3, maxLife = 0.36): void {
    const s = this.sparks[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % this.sparkCount;
    s.active = true;
    s.pos.copy(origin);
    s.vel.copy(velocity);
    s.life = maxLife;
    s.maxLife = maxLife;
  }

  public reset(): void {
    for (let i = 0; i < this.sparkCount; i++) {
      this.sparks[i].active = false;
      this.sparks[i].life = 0;
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.sprayCount; i++) {
      this.sprays[i].active = false;
      this.sprays[i].life = 0;
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.sprayMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.sprayMesh.instanceMatrix.needsUpdate = true;
    this.sprayMesh.visible = false;
    this.sprayEmitAccum = 0;

    this.streakMat.opacity = 0;
    this.streakMesh.visible = false;
  }

  public setDensity(scale: number): void {
    const clamped = THREE.MathUtils.clamp(scale, 0.25, 1);
    this.activeRainCount = Math.max(40, Math.floor(this.rainCount * clamped));
    this.rainMesh.count = this.activeRainCount;
    this.streakMesh.count = Math.max(16, Math.floor(this.streakCount * clamped));
    this.activeSprayCount = Math.max(10, Math.floor(this.sprayCount * clamped));
    this.sprayMesh.count = this.activeSprayCount;
    if (this.sprayCursor >= this.activeSprayCount) {
      this.sprayCursor = 0;
    }
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    carHeading: number,
    speedNormalized: number,
    driftIntensity: number,
    wallHitIntensity: number
  ): void {
    _forward.set(Math.sin(carHeading), 0, Math.cos(carHeading));
    _right.set(Math.cos(carHeading), 0, -Math.sin(carHeading));

    // Update rain around vehicle volume
    for (let i = 0; i < this.activeRainCount; i++) {
      const idx = i * 3;
      this.rainPositions[idx + 1] -= this.rainSpeeds[i] * dt;
      if (this.rainPositions[idx + 1] < -4) {
        this.rainPositions[idx] = (Math.random() - 0.5) * 76;
        this.rainPositions[idx + 1] = 25 + Math.random() * 9;
        this.rainPositions[idx + 2] = (Math.random() - 0.5) * 76;
      }

      _dummy.position.set(
        carPos.x + this.rainPositions[idx],
        carPos.y + this.rainPositions[idx + 1],
        carPos.z + this.rainPositions[idx + 2]
      );
      _dummy.rotation.set(0.16 * speedNormalized, 0, -0.06);
      _dummy.scale.set(1, 1 + speedNormalized * 0.85, 1);
      _dummy.updateMatrix();
      this.rainMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.rainMesh.instanceMatrix.needsUpdate = true;

    // Update peripheral high-speed slipstream streaks
    const streakIntensity = THREE.MathUtils.clamp((speedNormalized - 0.44) / 0.56, 0, 1);
    this.streakMesh.visible = streakIntensity > 0.02;
    if (this.streakMesh.visible) {
      this.streakMat.opacity = streakIntensity * 0.28;
      const streakVel = (26 + speedNormalized * 58) * dt;
      for (let i = 0; i < this.streakCount; i++) {
        const idx = i * 3;
        this.streakOffsets[idx + 2] -= streakVel;
        if (this.streakOffsets[idx + 2] < -14) {
          this.streakOffsets[idx + 2] = 18 + Math.random() * 14;
        }
        const lat = this.streakOffsets[idx];
        const h = this.streakOffsets[idx + 1];
        const fwd = this.streakOffsets[idx + 2];

        _dummy.position
          .copy(carPos)
          .addScaledVector(_right, lat)
          .addScaledVector(_forward, fwd);
        _dummy.position.y += h;
        _dummy.rotation.set(0, carHeading, 0);
        _dummy.scale.set(1, 1, 0.5 + streakIntensity * 1.1);
        _dummy.updateMatrix();
        this.streakMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.streakMesh.instanceMatrix.needsUpdate = true;
    }

    // Wet rear-tire spray plumes when rolling quickly over damp asphalt
    if (speedNormalized > 0.28) {
      const rate = 22 + speedNormalized * 24;
      this.sprayEmitAccum += dt * rate;
      const scaleMul = 0.72 + speedNormalized * 0.75 + driftIntensity * 0.35;
      while (this.sprayEmitAccum >= 1) {
        this.sprayEmitAccum -= 1;
        for (const side of [-0.94, 0.94]) {
          _origin
            .copy(carPos)
            .addScaledVector(_forward, -1.52 - Math.random() * 0.25)
            .addScaledVector(_right, side + (Math.random() - 0.5) * 0.16);
          _origin.y += 0.22 + Math.random() * 0.12;
          _vel
            .copy(_forward)
            .multiplyScalar(-(4.5 + speedNormalized * 6.5))
            .addScaledVector(_right, side * (0.9 + Math.random() * 1.2));
          _vel.y = 0.95 + speedNormalized * 1.35 + Math.random() * 0.65;
          this.emitSpray(
            _origin,
            _vel,
            carHeading + side * 0.12,
            scaleMul * (0.85 + Math.random() * 0.35),
            0.3 + speedNormalized * 0.16
          );
        }
      }
    }

    let anySprayActive = false;
    this.sprayMat.opacity = 0.18 + speedNormalized * 0.16;
    for (let i = 0; i < this.activeSprayCount; i++) {
      const p = this.sprays[i];
      if (!p.active) continue;

      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.sprayMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      anySprayActive = true;
      p.vel.y -= 1.8 * dt;
      p.pos.addScaledVector(p.vel, dt);
      const lifeRatio = p.life / p.maxLife;
      const age = 1 - lifeRatio;
      const envelope = Math.sin(lifeRatio * Math.PI);
      const currentScale = p.startScale * (0.65 + age * 1.2) * Math.max(0.15, envelope);

      _dummy.position.copy(p.pos);
      _dummy.rotation.set(-0.24, p.heading, p.rotZ + age * 0.35);
      _dummy.scale.set(currentScale * 1.12, currentScale * 0.88, 1);
      _dummy.updateMatrix();
      this.sprayMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.sprayMesh.visible = anySprayActive;
    if (anySprayActive) {
      this.sprayMesh.instanceMatrix.needsUpdate = true;
    }

    // Emit drift / thruster / impact sparks (zero-GC preallocated vectors)
    if (driftIntensity > 0.28) {
      for (const side of [-0.95, 0.95]) {
        _origin
          .copy(carPos)
          .addScaledVector(_forward, -1.42)
          .addScaledVector(_right, side);
        _origin.y += 0.14;
        _vel
          .copy(_forward)
          .multiplyScalar(-4 - Math.random() * 4)
          .addScaledVector(_right, (Math.random() - 0.5) * 5);
        _vel.y = 1.8 + Math.random() * 2.5;
        this.emitSpark(_origin, _vel, 0.28);
      }
    }

    if (wallHitIntensity > 0.15) {
      const burst = Math.ceil(wallHitIntensity * 8);
      for (let b = 0; b < burst; b++) {
        _origin.copy(carPos);
        _origin.y += 0.45;
        _vel.set(
          (Math.random() - 0.5) * 14,
          2 + Math.random() * 6,
          (Math.random() - 0.5) * 14
        );
        this.emitSpark(_origin, _vel, 0.42);
      }
    }

    // Update spark pool
    for (let i = 0; i < this.sparkCount; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;

      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }

      s.vel.y -= 14 * dt;
      s.pos.addScaledVector(s.vel, dt);
      const lifeRatio = s.life / s.maxLife;
      _dummy.position.copy(s.pos);
      _dummy.rotation.set(s.vel.y * 0.1, Math.atan2(s.vel.x, s.vel.z), 0);
      _dummy.scale.setScalar(lifeRatio);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
  }
}
