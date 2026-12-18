import * as THREE from 'three';
import { CameraMode, ShowcaseCameraAngle } from '../types/game';

export type CameraStageRole = 'menu' | 'countdown' | 'race' | 'finished';

const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

export class CameraSystem {
  public readonly camera: THREE.PerspectiveCamera;
  public mode: CameraMode = 'chase';
  public showcaseAngle: ShowcaseCameraAngle = 'orbit';

  private currentPos = new THREE.Vector3(0, 4, -10);
  private currentLook = new THREE.Vector3(0, 1, 5);
  private currentFov = 62;
  private currentRoll = 0;
  private shakeMagnitude = 0;
  private orbitAngle = 0.68;
  private initialized = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.2, 680);
  }

  public setShowcaseAngle(angle: ShowcaseCameraAngle): void {
    this.showcaseAngle = angle;
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public cycleMode(): CameraMode {
    const order: CameraMode[] = ['chase', 'hood', 'orbit'];
    const next = order[(order.indexOf(this.mode) + 1) % order.length];
    this.mode = next;
    return next;
  }

  public addImpactShake(amount: number): void {
    this.shakeMagnitude = Math.min(0.65, this.shakeMagnitude + amount);
  }

  public snapToVehicle(carPos: THREE.Vector3, carQuat: THREE.Quaternion): void {
    _forward.set(0, 0, 1).applyQuaternion(carQuat).normalize();
    this.currentPos.copy(carPos).addScaledVector(_forward, -7.2);
    this.currentPos.y += 2.65;
    this.currentLook.copy(carPos).addScaledVector(_forward, 8);
    this.currentLook.y += 1.0;
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
    this.initialized = true;
  }

  public snapToShowcase(carPos: THREE.Vector3): void {
    this.orbitAngle = 0.72;
    this.currentPos.set(
      carPos.x + Math.sin(this.orbitAngle) * 6.0,
      carPos.y + 1.9,
      carPos.z + Math.cos(this.orbitAngle) * 6.0
    );
    this.currentLook.set(carPos.x, carPos.y + 0.9, carPos.z);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
    this.initialized = true;
  }

  public update(
    dt: number,
    carPos: THREE.Vector3,
    carQuat: THREE.Quaternion,
    speedNormalized: number,
    steerInput: number,
    role: CameraStageRole,
    countdownProgress = 0
  ): void {
    if (!this.initialized) {
      this.snapToVehicle(carPos, carQuat);
    }

    _forward.set(0, 0, 1).applyQuaternion(carQuat).normalize();
    _right.set(1, 0, 0).applyQuaternion(carQuat).normalize();

    if (role === 'menu' || role === 'finished' || this.mode === 'orbit') {
      let targetFov = role === 'menu' ? 50 : 55;

      if (role === 'menu' && this.showcaseAngle !== 'orbit') {
        if (this.showcaseAngle === 'front_3_4') {
          _desiredPos
            .copy(carPos)
            .addScaledVector(_forward, 4.9)
            .addScaledVector(_right, 3.1)
            .addScaledVector(_up, 1.42);
          _desiredLook.copy(carPos).addScaledVector(_up, 0.72);
          targetFov = 46;
        } else if (this.showcaseAngle === 'rear_3_4') {
          _desiredPos
            .copy(carPos)
            .addScaledVector(_forward, -5.2)
            .addScaledVector(_right, -2.9)
            .addScaledVector(_up, 1.65);
          _desiredLook.copy(carPos).addScaledVector(_up, 0.78);
          targetFov = 48;
        } else if (this.showcaseAngle === 'low_side') {
          _desiredPos
            .copy(carPos)
            .addScaledVector(_right, 5.2)
            .addScaledVector(_forward, 0.5)
            .addScaledVector(_up, 0.88);
          _desiredLook.copy(carPos).addScaledVector(_up, 0.68);
          targetFov = 44;
        } else {
          // 'asphalt_vista' — wide elevated view showcasing wet asphalt reflections, headlights & gothic architecture
          _desiredPos
            .copy(carPos)
            .addScaledVector(_forward, -12.5)
            .addScaledVector(_right, 2.2)
            .addScaledVector(_up, 4.8);
          _desiredLook
            .copy(carPos)
            .addScaledVector(_forward, 28)
            .addScaledVector(_up, 2.4);
          targetFov = 58;
        }
      } else {
        const orbitSpeed = role === 'menu' ? 0.22 : role === 'finished' ? 0.55 : 0.45;
        this.orbitAngle += dt * orbitSpeed;
        const radius = role === 'menu' ? 5.95 : role === 'finished' ? 6.6 : 7.0;
        const height = role === 'menu' ? 1.85 : role === 'finished' ? 2.35 : 2.6;

        _desiredPos.set(
          carPos.x + Math.sin(this.orbitAngle) * radius,
          carPos.y + height,
          carPos.z + Math.cos(this.orbitAngle) * radius
        );
        _desiredLook.set(carPos.x, carPos.y + 0.9, carPos.z);
      }

      const dampFactor = 1 - Math.exp(-6.5 * dt);
      this.currentPos.lerp(_desiredPos, dampFactor);
      this.currentLook.lerp(_desiredLook, dampFactor);

      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 6, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();

      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    if (role === 'countdown') {
      // Sweep from dramatic side/rear angle smoothly into race chase cam as countdown finishes
      const sweepOffset = (1 - countdownProgress) * 3.8;
      _desiredPos
        .copy(carPos)
        .addScaledVector(_forward, -7.2 + (1 - countdownProgress) * 1.4)
        .addScaledVector(_right, sweepOffset)
        .addScaledVector(_up, 2.55);
      _desiredLook
        .copy(carPos)
        .addScaledVector(_forward, 9.0)
        .addScaledVector(_up, 1.05);

      const dampFactor = 1 - Math.exp(-6.5 * dt);
      this.currentPos.lerp(_desiredPos, dampFactor);
      this.currentLook.lerp(_desiredLook, dampFactor);
      this.currentFov = THREE.MathUtils.damp(this.currentFov, 60, 6, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    if (this.mode === 'hood') {
      _desiredPos
        .copy(carPos)
        .addScaledVector(_forward, 0.85)
        .addScaledVector(_up, 1.18);
      _desiredLook
        .copy(carPos)
        .addScaledVector(_forward, 26)
        .addScaledVector(_up, 1.0);

      const posDamp = 1 - Math.exp(-24 * dt);
      const lookDamp = 1 - Math.exp(-20 * dt);
      this.currentPos.lerp(_desiredPos, posDamp);
      this.currentLook.lerp(_desiredLook, lookDamp);

      const targetFov = 68 + speedNormalized * 16;
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 6, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    } else {
      const distBack = 6.3 + speedNormalized * 1.45;
      const heightUp = 2.15 + speedNormalized * 0.12;
      const sideOffset = -steerInput * 0.68 * speedNormalized;

      _desiredPos
        .copy(carPos)
        .addScaledVector(_forward, -distBack)
        .addScaledVector(_right, sideOffset)
        .addScaledVector(_up, heightUp);

      _desiredLook
        .copy(carPos)
        .addScaledVector(_forward, 9.5 + speedNormalized * 6.0)
        .addScaledVector(_right, steerInput * 1.1 * speedNormalized)
        .addScaledVector(_up, 0.98);

      const posDamp = 1 - Math.exp(-12.5 * dt);
      const lookDamp = 1 - Math.exp(-15 * dt);
      this.currentPos.lerp(_desiredPos, posDamp);
      this.currentLook.lerp(_desiredLook, lookDamp);

      const targetFov = 60 + speedNormalized * 20;
      this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 5.5, dt);
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.shakeMagnitude = THREE.MathUtils.damp(this.shakeMagnitude, 0, 10, dt);
    this.camera.position.copy(this.currentPos);
    if (this.shakeMagnitude > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeMagnitude;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeMagnitude * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * this.shakeMagnitude;
    }

    this.camera.lookAt(this.currentLook);

    const targetRoll = -steerInput * 0.038 * speedNormalized;
    this.currentRoll = THREE.MathUtils.damp(this.currentRoll, targetRoll, 8, dt);
    this.camera.rotateZ(this.currentRoll);
  }
}
