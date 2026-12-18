import * as THREE from 'three';
import { BotDifficulty } from '../types/game';
import { UnifiedVehicleInput } from '../types/controls';
import { TrackSystem } from './TrackSystem';
import { VehiclePhysics } from './VehiclePhysics';

export interface BotNeighborInfo {
  frameIndex: number;
  lateralOffset: number;
  speed: number;
}

const _targetPoint = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();

/**
 * AI driver controller with curvature-based braking, lane selection,
 * Corrupt obstacle avoidance, traffic overtaking, and off-track recovery.
 */
export class BotController {
  private readonly baseLaneOffset: number;
  private readonly paceFactor: number;
  private readonly reactionSpeed: number;

  private activeLaneOffset: number;
  private stuckTimer = 0;

  constructor(slotSeed: number, difficulty: BotDifficulty) {
    // Spread preferred racing lines across track width
    const lanePattern = [-2.8, 2.6, -1.2, 1.4, 0.0];
    this.baseLaneOffset = lanePattern[slotSeed % lanePattern.length];
    this.activeLaneOffset = this.baseLaneOffset;

    const diffBase = difficulty === 'easy' ? 0.81 : difficulty === 'hard' ? 1.02 : 0.91;
    const personalityVariance = ((slotSeed % 5) - 2) * 0.022;
    this.paceFactor = diffBase + personalityVariance;
    this.reactionSpeed = difficulty === 'hard' ? 6.0 : difficulty === 'easy' ? 3.2 : 4.5;
  }

  public reset(): void {
    this.activeLaneOffset = this.baseLaneOffset;
    this.stuckTimer = 0;
  }

  public computeInput(
    dt: number,
    vehicle: VehiclePhysics,
    track: TrackSystem,
    nearestFrameIndex: number,
    lateralOffset: number,
    realityBlend: number,
    neighbors: BotNeighborInfo[]
  ): UnifiedVehicleInput {
    const N = track.frames.length;
    const roadHalf = track.definition.roadWidth * 0.5 - 2.3;

    // 1. Stuck / wrong-way recovery
    if (Math.abs(vehicle.forwardSpeed) < 3.0) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 2.2) {
        vehicle.resetAtFrame(track.frames[nearestFrameIndex], THREE.MathUtils.clamp(lateralOffset, -roadHalf, roadHalf));
        vehicle.forwardSpeed = 12;
        this.stuckTimer = 0;
      }
    } else {
      this.stuckTimer = 0;
    }

    // 2. Measure upcoming curvature at 14, 28, 44 frames ahead for braking
    const fNow = track.frames[nearestFrameIndex];
    const fNear = track.frames[(nearestFrameIndex + 14) % N];
    const fMid = track.frames[(nearestFrameIndex + 28) % N];
    const fFar = track.frames[(nearestFrameIndex + 44) % N];

    const dotNear = THREE.MathUtils.clamp(fNow.tangent.dot(fNear.tangent), -1, 1);
    const dotMid = THREE.MathUtils.clamp(fNow.tangent.dot(fMid.tangent), -1, 1);
    const dotFar = THREE.MathUtils.clamp(fNow.tangent.dot(fFar.tangent), -1, 1);
    const turnSharpness = Math.max(1 - dotNear, (1 - dotMid) * 0.85, (1 - dotFar) * 0.65);

    // 3. Lane planning: base lane + traffic overtake + Corrupt obstacle avoidance
    let desiredLane = this.baseLaneOffset;

    // Avoid Corrupt glitch pylons ahead when realityBlend > 0.25
    if (realityBlend > 0.25) {
      for (let i = 0; i < track.corruptObstacles.length; i++) {
        const obs = track.corruptObstacles[i];
        const aheadFrames = (obs.frameIndex - nearestFrameIndex + N) % N;
        if (aheadFrames > 0 && aheadFrames <= 34) {
          if (Math.abs(desiredLane - obs.lateralOffset) < obs.halfWidth + 2.4) {
            desiredLane = obs.lateralOffset > 0 ? -roadHalf * 0.65 : roadHalf * 0.65;
          }
          break;
        }
      }
    }

    // Overtake slower cars directly ahead within 18 frames (~55m)
    for (let i = 0; i < neighbors.length; i++) {
      const other = neighbors[i];
      const aheadFrames = (other.frameIndex - nearestFrameIndex + N) % N;
      if (aheadFrames > 0 && aheadFrames <= 18) {
        if (Math.abs(other.lateralOffset - desiredLane) < 3.0) {
          desiredLane = other.lateralOffset >= 0 ? -roadHalf * 0.72 : roadHalf * 0.72;
          break;
        }
      }
    }

    desiredLane = THREE.MathUtils.clamp(desiredLane, -roadHalf, roadHalf);
    this.activeLaneOffset = THREE.MathUtils.damp(
      this.activeLaneOffset,
      desiredLane,
      this.reactionSpeed,
      dt
    );

    // 4. Steer toward lookahead point (scales with speed for smooth high-speed stability)
    const lookFrames = Math.round(8 + vehicle.speedNormalized * 10);
    const targetFrame = track.frames[(nearestFrameIndex + lookFrames) % N];
    _targetPoint
      .copy(targetFrame.position)
      .addScaledVector(targetFrame.right, this.activeLaneOffset);

    _toTarget.subVectors(_targetPoint, vehicle.position);
    _forward.set(Math.sin(vehicle.heading), 0, Math.cos(vehicle.heading));
    _right.set(Math.cos(vehicle.heading), 0, -Math.sin(vehicle.heading));

    const fwdProj = _toTarget.dot(_forward);
    const rightProj = _toTarget.dot(_right);
    const angleErr = Math.atan2(rightProj, Math.max(2, fwdProj));

    // Unified steer: -1 = left (+rightProj in Three.js? Wait: _right points left? Let's verify: cross(up, tan) points LEFT when tan=+Z -> right=(+1,0,0), heading=0 -> _right=(1,0,0)=+X=LEFT!)
    // Let's verify VehiclePhysics line 75: rawSteer = -input.steer; heading += yawRate * dt.
    // If target is to LEFT (+_right = +X), heading must INCREASE (+yaw), so rawSteer > 0 => input.steer < 0!
    // Therefore input.steer = -angleErr * gain!
    const steer = THREE.MathUtils.clamp(-angleErr * 2.15, -1, 1);

    // 5. Speed & cornering throttle/brake calculation
    const maxSpeed = vehicle.spec.physics.maxSpeed * this.paceFactor;
    const cornerSpeed = maxSpeed * THREE.MathUtils.clamp(1.04 - turnSharpness * 1.45, 0.42, 1.0);
    const speedErr = cornerSpeed - vehicle.forwardSpeed;

    let throttle = 0;
    let brake = 0;
    if (speedErr > 1.5) {
      throttle = THREE.MathUtils.clamp(speedErr / 12 + 0.35, 0.3, 1);
    } else if (speedErr < -4.5) {
      brake = THREE.MathUtils.clamp((-speedErr - 4.0) / 18, 0.15, 0.85);
    } else {
      throttle = 0.45;
    }

    const drift = turnSharpness > 0.38 && vehicle.forwardSpeed > 32 && Math.abs(steer) > 0.45;

    return {
      throttle,
      brake,
      steer,
      drift,
      handbrake: false,
    };
  }
}
