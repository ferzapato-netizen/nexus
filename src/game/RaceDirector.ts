import * as THREE from 'three';
import {
  MinimapPoint,
  ParticipantKind,
  ParticipantSnapshot,
  RaceConfig,
  RaceResultsSummary,
  VehicleSpec,
} from '../types/game';
import { getVehicleById, VEHICLE_CATALOG } from './data/vehicles';
import { ProceduralTexturePack } from '../assets3d/ProceduralMaterials';
import { RiggedVehicleModel } from '../assets3d/ModelLoader';
import { buildProceduralVehicle } from '../assets3d/VehicleFactory';
import { TrackSystem } from './TrackSystem';
import { VehiclePhysics } from './VehiclePhysics';
import { CollisionSystem, CollisionReport } from './CollisionSystem';
import { BotController, BotNeighborInfo } from './BotController';
import { UnifiedVehicleInput } from '../types/controls';
import { disposeObjectSubtree } from '../engine/disposeObject';

export interface RaceParticipantActor {
  id: string;
  name: string;
  kind: ParticipantKind;
  spec: VehicleSpec;
  gridSlot: number;
  physics: VehiclePhysics;
  model: RiggedVehicleModel;
  collision: CollisionSystem;
  botController: BotController | null;
  nearestFrameIndex: number;
  lateralOffset: number;
  position: number;
  trackProgress: number;
  totalProgress: number;
  finished: boolean;
  finishTimeMs: number | null;
}

const BOT_CALLSIGNS = [
  'KRONOS-07',
  'VEX-CORP',
  'NYX-SIGNAL',
  'AETHER-9',
  'SOLARIS-X',
];

const _delta = new THREE.Vector3();
const _fwdA = new THREE.Vector3();
const _fwdB = new THREE.Vector3();
const _ptA = new THREE.Vector3();
const _ptB = new THREE.Vector3();
const _bestDelta = new THREE.Vector3();

/**
 * Centralized race participant & ranking coordinator.
 * Supports local human player, AI bots, and future remote LAN participants
 * through one unified RaceParticipantActor structure.
 */
export class RaceDirector {
  public participants: RaceParticipantActor[] = [];
  public playerActor: RaceParticipantActor | null = null;
  public minimapPath: MinimapPoint[] = [];

  private minX = 0;
  private spanX = 1;
  private minZ = 0;
  private spanZ = 1;
  private readonly neighborScratch: BotNeighborInfo[] = [];

  public computeMinimapPath(track: TrackSystem): void {
    const frames = track.frames;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < frames.length; i++) {
      const p = frames[i].position;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }

    const pad = 24;
    minX -= pad;
    maxX += pad;
    minZ -= pad;
    maxZ += pad;
    const size = Math.max(1, maxX - minX, maxZ - minZ);
    const offsetX = (size - (maxX - minX)) * 0.5;
    const offsetZ = (size - (maxZ - minZ)) * 0.5;

    this.minX = minX - offsetX;
    this.minZ = minZ - offsetZ;
    this.spanX = size;
    this.spanZ = size;

    this.minimapPath = [];
    const step = Math.max(1, Math.floor(frames.length / 80));
    for (let i = 0; i < frames.length; i += step) {
      const p = frames[i].position;
      this.minimapPath.push({
        x: (p.x - this.minX) / this.spanX,
        z: (p.z - this.minZ) / this.spanZ,
      });
    }
  }

  public normalizeWorldPoint(pos: THREE.Vector3): { x: number; z: number } {
    return {
      x: THREE.MathUtils.clamp((pos.x - this.minX) / this.spanX, 0, 1),
      z: THREE.MathUtils.clamp((pos.z - this.minZ) / this.spanZ, 0, 1),
    };
  }

  public clearParticipants(scene: THREE.Scene, preservePlayerModel = false): void {
    for (const actor of this.participants) {
      if (preservePlayerModel && actor.kind === 'human') continue;
      scene.remove(actor.model.root);
      const isCustomGLB = actor.spec.modelSource === 'glb';
      disposeObjectSubtree(actor.model.root, { disposeTextures: isCustomGLB });
    }
    this.participants = [];
    this.playerActor = null;
  }

  public setupSession(
    scene: THREE.Scene,
    track: TrackSystem,
    config: RaceConfig,
    textures: ProceduralTexturePack,
    existingPlayerModel?: RiggedVehicleModel
  ): RaceParticipantActor {
    this.clearParticipants(scene, Boolean(existingPlayerModel));
    this.computeMinimapPath(track);

    const playerSpec = getVehicleById(config.vehicleId);
    const totalBots = config.mode === 'race' ? THREE.MathUtils.clamp(config.botCount, 1, 5) : 0;
    const totalRacers = 1 + totalBots;

    // Determine starting grid slot for the player
    const playerSlot =
      config.mode === 'practice'
        ? 0
        : config.playerGridOrder === 'front'
          ? 0
          : config.playerGridOrder === 'middle'
            ? Math.floor(totalRacers / 2)
            : totalRacers - 1;

    const N = track.frames.length;

    const spawnAtGridSlot = (actor: RaceParticipantActor, slot: number, startBehindLine: boolean) => {
      // Staggered 2-column grid behind start line (e.g. slot 0 -> -8 frames, slot 1 -> -14 frames...)
      const frameOffset = startBehindLine ? -(8 + slot * 6) : 0;
      const frameIdx = (frameOffset + N) % N;
      const lateral = startBehindLine ? (slot % 2 === 0 ? -3.1 : 3.1) : 0;
      actor.physics.resetAtFrame(track.frames[frameIdx], lateral);
      actor.nearestFrameIndex = frameIdx;
      actor.lateralOffset = lateral;
      actor.collision.resetRace(0, startBehindLine);
      actor.model.root.position.copy(actor.physics.position);
      actor.model.root.quaternion.copy(actor.physics.quaternion);
    };

    let botIdxCounter = 0;
    for (let slot = 0; slot < totalRacers; slot++) {
      const isPlayer = slot === playerSlot;
      if (isPlayer) {
        const model = existingPlayerModel ?? buildProceduralVehicle(playerSpec, textures);
        if (!model.root.parent) scene.add(model.root);

        const actor: RaceParticipantActor = {
          id: 'player-local',
          name: 'PILOTO // TÚ',
          kind: 'human',
          spec: playerSpec,
          gridSlot: slot,
          physics: new VehiclePhysics(playerSpec),
          model,
          collision: new CollisionSystem(),
          botController: null,
          nearestFrameIndex: 0,
          lateralOffset: 0,
          position: slot + 1,
          trackProgress: 0,
          totalProgress: 0,
          finished: false,
          finishTimeMs: null,
        };
        spawnAtGridSlot(actor, slot, config.mode === 'race');
        this.participants.push(actor);
        this.playerActor = actor;
      } else {
        const botSpec = VEHICLE_CATALOG[(botIdxCounter + 1) % VEHICLE_CATALOG.length];
        const model = buildProceduralVehicle(botSpec, textures);
        scene.add(model.root);

        const actor: RaceParticipantActor = {
          id: `bot-${botIdxCounter + 1}`,
          name: BOT_CALLSIGNS[botIdxCounter % BOT_CALLSIGNS.length],
          kind: 'bot',
          spec: botSpec,
          gridSlot: slot,
          physics: new VehiclePhysics(botSpec),
          model,
          collision: new CollisionSystem(),
          botController: new BotController(botIdxCounter, config.difficulty),
          nearestFrameIndex: 0,
          lateralOffset: 0,
          position: slot + 1,
          trackProgress: 0,
          totalProgress: 0,
          finished: false,
          finishTimeMs: null,
        };
        spawnAtGridSlot(actor, slot, true);
        this.participants.push(actor);
        botIdxCounter++;
      }
    }

    this.recomputeStandings(config.laps);
    return this.playerActor!;
  }

  public stepAll(
    dt: number,
    elapsedMs: number,
    track: TrackSystem,
    config: RaceConfig,
    realityBlend: number,
    playerInput: UnifiedVehicleInput,
    controlsActive: boolean
  ): {
    playerReport: CollisionReport | null;
    playerCarImpact: number;
    playerFinishedNow: boolean;
    playerPositionChanged: number; // +1 gained, -1 lost, 0 same
  } {
    let playerReport: CollisionReport | null = null;
    let playerCarImpact = 0;
    let playerFinishedNow = false;

    const prevPlayerPos = this.playerActor?.position ?? 1;

    // 1. Update each participant physics & checkpoints
    for (let i = 0; i < this.participants.length; i++) {
      const actor = this.participants[i];
      const preSample = track.findNearestFrame(actor.physics.position, actor.nearestFrameIndex);
      actor.nearestFrameIndex = preSample.frame.index;
      actor.lateralOffset = preSample.lateralOffset;

      let input: UnifiedVehicleInput = { throttle: 0, brake: 0, steer: 0, drift: false, handbrake: false };
      if (controlsActive) {
        if (actor.kind === 'human') {
          input = actor.finished
            ? { throttle: 0.25, brake: 0, steer: 0, drift: false, handbrake: false }
            : playerInput;
        } else if (actor.botController) {
          // Build neighbor list for overtaking logic
          this.neighborScratch.length = 0;
          for (let j = 0; j < this.participants.length; j++) {
            if (i === j) continue;
            const o = this.participants[j];
            this.neighborScratch.push({
              frameIndex: o.nearestFrameIndex,
              lateralOffset: o.lateralOffset,
              speed: o.physics.forwardSpeed,
            });
          }
          input = actor.botController.computeInput(
            dt,
            actor.physics,
            track,
            actor.nearestFrameIndex,
            actor.lateralOffset,
            realityBlend,
            this.neighborScratch
          );
        }
      }

      actor.physics.update(dt, input, preSample.frame, actor.model);

      const postSample = track.findNearestFrame(actor.physics.position, actor.nearestFrameIndex);
      actor.nearestFrameIndex = postSample.frame.index;
      actor.lateralOffset = postSample.lateralOffset;

      const report = actor.collision.update(
        dt,
        elapsedMs,
        actor.physics,
        track,
        actor.nearestFrameIndex,
        actor.lateralOffset,
        realityBlend
      );

      if (actor.kind === 'human') {
        playerReport = report;
      }

      // Check race completion for Race Mode
      if (
        config.mode === 'race' &&
        !actor.finished &&
        actor.collision.currentLap > config.laps
      ) {
        actor.finished = true;
        actor.finishTimeMs = elapsedMs;
        if (actor.kind === 'human') {
          playerFinishedNow = true;
        }
      }
    }

    // 2. Car-to-Car physical separation & impulse
    playerCarImpact = this.resolveVehicleCollisions();

    // 3. Compute monotonic progress & live standings
    this.updateProgressAndRank(track, config.laps);

    const nextPlayerPos = this.playerActor?.position ?? 1;
    const playerPositionChanged =
      nextPlayerPos < prevPlayerPos ? 1 : nextPlayerPos > prevPlayerPos ? -1 : 0;

    return {
      playerReport,
      playerCarImpact,
      playerFinishedNow,
      playerPositionChanged,
    };
  }

  private resolveVehicleCollisions(): number {
    let playerImpact = 0;
    // Two-circle hull approximation along vehicle length (±1.22m offset, radius 1.08m each -> 2.16m width, ~4.6m length)
    const sphereOffset = 1.22;
    const minDist = 2.16;
    const minDistSq = minDist * minDist;

    for (let i = 0; i < this.participants.length; i++) {
      const a = this.participants[i];
      _fwdA.set(Math.sin(a.physics.heading), 0, Math.cos(a.physics.heading));

      for (let j = i + 1; j < this.participants.length; j++) {
        const b = this.participants[j];
        _fwdB.set(Math.sin(b.physics.heading), 0, Math.cos(b.physics.heading));

        let closestDistSq = Infinity;
        for (const sa of [-sphereOffset, sphereOffset]) {
          _ptA.copy(a.physics.position).addScaledVector(_fwdA, sa);
          for (const sb of [-sphereOffset, sphereOffset]) {
            _ptB.copy(b.physics.position).addScaledVector(_fwdB, sb);
            _delta.subVectors(_ptA, _ptB);
            _delta.y = 0;
            const dSq = _delta.lengthSq();
            if (dSq < closestDistSq) {
              closestDistSq = dSq;
              _bestDelta.copy(_delta);
            }
          }
        }

        if (closestDistSq > 0.0001 && closestDistSq < minDistSq) {
          const dist = Math.sqrt(closestDistSq);
          const overlap = (minDist - dist) * 0.5;
          _bestDelta.divideScalar(dist);

          // Separate hulls cleanly without bumper penetration
          a.physics.position.addScaledVector(_bestDelta, overlap);
          b.physics.position.addScaledVector(_bestDelta, -overlap);

          // Exchange collision impulse
          const relVel = a.physics.velocity.dot(_bestDelta) - b.physics.velocity.dot(_bestDelta);
          if (relVel < 0) {
            const impulse = -relVel * 0.58;
            a.physics.velocity.addScaledVector(_bestDelta, impulse);
            b.physics.velocity.addScaledVector(_bestDelta, -impulse);
            a.physics.forwardSpeed *= 0.96;
            b.physics.forwardSpeed *= 0.96;

            if (a.kind === 'human' || b.kind === 'human') {
              playerImpact = Math.max(
                playerImpact,
                THREE.MathUtils.clamp(Math.abs(relVel) / 18, 0.2, 0.9)
              );
            }
          }
        }
      }
    }
    return playerImpact;
  }

  private updateProgressAndRank(track: TrackSystem, targetLaps: number): void {
    for (let i = 0; i < this.participants.length; i++) {
      const a = this.participants[i];
      a.trackProgress = a.collision.getTrackProgress(a.nearestFrameIndex, track);
      if (a.finished && a.finishTimeMs !== null) {
        // Finished cars rank strictly ahead by shortest finish time
        a.totalProgress = targetLaps + 10 - a.finishTimeMs * 1e-7;
      } else {
        a.totalProgress = (a.collision.currentLap - 1) + a.trackProgress;
      }
    }

    this.recomputeStandings(targetLaps);
  }

  private recomputeStandings(_targetLaps: number): void {
    const sorted = [...this.participants].sort(
      (a, b) => (b.totalProgress - a.totalProgress) || (a.gridSlot - b.gridSlot)
    );
    sorted.forEach((actor, idx) => {
      actor.position = idx + 1;
    });
  }

  public getStandingsSnapshots(): ParticipantSnapshot[] {
    return [...this.participants]
      .sort((a, b) => a.position - b.position)
      .map((a) => {
        const pt = this.normalizeWorldPoint(a.physics.position);
        return {
          id: a.id,
          name: a.name,
          kind: a.kind,
          vehicleId: a.spec.id,
          vehicleName: a.spec.name,
          gridSlot: a.gridSlot,
          position: a.position,
          lap: a.collision.currentLap,
          checkpoint: a.collision.currentCheckpoint,
          trackProgress: a.trackProgress,
          totalProgress: a.totalProgress,
          finished: a.finished,
          finishTimeMs: a.finishTimeMs,
          bestLapMs: a.collision.bestLapMs,
          lastLapMs: a.collision.lastLapMs,
          normX: pt.x,
          normZ: pt.z,
        };
      });
  }

  public buildResultsSummary(
    outcome: RaceResultsSummary['outcome'],
    config: RaceConfig,
    trackName: string,
    elapsedMs: number
  ): RaceResultsSummary {
    const standings = this.getStandingsSnapshots();
    const player = this.playerActor;
    const completedLaps = player ? Math.max(0, player.collision.currentLap - 1) : 0;

    return {
      outcome,
      mode: config.mode,
      trackName,
      vehicleName: player?.spec.name ?? 'VALKYRIE-IX',
      finalRank: player?.position ?? 1,
      totalParticipants: standings.length,
      totalTimeMs: player?.finishTimeMs ?? elapsedMs,
      bestLapMs: player?.collision.bestLapMs ?? null,
      completedLaps: outcome === 'victory' || outcome === 'defeat' ? config.laps : completedLaps,
      totalLaps: config.laps,
      standings,
    };
  }
}
