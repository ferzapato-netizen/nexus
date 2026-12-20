import * as THREE from 'three';
import { TrackSystem } from './TrackSystem';
import { VehiclePhysics } from './VehiclePhysics';

export interface CollisionReport {
  wallHitIntensity: number; // 0 if no wall collision, 0..1 on scrape/impact
  hitSide: number; // -1 right, +1 left
  corruptBoostTriggered: boolean;
  lapCompleted: boolean;
  completedLapTimeMs: number | null;
  checkpointAdvanced: boolean;
  wrongWay: boolean;
}

const _carForward = new THREE.Vector3();

export class CollisionSystem {
  public currentCheckpoint = 0;
  public currentLap = 1;
  public lapStartTimeMs = 0;
  public bestLapMs: number | null = null;
  public lastLapMs: number | null = null;
  public totalTimeMs = 0;
  public hasCrossedStartLine = false;

  private lastWallSoundCooldown = 0;
  private corruptHitCooldown = 0;
  private corruptBoostCooldown = 0;

  public resetRace(nowMs = 0, startBehindLine = false): void {
    this.currentCheckpoint = 0;
    this.currentLap = 1;
    this.lapStartTimeMs = nowMs;
    this.bestLapMs = null;
    this.lastLapMs = null;
    this.totalTimeMs = 0;
    this.hasCrossedStartLine = !startBehindLine;
    this.lastWallSoundCooldown = 0;
    this.corruptHitCooldown = 0;
    this.corruptBoostCooldown = 0;
  }

  public getTrackProgress(nearestFrameIndex: number, track: TrackSystem): number {
    const N = track.frames.length;
    const totalCP = track.checkpoints.length;

    // If vehicle is still on the starting grid behind frame 0, progress is 0 (never 98%)
    if (this.currentCheckpoint === 0 && !this.hasCrossedStartLine && nearestFrameIndex > N * 0.65) {
      return 0;
    }

    const rawProgress = nearestFrameIndex / N;
    // Prevent driving backwards from start line from artificially inflating progress past next checkpoint sector
    const maxSectorProgress = (this.currentCheckpoint + 1.2) / totalCP;
    if (this.currentCheckpoint === 0 && rawProgress > 0.5) {
      return 0;
    }
    return THREE.MathUtils.clamp(Math.min(rawProgress, maxSectorProgress), 0, 0.999);
  }

  public update(
    dt: number,
    elapsedMs: number,
    vehicle: VehiclePhysics,
    track: TrackSystem,
    nearestFrameIndex: number,
    lateralOffset: number,
    realityBlend = 0
  ): CollisionReport {
    this.totalTimeMs = elapsedMs;
    this.lastWallSoundCooldown = Math.max(0, this.lastWallSoundCooldown - dt);
    this.corruptHitCooldown = Math.max(0, this.corruptHitCooldown - dt);
    this.corruptBoostCooldown = Math.max(0, this.corruptBoostCooldown - dt);

    const N = track.frames.length;
    const maxLateral = track.definition.roadWidth * 0.5 - 1.18;
    const frame = track.frames[nearestFrameIndex];
    let wallHitIntensity = 0;
    let hitSide = 0;
    let corruptBoostTriggered = false;

    // Track when vehicle legitimately crosses the start line forward after grid launch
    if (!this.hasCrossedStartLine && nearestFrameIndex >= 1 && nearestFrameIndex < N * 0.35) {
      this.hasCrossedStartLine = true;
    }

    // 1. Lateral guardrail containment with smooth glancing deflection
    if (Math.abs(lateralOffset) > maxLateral) {
      const sign = Math.sign(lateralOffset);
      hitSide = sign;
      const penetration = Math.abs(lateralOffset) - maxLateral;

      vehicle.position.addScaledVector(frame.right, -sign * penetration);

      const outwardSpeed = vehicle.velocity.dot(frame.right) * sign;
      if (outwardSpeed > 0.5) {
        wallHitIntensity = THREE.MathUtils.clamp(outwardSpeed / 22, 0.15, 1.0);
        vehicle.velocity.addScaledVector(frame.right, -sign * outwardSpeed * 1.25);
        vehicle.velocity.multiplyScalar(0.94);
        vehicle.forwardSpeed *= 0.94;
      }

      if (this.lastWallSoundCooldown > 0) {
        wallHitIntensity = Math.min(wallHitIntensity, 0.12);
      } else if (wallHitIntensity > 0.18) {
        this.lastWallSoundCooldown = 0.22;
      }
    }

    // 2. Corrupt Reality Obstacles & Boost Nodes (active once reality materializes > 0.35)
    if (realityBlend > 0.35) {
      if (this.corruptHitCooldown <= 0) {
        for (let i = 0; i < track.corruptObstacles.length; i++) {
          const obs = track.corruptObstacles[i];
          const df = Math.abs(nearestFrameIndex - obs.frameIndex);
          const wrappedDf = Math.min(df, N - df);
          if (wrappedDf <= 1 && Math.abs(lateralOffset - obs.lateralOffset) < obs.halfWidth + 0.95) {
            const deflectSign = lateralOffset >= obs.lateralOffset ? 1 : -1;
            vehicle.position.addScaledVector(frame.right, deflectSign * 1.25);
            vehicle.velocity.multiplyScalar(0.72);
            vehicle.forwardSpeed *= 0.72;
            wallHitIntensity = Math.max(wallHitIntensity, 0.85);
            this.corruptHitCooldown = 0.55;
            break;
          }
        }
      }

      if (this.corruptBoostCooldown <= 0) {
        for (let i = 0; i < track.corruptBoostPads.length; i++) {
          const pad = track.corruptBoostPads[i];
          const df = Math.abs(nearestFrameIndex - pad.frameIndex);
          const wrappedDf = Math.min(df, N - df);
          if (wrappedDf <= 2 && Math.abs(lateralOffset - pad.lateralOffset) < pad.halfWidth + 0.9) {
            const boostCap = vehicle.spec.physics.maxSpeed * 1.12;
            const nextSpeed = Math.min(boostCap, Math.max(vehicle.forwardSpeed, 20) + 12);
            _carForward.set(Math.sin(vehicle.heading), 0, Math.cos(vehicle.heading));
            vehicle.velocity.addScaledVector(_carForward, nextSpeed - vehicle.forwardSpeed);
            vehicle.forwardSpeed = nextSpeed;
            corruptBoostTriggered = true;
            this.corruptBoostCooldown = 0.9;
            break;
          }
        }
      }
    }

    // 3. Wrong-way check
    _carForward.set(Math.sin(vehicle.heading), 0, Math.cos(vehicle.heading));
    const wrongWay = _carForward.dot(frame.tangent) < -0.35 && vehicle.forwardSpeed > 6;

    // 4. Sequential Checkpoint & Finish-Line Lap Validation
    const totalCP = track.checkpoints.length;
    const nextCP = (this.currentCheckpoint + 1) % totalCP;
    const targetCP = track.checkpoints[nextCP];

    let checkpointAdvanced = false;
    let lapCompleted = false;
    let completedLapTimeMs: number | null = null;

    if (this.hasCrossedStartLine) {
      const frameDist = Math.abs(nearestFrameIndex - targetCP.frameIndex);
      const wrappedDist = Math.min(frameDist, N - frameDist);

      // Require crossing forward past start line (or within tight window) only after completing final checkpoint
      const nearTarget = nextCP === 0 ? nearestFrameIndex <= 15 && frameDist <= 16 : wrappedDist <= 16;

      if (nearTarget) {
        this.currentCheckpoint = nextCP;
        checkpointAdvanced = true;

        if (nextCP === 0) {
          const lapTime = elapsedMs - this.lapStartTimeMs;
          if (lapTime > 4500) {
            lapCompleted = true;
            completedLapTimeMs = lapTime;
            this.lastLapMs = lapTime;
            if (this.bestLapMs === null || lapTime < this.bestLapMs) {
              this.bestLapMs = lapTime;
            }
            this.lapStartTimeMs = elapsedMs;
            this.currentLap += 1;
          }
        }
      }
    }

    return {
      wallHitIntensity,
      hitSide,
      corruptBoostTriggered,
      lapCompleted,
      completedLapTimeMs,
      checkpointAdvanced,
      wrongWay,
    };
  }
}
