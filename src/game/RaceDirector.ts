import * as THREE from 'three';
import {
  MinimapPoint,
  ParticipantKind,
  ParticipantSnapshot,
  RaceConfig,
  RaceResultsSummary,
  VehicleSpec,
} from '../types/game';
import { LanPlayerSummary, LanVehicleNetSnapshot } from '../types/multiplayer';
import { getVehicleById, VEHICLE_CATALOG } from './data/vehicles';
import { ProceduralTexturePack } from '../assets3d/ProceduralMaterials';
import { RiggedVehicleModel } from '../assets3d/ModelLoader';
import { buildProceduralVehicle } from '../assets3d/VehicleFactory';
import { VehicleCorruptionFX } from '../assets3d/VehicleCorruptionFX';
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
  isLocalP2?: boolean;
  spec: VehicleSpec;
  gridSlot: number;
  physics: VehiclePhysics;
  model: RiggedVehicleModel;
  corruptionFx: VehicleCorruptionFX;
  collision: CollisionSystem;
  botController: BotController | null;
  nearestFrameIndex: number;
  lateralOffset: number;
  position: number;
  trackProgress: number;
  totalProgress: number;
  finished: boolean;
  finishTimeMs: number | null;
  remoteGlitchIntensity: number;
  remoteBestLapMs: number | null;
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
const _remoteTarget = new THREE.Vector3();

/**
 * Centralized race participant & ranking coordinator.
 * Supports local P1, local P2 (split-screen), AI bots, and remote LAN participants
 * through one unified RaceParticipantActor structure.
 */
export class RaceDirector {
  public participants: RaceParticipantActor[] = [];
  public playerActor: RaceParticipantActor | null = null;
  public player2Actor: RaceParticipantActor | null = null;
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
      actor.corruptionFx.restore();
      if (preservePlayerModel && actor.kind === 'human' && !actor.isLocalP2) continue;
      scene.remove(actor.model.root);
      const isCustomGLB = actor.spec.modelSource === 'glb';
      disposeObjectSubtree(actor.model.root, { disposeTextures: isCustomGLB });
    }
    this.participants = [];
    this.playerActor = null;
    this.player2Actor = null;
  }

  public setupSession(
    scene: THREE.Scene,
    track: TrackSystem,
    config: RaceConfig,
    textures: ProceduralTexturePack,
    existingPlayerModel?: RiggedVehicleModel,
    options?: {
      splitScreen?: boolean;
      player2VehicleId?: string;
      player2Model?: RiggedVehicleModel;
      player2VehicleName?: string;
      lanPlayers?: LanPlayerSummary[];
      localLanPlayerId?: string;
    }
  ): RaceParticipantActor {
    this.clearParticipants(scene, Boolean(existingPlayerModel));
    this.computeMinimapPath(track);

    const N = track.frames.length;
    const spawnAtGridSlot = (actor: RaceParticipantActor, slot: number, startBehindLine: boolean) => {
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

    const playerSpec = getVehicleById(config.vehicleId);

    // --- LAN Multiplayer Grid ---
    if (options?.lanPlayers && options.lanPlayers.length > 0 && options.localLanPlayerId) {
      const sortedLan = [...options.lanPlayers].sort((a, b) => a.gridSlot - b.gridSlot);
      for (let idx = 0; idx < sortedLan.length; idx++) {
        const lp = sortedLan[idx];
        const isLocal = lp.id === options.localLanPlayerId;
        const spec = isLocal ? playerSpec : getVehicleById(lp.vehicleId);
        const model = isLocal && existingPlayerModel ? existingPlayerModel : buildProceduralVehicle(spec, textures);
        if (!model.root.parent) scene.add(model.root);

        const actor: RaceParticipantActor = {
          id: lp.id,
          name: isLocal ? `${lp.name} (TÚ)` : lp.name,
          kind: isLocal ? 'human' : 'remote',
          spec,
          gridSlot: lp.gridSlot,
          physics: new VehiclePhysics(spec),
          model,
          corruptionFx: new VehicleCorruptionFX(idx),
          collision: new CollisionSystem(),
          botController: null,
          nearestFrameIndex: 0,
          lateralOffset: 0,
          position: idx + 1,
          trackProgress: 0,
          totalProgress: 0,
          finished: false,
          finishTimeMs: null,
          remoteGlitchIntensity: 0,
          remoteBestLapMs: null,
        };
        spawnAtGridSlot(actor, lp.gridSlot, true);
        this.participants.push(actor);
        if (isLocal) this.playerActor = actor;
      }

      // Optional LAN AI filler bots
      const botCount = THREE.MathUtils.clamp(config.botCount, 0, 4);
      for (let b = 0; b < botCount; b++) {
        const slot = sortedLan.length + b;
        const botSpec = VEHICLE_CATALOG[(b + 1) % VEHICLE_CATALOG.length];
        const model = buildProceduralVehicle(botSpec, textures);
        scene.add(model.root);
        const actor: RaceParticipantActor = {
          id: `bot-${b + 1}`,
          name: BOT_CALLSIGNS[b % BOT_CALLSIGNS.length],
          kind: 'bot',
          spec: botSpec,
          gridSlot: slot,
          physics: new VehiclePhysics(botSpec),
          model,
          corruptionFx: new VehicleCorruptionFX(slot),
          collision: new CollisionSystem(),
          botController: new BotController(b, config.difficulty),
          nearestFrameIndex: 0,
          lateralOffset: 0,
          position: slot + 1,
          trackProgress: 0,
          totalProgress: 0,
          finished: false,
          finishTimeMs: null,
          remoteGlitchIntensity: 0,
          remoteBestLapMs: null,
        };
        spawnAtGridSlot(actor, slot, true);
        this.participants.push(actor);
      }

      this.recomputeStandings(config.laps);
      return this.playerActor ?? this.participants[0];
    }

    // --- Single-Player / Local 2P Split-Screen Grid ---
    const isSplit = Boolean(options?.splitScreen);
    const totalBots =
      config.mode === 'race'
        ? THREE.MathUtils.clamp(config.botCount, isSplit ? 0 : 1, isSplit ? 4 : 5)
        : 0;
    const totalRacers = 1 + (isSplit ? 1 : 0) + totalBots;

    const playerSlot =
      config.mode === 'practice' && !isSplit
        ? 0
        : isSplit
          ? 0
          : config.playerGridOrder === 'front'
            ? 0
            : config.playerGridOrder === 'middle'
              ? Math.floor(totalRacers / 2)
              : totalRacers - 1;

    const p2Slot = isSplit ? 1 : -1;

    let botIdxCounter = 0;
    for (let slot = 0; slot < totalRacers; slot++) {
      if (slot === playerSlot) {
        const model = existingPlayerModel ?? buildProceduralVehicle(playerSpec, textures);
        if (!model.root.parent) scene.add(model.root);

        const actor: RaceParticipantActor = {
          id: 'player-local',
          name: isSplit ? 'P1 // TÚ' : 'PILOTO // TÚ',
          kind: 'human',
          spec: playerSpec,
          gridSlot: slot,
          physics: new VehiclePhysics(playerSpec),
          model,
          corruptionFx: new VehicleCorruptionFX(slot),
          collision: new CollisionSystem(),
          botController: null,
          nearestFrameIndex: 0,
          lateralOffset: 0,
          position: slot + 1,
          trackProgress: 0,
          totalProgress: 0,
          finished: false,
          finishTimeMs: null,
          remoteGlitchIntensity: 0,
          remoteBestLapMs: null,
        };
        spawnAtGridSlot(actor, slot, config.mode === 'race' || isSplit);
        this.participants.push(actor);
        this.playerActor = actor;
      } else if (slot === p2Slot) {
        const baseP2Spec = getVehicleById(options?.player2VehicleId ?? 'spectre-k8');
        const p2Spec: VehicleSpec = options?.player2Model
          ? {
              ...baseP2Spec,
              id: options.player2VehicleId ?? baseP2Spec.id,
              name: options.player2VehicleName ?? baseP2Spec.name,
              modelSource: 'glb',
            }
          : baseP2Spec;
        const model = options?.player2Model ?? buildProceduralVehicle(baseP2Spec, textures);
        if (!model.root.parent) scene.add(model.root);

        const actor: RaceParticipantActor = {
          id: 'player-local-2',
          name: 'P2 // LOCAL',
          kind: 'human',
          isLocalP2: true,
          spec: p2Spec,
          gridSlot: slot,
          physics: new VehiclePhysics(p2Spec),
          model,
          corruptionFx: new VehicleCorruptionFX(slot),
          collision: new CollisionSystem(),
          botController: null,
          nearestFrameIndex: 0,
          lateralOffset: 0,
          position: slot + 1,
          trackProgress: 0,
          totalProgress: 0,
          finished: false,
          finishTimeMs: null,
          remoteGlitchIntensity: 0,
          remoteBestLapMs: null,
        };
        spawnAtGridSlot(actor, slot, true);
        this.participants.push(actor);
        this.player2Actor = actor;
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
          corruptionFx: new VehicleCorruptionFX(slot),
          collision: new CollisionSystem(),
          botController: new BotController(botIdxCounter, config.difficulty),
          nearestFrameIndex: 0,
          lateralOffset: 0,
          position: slot + 1,
          trackProgress: 0,
          totalProgress: 0,
          finished: false,
          finishTimeMs: null,
          remoteGlitchIntensity: 0,
          remoteBestLapMs: null,
        };
        spawnAtGridSlot(actor, slot, true);
        this.participants.push(actor);
        botIdxCounter++;
      }
    }

    this.recomputeStandings(config.laps);
    return this.playerActor!;
  }

  public applyRemoteStates(
    dt: number,
    track: TrackSystem,
    remoteStates: Map<string, LanVehicleNetSnapshot>
  ): void {
    const alpha = Math.min(1, dt * 14);
    for (let i = 0; i < this.participants.length; i++) {
      const actor = this.participants[i];
      if (actor.kind !== 'remote') continue;
      const snap = remoteStates.get(actor.id);
      if (!snap) continue;

      _remoteTarget.set(snap.x, snap.y, snap.z);
      const distSq = actor.physics.position.distanceToSquared(_remoteTarget);
      if (distSq > 400) {
        actor.physics.position.copy(_remoteTarget);
      } else {
        actor.physics.position.lerp(_remoteTarget, alpha);
      }

      // Shortest-angle heading interpolation
      let diff = snap.heading - actor.physics.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      actor.physics.heading += diff * alpha;

      actor.physics.speedKmh = snap.speedKmh;
      actor.physics.forwardSpeed = snap.speedKmh / 3.6;
      actor.physics.steerAngle = snap.steerAngle;
      actor.remoteGlitchIntensity = snap.glitchIntensity;
      actor.remoteBestLapMs = snap.bestLapMs;

      const surf = track.sampleSurfaceAt(actor.physics.position, actor.nearestFrameIndex);
      actor.nearestFrameIndex = surf.frame.index;
      actor.lateralOffset = surf.lateralOffset;
      if (actor.physics.position.y < surf.surfaceY + 0.02) {
        actor.physics.position.y = surf.surfaceY + 0.02;
      }

      actor.model.root.position.copy(actor.physics.position);
      actor.model.root.rotation.set(0, actor.physics.heading, 0);
      actor.model.steerKnuckles.fl.rotation.y = snap.steerAngle;
      actor.model.steerKnuckles.fr.rotation.y = snap.steerAngle;

      actor.trackProgress = snap.trackProgress;
      actor.totalProgress = snap.totalProgress;
      actor.collision.currentLap = snap.lap;
      actor.collision.currentCheckpoint = snap.checkpoint;
      actor.finished = snap.finished;
      actor.finishTimeMs = snap.finishTimeMs;
    }
  }

  public updateCorruptionFX(dt: number, elapsedTime: number, realityBlend: number): void {
    for (let i = 0; i < this.participants.length; i++) {
      const actor = this.participants[i];
      if (actor.kind === 'remote') {
        actor.corruptionFx.update(
          dt,
          elapsedTime,
          realityBlend,
          actor.model,
          actor.remoteGlitchIntensity
        );
      } else {
        actor.corruptionFx.update(dt, elapsedTime, realityBlend, actor.model);
      }
    }
  }

  public stepAll(
    dt: number,
    elapsedMs: number,
    track: TrackSystem,
    config: RaceConfig,
    realityBlend: number,
    playerInput: UnifiedVehicleInput,
    controlsActive: boolean,
    player2Input?: UnifiedVehicleInput,
    remoteStates?: Map<string, LanVehicleNetSnapshot>
  ): {
    playerReport: CollisionReport | null;
    player2Report: CollisionReport | null;
    playerCarImpact: number;
    player2CarImpact: number;
    playerFinishedNow: boolean;
    player2FinishedNow: boolean;
    playerPositionChanged: number; // +1 gained, -1 lost, 0 same
  } {
    let playerReport: CollisionReport | null = null;
    let player2Report: CollisionReport | null = null;
    let playerCarImpact = 0;
    let player2CarImpact = 0;
    let playerFinishedNow = false;
    let player2FinishedNow = false;

    const prevPlayerPos = this.playerActor?.position ?? 1;

    if (remoteStates && remoteStates.size > 0) {
      this.applyRemoteStates(dt, track, remoteStates);
    }

    // 1. Update local human & AI bot physics using continuous spline surface sampling
    for (let i = 0; i < this.participants.length; i++) {
      const actor = this.participants[i];
      if (actor.kind === 'remote') continue;

      const preSample = track.sampleSurfaceAt(actor.physics.position, actor.nearestFrameIndex);
      actor.nearestFrameIndex = preSample.frame.index;
      actor.lateralOffset = preSample.lateralOffset;

      let input: UnifiedVehicleInput = { throttle: 0, brake: 0, steer: 0, drift: false, handbrake: false };
      if (controlsActive) {
        if (actor.kind === 'human') {
          if (actor.finished) {
            input = { throttle: 0.25, brake: 0, steer: 0, drift: false, handbrake: false };
          } else {
            input = actor.isLocalP2 && player2Input ? player2Input : playerInput;
          }
        } else if (actor.botController) {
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

      actor.physics.update(dt, input, preSample, actor.model);

      // Post-step surface clamp ensures horizontal motion onto crests/ramps never dips below asphalt
      const postSample = track.sampleSurfaceAt(actor.physics.position, actor.nearestFrameIndex);
      actor.nearestFrameIndex = postSample.frame.index;
      actor.lateralOffset = postSample.lateralOffset;
      if (actor.physics.position.y < postSample.surfaceY + 0.02) {
        actor.physics.position.y = postSample.surfaceY + 0.02;
        actor.model.root.position.y = actor.physics.position.y;
      }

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
        if (actor.isLocalP2) {
          player2Report = report;
        } else {
          playerReport = report;
        }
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
          if (actor.isLocalP2) {
            player2FinishedNow = true;
          } else {
            playerFinishedNow = true;
          }
        }
      }
    }

    // 2. Car-to-Car physical separation & impulse
    const impacts = this.resolveVehicleCollisions();
    playerCarImpact = impacts.p1;
    player2CarImpact = impacts.p2;

    // 3. Compute monotonic progress & live standings
    this.updateProgressAndRank(track, config.laps);

    const nextPlayerPos = this.playerActor?.position ?? 1;
    const playerPositionChanged =
      nextPlayerPos < prevPlayerPos ? 1 : nextPlayerPos > prevPlayerPos ? -1 : 0;

    return {
      playerReport,
      player2Report,
      playerCarImpact,
      player2CarImpact,
      playerFinishedNow,
      player2FinishedNow,
      playerPositionChanged,
    };
  }

  private resolveVehicleCollisions(): { p1: number; p2: number } {
    let playerImpact = 0;
    let player2Impact = 0;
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

          if (a.kind !== 'remote') a.physics.position.addScaledVector(_bestDelta, overlap);
          if (b.kind !== 'remote') b.physics.position.addScaledVector(_bestDelta, -overlap);

          const relVel = a.physics.velocity.dot(_bestDelta) - b.physics.velocity.dot(_bestDelta);
          if (relVel < 0) {
            const impulse = -relVel * 0.58;
            if (a.kind !== 'remote') {
              a.physics.velocity.addScaledVector(_bestDelta, impulse);
              a.physics.forwardSpeed *= 0.96;
            }
            if (b.kind !== 'remote') {
              b.physics.velocity.addScaledVector(_bestDelta, -impulse);
              b.physics.forwardSpeed *= 0.96;
            }

            if ((a.kind === 'human' && !a.isLocalP2) || (b.kind === 'human' && !b.isLocalP2)) {
              playerImpact = Math.max(
                playerImpact,
                THREE.MathUtils.clamp(Math.abs(relVel) / 18, 0.2, 0.9)
              );
            }
            if ((a.kind === 'human' && a.isLocalP2) || (b.kind === 'human' && b.isLocalP2)) {
              player2Impact = Math.max(
                player2Impact,
                THREE.MathUtils.clamp(Math.abs(relVel) / 18, 0.2, 0.9)
              );
            }
          }
        }
      }
    }
    return { p1: playerImpact, p2: player2Impact };
  }

  private updateProgressAndRank(track: TrackSystem, targetLaps: number): void {
    for (let i = 0; i < this.participants.length; i++) {
      const a = this.participants[i];
      if (a.kind !== 'remote') {
        a.trackProgress = a.collision.getTrackProgress(a.nearestFrameIndex, track);
        if (a.finished && a.finishTimeMs !== null) {
          a.totalProgress = targetLaps + 10 - a.finishTimeMs * 1e-7;
        } else {
          a.totalProgress = (a.collision.currentLap - 1) + a.trackProgress;
        }
      } else if (a.finished && a.finishTimeMs !== null) {
        a.totalProgress = targetLaps + 10 - a.finishTimeMs * 1e-7;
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
          bestLapMs: a.kind === 'remote' ? a.remoteBestLapMs : a.collision.bestLapMs,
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
