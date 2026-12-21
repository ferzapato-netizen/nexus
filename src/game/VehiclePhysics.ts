import * as THREE from 'three';
import { VehicleSpec } from '../types/game';
import { UnifiedVehicleInput } from '../types/controls';
import { RiggedVehicleModel } from '../assets3d/ModelLoader';
import { TrackFrame, TrackSurfaceSample } from './TrackSystem';

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _rotMatrix = new THREE.Matrix4();
const _worldUp = new THREE.Vector3(0, 1, 0);

export class VehiclePhysics {
  public readonly spec: VehicleSpec;
  public readonly position = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3(); // world XZ velocity
  public readonly quaternion = new THREE.Quaternion();

  public heading = 0; // radians, 0 = +Z
  public forwardSpeed = 0;
  public lateralSpeed = 0;
  public speedKmh = 0;
  public speedNormalized = 0;
  public rpmNormalized = 0.18;
  public gear = 1;
  public steerAngle = 0;
  public steerInputSmoothed = 0;
  public isDrifting = false;
  public driftIntensity = 0;

  private chassisPitch = 0;
  private chassisRoll = 0;
  private chassisHeave = 0;
  private wheelSpinAngle = 0;
  private driftExitCharge = 0;
  private lastGroundNormal = new THREE.Vector3(0, 1, 0);

  constructor(spec: VehicleSpec) {
    this.spec = spec;
  }

  public resetAtFrame(frame: TrackFrame, lateralOffset = 0): void {
    this.position.copy(frame.position).addScaledVector(frame.right, lateralOffset);
    this.position.y = frame.position.y + 0.02;
    this.velocity.set(0, 0, 0);
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.speedKmh = 0;
    this.speedNormalized = 0;
    this.rpmNormalized = 0.18;
    this.gear = 1;
    this.steerAngle = 0;
    this.steerInputSmoothed = 0;
    this.isDrifting = false;
    this.driftIntensity = 0;
    this.driftExitCharge = 0;
    this.chassisPitch = 0;
    this.chassisRoll = 0;
    this.chassisHeave = 0;
    this.heading = Math.atan2(frame.tangent.x, frame.tangent.z);
    this.lastGroundNormal.copy(frame.up);
    this.syncQuaternion(frame.up, 1);
  }

  public update(
    dt: number,
    input: UnifiedVehicleInput,
    trackSurface: TrackFrame | TrackSurfaceSample,
    model: RiggedVehicleModel
  ): void {
    const p = this.spec.physics;

    const throttle = THREE.MathUtils.clamp(input.throttle, 0, 1);
    const brakeOrReverse = THREE.MathUtils.clamp(input.brake, 0, 1);
    // Unified steer uses -1 = left, +1 = right; Three.js heading +yaw turns left
    const rawSteer = THREE.MathUtils.clamp(-input.steer, -1, 1);

    // Smooth steering responsiveness
    this.steerInputSmoothed = THREE.MathUtils.damp(this.steerInputSmoothed, rawSteer, 11.5, dt);
    this.steerAngle = this.steerInputSmoothed * p.maxSteerAngle;

    // Basis vectors in horizontal plane
    _forward.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    _right.set(Math.cos(this.heading), 0, -Math.sin(this.heading));

    this.forwardSpeed = this.velocity.dot(_forward);
    this.lateralSpeed = this.velocity.dot(_right);

    // --- Longitudinal Acceleration, Braking & Reverse ---
    let accelForce = 0;
    if (throttle > 0.01) {
      // Torque curve: stronger launch at mid-low speeds, tapers cleanly to maxSpeed
      const ratio = Math.max(0, this.forwardSpeed) / p.maxSpeed;
      const torqueScale = 1.0 - 0.40 * Math.pow(ratio, 1.8);
      accelForce += p.acceleration * throttle * torqueScale;
    }

    if (brakeOrReverse > 0.01) {
      if (this.forwardSpeed > 1.5) {
        accelForce -= p.braking * brakeOrReverse;
      } else {
        accelForce -= p.acceleration * 0.55 * brakeOrReverse;
      }
    }

    if (input.handbrake && Math.abs(this.forwardSpeed) > 1.0) {
      accelForce -= Math.sign(this.forwardSpeed) * p.braking * 0.58;
    }

    // Engine braking & aerodynamic drag
    const dragForce = this.forwardSpeed * Math.abs(this.forwardSpeed) * p.drag + this.forwardSpeed * 0.14;
    this.forwardSpeed += (accelForce - dragForce) * dt;
    this.forwardSpeed = THREE.MathUtils.clamp(this.forwardSpeed, -p.reverseSpeed, p.maxSpeed * 1.08);

    // --- Drift Mechanics ---
    const absForward = Math.abs(this.forwardSpeed);
    const wantsDrift =
      (input.drift || input.handbrake) &&
      this.forwardSpeed > 15 &&
      Math.abs(this.steerInputSmoothed) > 0.12;
    const wasDrifting = this.isDrifting;
    this.isDrifting = wantsDrift || (Math.abs(this.lateralSpeed) > 6.5 && this.forwardSpeed > 18);

    if (wantsDrift) {
      this.driftExitCharge = Math.min(1.0, this.driftExitCharge + dt * 0.8);
    } else if (wasDrifting && !this.isDrifting && this.driftExitCharge > 0.32 && throttle > 0) {
      // Satisfying drift-exit turbo surge
      this.forwardSpeed = Math.min(p.maxSpeed * 1.05, this.forwardSpeed + 7.2 * this.driftExitCharge);
      this.driftExitCharge = 0;
    } else {
      this.driftExitCharge = Math.max(0, this.driftExitCharge - dt * 1.4);
    }

    // --- Steering & Yaw ---
    const speedFactor = THREE.MathUtils.clamp(absForward / 14, 0, 1);
    const highSpeedSteerDamp = THREE.MathUtils.lerp(1.0, 0.72, absForward / p.maxSpeed);
    const driftYawBoost = this.isDrifting ? 1.4 : 1.0;
    const reverseSign = this.forwardSpeed >= -0.2 ? 1 : -1;

    const yawRate =
      this.steerInputSmoothed * p.steeringSpeed * speedFactor * highSpeedSteerDamp * driftYawBoost * reverseSign;
    this.heading += yawRate * dt;

    // Recompute basis after heading update
    _forward.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    _right.set(Math.cos(this.heading), 0, -Math.sin(this.heading));

    // Lateral tire grip (lower during drift for controllable powerslides)
    const activeGrip = this.isDrifting ? p.driftGrip : p.grip;
    this.lateralSpeed = THREE.MathUtils.damp(this.lateralSpeed, 0, activeGrip, dt);

    this.driftIntensity = THREE.MathUtils.clamp(
      (Math.abs(this.lateralSpeed) - 2.0) / 14.0 + (wantsDrift ? 0.25 : 0),
      0,
      1
    );

    // Reconstruct world XZ velocity
    this.velocity.copy(_forward).multiplyScalar(this.forwardSpeed).addScaledVector(_right, this.lateralSpeed);

    // Integrate horizontal position
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;

    // Continuous interpolated ground elevation with hard floor clamp so tires NEVER sink on slopes/crests
    const isSample = 'surfaceY' in trackSurface;
    const targetY = (isSample ? trackSurface.surfaceY : trackSurface.position.y) + 0.02;
    const groundNormal = isSample ? trackSurface.surfaceUp : trackSurface.up;
    const prevY = this.position.y;
    this.position.y = THREE.MathUtils.damp(this.position.y, targetY, 26, dt);
    if (this.position.y < targetY) {
      this.position.y = targetY;
    } else if (this.position.y - targetY > 0.65) {
      this.position.y = THREE.MathUtils.damp(this.position.y, targetY, 34, dt);
    }
    const verticalImpulse = THREE.MathUtils.clamp((targetY - prevY) * 0.45, -0.35, 0.35);

    // Align chassis orientation to continuous track surface normal smoothly
    this.syncQuaternion(groundNormal, Math.min(1, dt * 14));

    // Derived speed / gear / RPM telemetry
    const totalSpeed = this.velocity.length();
    this.speedKmh = Math.round(totalSpeed * 3.6);
    this.speedNormalized = THREE.MathUtils.clamp(totalSpeed / p.maxSpeed, 0, 1);

    const gearThresholds = [0, 0.16, 0.34, 0.54, 0.74, 0.90, 1.1];
    let g = 1;
    for (let i = 1; i <= 6; i++) {
      if (this.speedNormalized >= gearThresholds[i - 1]) g = i;
    }
    this.gear = this.forwardSpeed < -0.5 ? 0 : g;

    const gMin = gearThresholds[Math.max(0, this.gear - 1)];
    const gMax = gearThresholds[Math.max(1, this.gear)];
    const inGearRatio = THREE.MathUtils.clamp((this.speedNormalized - gMin) / Math.max(0.05, gMax - gMin), 0, 1);
    const targetRpm = 0.22 + inGearRatio * 0.74 + (throttle > 0 ? 0.04 : 0);
    this.rpmNormalized = THREE.MathUtils.damp(this.rpmNormalized, targetRpm, 10, dt);

    // --- Procedural Suspension, Wheel Spin & Light Animation ---
    const targetPitch = -accelForce * 0.0014 + (brakeOrReverse > 0 && this.forwardSpeed > 2 ? 0.042 : 0);
    const targetRoll = -this.steerInputSmoothed * this.speedNormalized * 0.065 - this.lateralSpeed * 0.004;
    const targetHeave = THREE.MathUtils.clamp(-verticalImpulse * 0.08, -p.suspensionTravel, p.suspensionTravel);

    this.chassisPitch = THREE.MathUtils.damp(this.chassisPitch, targetPitch, 9, dt);
    this.chassisRoll = THREE.MathUtils.damp(this.chassisRoll, targetRoll, 9, dt);
    this.chassisHeave = THREE.MathUtils.damp(this.chassisHeave, targetHeave, 12, dt);

    this.wheelSpinAngle += (this.forwardSpeed * dt) / p.wheelRadius;

    // Apply transforms to 3D rig
    model.root.position.copy(this.position);
    model.root.quaternion.copy(this.quaternion);

    model.chassisGroup.position.y = this.chassisHeave;
    model.chassisGroup.rotation.x = this.chassisPitch;
    model.chassisGroup.rotation.z = this.chassisRoll;

    model.steerKnuckles.fl.rotation.y = this.steerAngle;
    model.steerKnuckles.fr.rotation.y = this.steerAngle;

    model.wheels.fl.rotation.x = this.wheelSpinAngle;
    model.wheels.fr.rotation.x = this.wheelSpinAngle;
    model.wheels.rl.rotation.x = this.wheelSpinAngle;
    model.wheels.rr.rotation.x = this.wheelSpinAngle;

    // Dynamic brake light surge & plasma thruster glow
    const brakeGlow = brakeOrReverse > 0 && this.forwardSpeed > 1 ? 5.2 : 1.7 + throttle * 0.6;
    for (let i = 0; i < model.tailLightMaterials.length; i++) {
      model.tailLightMaterials[i].emissiveIntensity = THREE.MathUtils.damp(
        model.tailLightMaterials[i].emissiveIntensity,
        brakeGlow,
        14,
        dt
      );
    }

    const thrustScale = 0.75 + throttle * 0.6 + this.speedNormalized * 0.75;
    for (let i = 0; i < model.thrusterMeshes.length; i++) {
      model.thrusterMeshes[i].scale.set(1, 1, thrustScale);
    }
  }

  private syncQuaternion(groundNormal: THREE.Vector3, alpha: number): void {
    this.lastGroundNormal.lerp(groundNormal, alpha).normalize();
    _forward.set(Math.sin(this.heading), 0, Math.cos(this.heading));
    // Project forward onto ground plane
    const up = this.lastGroundNormal.lengthSq() > 0.1 ? this.lastGroundNormal : _worldUp;
    _right.crossVectors(up, _forward).normalize();
    _forward.crossVectors(_right, up).normalize();
    _rotMatrix.makeBasis(_right, up, _forward);
    _targetQuat.setFromRotationMatrix(_rotMatrix);
    this.quaternion.slerp(_targetQuat, alpha);
  }
}
