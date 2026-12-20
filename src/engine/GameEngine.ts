import * as THREE from 'three';
import {
  AudioSceneState,
  CameraMode,
  GamePhase,
  GraphicsQuality,
  RaceConfig,
  RaceResultsSummary,
  RealityState,
  RenderDiagnosticsSnapshot,
  ShowcaseCameraAngle,
  TelemetrySnapshot,
} from '../types/game';
import { UnifiedVehicleInput } from '../types/controls';
import { InputManager } from '../controls/InputManager';
import { createProceduralTexturePack, ProceduralTexturePack } from '../assets3d/ProceduralMaterials';
import { ModelLoader, RiggedVehicleModel } from '../assets3d/ModelLoader';
import { buildProceduralVehicle } from '../assets3d/VehicleFactory';
import { buildSectorArchitecture, TrackSceneryHandle } from '../assets3d/ArchitectureFactory';
import { getDefaultVehicle, getVehicleById } from '../game/data/vehicles';
import { getDefaultTrack, getTrackById } from '../game/data/tracks';
import { TrackSystem } from '../game/TrackSystem';
import { RaceDirector } from '../game/RaceDirector';
import { RealitySystem } from '../game/RealitySystem';
import { ParticleSystem } from '../game/ParticleSystem';
import { CameraStageRole, CameraSystem } from './CameraSystem';
import { LightingSystem } from './LightingSystem';
import { createNightCityEnvironment } from './NightEnvironment';
import {
  detectDefaultQuality,
  PostProcessingPipeline,
  QUALITY_PROFILES,
} from './PostProcessingPipeline';
import { AudioEngine } from '../audio/AudioEngine';
import { VehicleSynth } from '../audio/VehicleSynth';
import { DynamicMusic } from '../audio/DynamicMusic';
import { disposeObjectSubtree } from './disposeObject';

function probeWebGLCapabilities(): { isSoftwareGl: boolean; gpuRenderer: string } {
  const probeCanvas = document.createElement('canvas');
  const gl = probeCanvas.getContext('webgl2');
  if (!gl) {
    return { isSoftwareGl: true, gpuRenderer: 'No WebGL2' };
  }
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpuRenderer = String(gl.getParameter(param) ?? 'WebGL2 Renderer');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpuRenderer);
  return { isSoftwareGl, gpuRenderer };
}

export interface GameEngineCallbacks {
  onTelemetry: (snapshot: TelemetrySnapshot) => void;
  onPhaseChange?: (phase: GamePhase) => void;
  onContextLost?: (lost: boolean) => void;
}

export class GameEngine {
  private readonly mountEl: HTMLElement;
  private readonly callbacks: GameEngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly gpuRenderer: string;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly textures: ProceduralTexturePack;
  private readonly modelLoader: ModelLoader;

  private readonly lighting: LightingSystem;
  private readonly cameraSystem: CameraSystem;
  private readonly postProcessing: PostProcessingPipeline;
  private track: TrackSystem;
  private scenery: TrackSceneryHandle;
  private readonly particles: ParticleSystem;
  private readonly reality: RealitySystem;
  private readonly raceDirector: RaceDirector;

  private readonly audio: AudioEngine;
  private readonly vehicleSynth: VehicleSynth;
  private readonly dynamicMusic: DynamicMusic;

  public readonly inputManager: InputManager;

  private readonly clock = new THREE.Clock();
  private phase: GamePhase = 'menu';
  private raceConfig: RaceConfig = {
    mode: 'race',
    trackId: getDefaultTrack().id,
    vehicleId: getDefaultVehicle().id,
    laps: 3,
    botCount: 3,
    difficulty: 'normal',
    playerGridOrder: 'back',
    initialReality: 'STABLE',
    graphicsQuality: 'medium',
  };

  private envTex: THREE.Texture | null = null;
  private customPlayerModel: RiggedVehicleModel | null = null;
  private pausedFromPhase: 'countdown' | 'racing' = 'racing';
  private countdownTimer = 0;
  private countdownValue = 3;
  private finishTransitionTimer = 0;
  private raceElapsedMs = 0;
  private telemetryAccumulator = 0;
  private latestWrongWay = false;
  private latestResults: RaceResultsSummary | null = null;
  private frameId = 0;
  private disposed = false;

  private readonly frameIntervalsMs: number[] = [];
  private lastFrameMs = 16.67;
  private lastRenderTimeMs = 0;
  private normalMappedMaterialCount = 0;
  private diagnosticsEnabled = false;
  private pendingScreenshotLabel: string | null = null;

  constructor(mountEl: HTMLElement, callbacks: GameEngineCallbacks) {
    this.mountEl = mountEl;
    this.callbacks = callbacks;
    const probe = probeWebGLCapabilities();
    this.isSoftwareGl = probe.isSoftwareGl;
    this.gpuRenderer = probe.gpuRenderer;
    const initialQuality = detectDefaultQuality(this.isSoftwareGl);
    this.raceConfig.graphicsQuality = initialQuality;
    const initialProfile = QUALITY_PROFILES[initialQuality];

    const width = Math.max(1, mountEl.clientWidth);
    const height = Math.max(1, mountEl.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, initialProfile.maxPixelRatio)
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = initialProfile.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    mountEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.envTex = createNightCityEnvironment(this.renderer);
    this.scene.environment = this.envTex;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTexturePack(maxAniso);
    this.modelLoader = new ModelLoader();

    this.lighting = new LightingSystem(this.scene, initialProfile.shadowMapSize);
    this.cameraSystem = new CameraSystem(width / height);
    this.postProcessing = new PostProcessingPipeline(
      this.renderer,
      this.scene,
      this.cameraSystem.camera,
      width,
      height,
      this.isSoftwareGl,
      initialQuality
    );

    const trackDef = getTrackById(this.raceConfig.trackId);
    this.track = new TrackSystem(trackDef, this.textures);
    this.scene.add(this.track.group);

    this.scenery = buildSectorArchitecture(this.track.curve, trackDef, this.textures);
    this.scene.add(this.scenery.group);

    this.particles = new ParticleSystem(this.textures);
    this.particles.setDensity(initialProfile.particleDensity);
    this.scene.add(this.particles.group);

    this.reality = new RealitySystem();
    this.raceDirector = new RaceDirector();

    const vehicleSpec = getVehicleById(this.raceConfig.vehicleId);
    this.audio = new AudioEngine();
    this.vehicleSynth = new VehicleSynth(this.audio, vehicleSpec.audio);
    this.dynamicMusic = new DynamicMusic(this.audio);
    this.inputManager = new InputManager();

    this.setupMenuShowcase();
    this.recountNormalMappedMaterials();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.cameraSystem.camera);
    }

    this.bindEvents();
    this.emitTelemetry();
    this.clock.start();
    this.tick();
  }

  public getConfig(): RaceConfig {
    return { ...this.raceConfig };
  }

  public updateConfig(partial: Partial<RaceConfig>): void {
    const prevTrackId = this.raceConfig.trackId;
    const prevVehicleId = this.raceConfig.vehicleId;
    const prevQuality = this.raceConfig.graphicsQuality;
    this.raceConfig = { ...this.raceConfig, ...partial };

    if (partial.graphicsQuality && partial.graphicsQuality !== prevQuality) {
      this.applyGraphicsQuality(partial.graphicsQuality);
    }

    if (partial.trackId && partial.trackId !== prevTrackId) {
      this.rebuildTrack(partial.trackId);
    }
    if (partial.vehicleId && partial.vehicleId !== prevVehicleId) {
      if (this.customPlayerModel && this.customPlayerModel !== this.raceDirector.playerActor?.model) {
        disposeObjectSubtree(this.customPlayerModel.root, { disposeTextures: true });
      }
      this.customPlayerModel = null;
      const nextSpec = getVehicleById(partial.vehicleId);
      this.vehicleSynth.setConfig(nextSpec.audio);
      if (this.phase === 'menu' || this.phase === 'prep') {
        this.setupMenuShowcase();
      }
    } else if (partial.trackId && (this.phase === 'menu' || this.phase === 'prep')) {
      this.setupMenuShowcase();
    }

    if (partial.initialReality && (this.phase === 'menu' || this.phase === 'prep')) {
      this.reality.setState(partial.initialReality);
    }

    this.emitTelemetry();
  }

  public applyGraphicsQuality(quality: GraphicsQuality): void {
    const effective: GraphicsQuality = this.isSoftwareGl ? 'low' : quality;
    this.raceConfig.graphicsQuality = effective;
    try {
      localStorage.setItem('nexus_graphics_quality_v1', effective);
    } catch {
      // Ignore storage failures in restricted contexts
    }
    const profile = QUALITY_PROFILES[effective];
    this.renderer.shadowMap.enabled = profile.shadowsEnabled;
    this.lighting.applyQuality(profile.shadowMapSize);
    this.particles.setDensity(profile.particleDensity);
    this.postProcessing.setQuality(effective);
  }

  public setMenuPhase(nextPhase: 'menu' | 'prep'): void {
    this.setPhase(nextPhase);
    this.inputManager.setPreventGameKeys(false);
    this.setupMenuShowcase();
    this.emitTelemetry();
  }

  public async unlockAndPlayUiSfx(kind: 'click' | 'confirm' | 'back' = 'click'): Promise<void> {
    await this.audio.unlock();
    this.vehicleSynth.playUiSfx(kind);
  }

  private setupMenuShowcase(): void {
    const showcaseConfig: RaceConfig = {
      ...this.raceConfig,
      mode: 'practice',
      botCount: 0,
    };
    const player = this.raceDirector.setupSession(
      this.scene,
      this.track,
      showcaseConfig,
      this.textures,
      this.customPlayerModel ?? undefined
    );
    this.cameraSystem.snapToShowcase(player.physics.position);
    this.reality.setState(this.raceConfig.initialReality);
    this.recountNormalMappedMaterials();
  }

  private rebuildTrack(trackId: string): void {
    const trackDef = getTrackById(trackId);
    this.scene.remove(this.track.group);
    disposeObjectSubtree(this.track.group);
    this.scene.remove(this.scenery.group);
    disposeObjectSubtree(this.scenery.group);

    this.track = new TrackSystem(trackDef, this.textures);
    this.scene.add(this.track.group);

    this.scenery = buildSectorArchitecture(this.track.curve, trackDef, this.textures);
    this.scene.add(this.scenery.group);
    this.recountNormalMappedMaterials();
  }

  public async startSession(overrideConfig?: Partial<RaceConfig>): Promise<void> {
    if (overrideConfig) {
      this.updateConfig(overrideConfig);
    }
    await this.audio.unlock();
    this.vehicleSynth.start();
    this.vehicleSynth.playUiSfx('confirm');

    this.latestResults = null;
    this.latestWrongWay = false;
    this.raceElapsedMs = 0;
    this.pausedFromPhase = 'racing';
    this.particles.reset();
    this.reality.setState(this.raceConfig.initialReality);

    const player = this.raceDirector.setupSession(
      this.scene,
      this.track,
      this.raceConfig,
      this.textures,
      this.customPlayerModel ?? undefined
    );

    if (this.raceConfig.mode === 'practice') {
      // Practice skips mandatory countdown and launches directly into free driving
      this.setPhase('racing');
      this.inputManager.setPreventGameKeys(true);
      this.cameraSystem.snapToVehicle(player.physics.position, player.physics.quaternion);
    } else {
      // Race Mode starts with real 3..2..1..GO! countdown on grid
      this.countdownTimer = 3.2;
      this.countdownValue = 3;
      this.setPhase('countdown');
      this.inputManager.setPreventGameKeys(true);
      this.cameraSystem.snapToVehicle(player.physics.position, player.physics.quaternion);
      this.vehicleSynth.playCountdownBeep(3);
    }

    this.recountNormalMappedMaterials();
    this.emitTelemetry();
  }

  public async restartSession(): Promise<void> {
    await this.startSession();
  }

  public returnToMenu(): void {
    this.setPhase('menu');
    this.latestResults = null;
    this.latestWrongWay = false;
    this.raceElapsedMs = 0;
    this.pausedFromPhase = 'racing';
    this.particles.reset();
    this.inputManager.setPreventGameKeys(false);
    this.setupMenuShowcase();
    this.emitTelemetry();
  }

  public finishPracticeSession(): void {
    if (this.phase !== 'racing' && this.phase !== 'paused') return;
    const trackDef = getTrackById(this.raceConfig.trackId);
    this.latestResults = this.raceDirector.buildResultsSummary(
      'practice_complete',
      this.raceConfig,
      trackDef.name,
      this.raceElapsedMs
    );
    this.setPhase('results');
    this.inputManager.setPreventGameKeys(false);
    this.vehicleSynth.playRaceFinishStinger(true);
    this.emitTelemetry();
  }

  public abandonRaceToResults(): void {
    if (this.phase !== 'paused' && this.phase !== 'racing') return;
    const trackDef = getTrackById(this.raceConfig.trackId);
    this.latestResults = this.raceDirector.buildResultsSummary(
      'abandoned',
      this.raceConfig,
      trackDef.name,
      this.raceElapsedMs
    );
    this.setPhase('results');
    this.inputManager.setPreventGameKeys(false);
    this.vehicleSynth.playRaceFinishStinger(false);
    this.emitTelemetry();
  }

  public setPaused(nextPaused: boolean): void {
    if (nextPaused && (this.phase === 'racing' || this.phase === 'countdown')) {
      this.pausedFromPhase = this.phase;
      this.setPhase('paused');
      this.inputManager.setPreventGameKeys(false);
      this.emitTelemetry();
    } else if (!nextPaused && this.phase === 'paused') {
      this.setPhase(this.pausedFromPhase);
      this.inputManager.setPreventGameKeys(true);
      this.emitTelemetry();
    }
  }

  public togglePause(): boolean {
    if (this.phase === 'racing' || this.phase === 'countdown') {
      this.setPaused(true);
      return true;
    }
    if (this.phase === 'paused') {
      this.setPaused(false);
      return false;
    }
    return false;
  }

  public resetToTrack(): void {
    const player = this.raceDirector.playerActor;
    if (!player) return;
    const f = this.track.frames[player.nearestFrameIndex] ?? this.track.frames[0];
    player.physics.resetAtFrame(f, 0);
    this.cameraSystem.snapToVehicle(player.physics.position, player.physics.quaternion);
  }

  public cycleCamera(): CameraMode {
    return this.cameraSystem.cycleMode();
  }

  public toggleReality(): RealityState {
    const next = this.reality.toggle();
    this.vehicleSynth.playRealityShift(next === 'CORRUPT');
    this.cameraSystem.addImpactShake(0.28);
    this.emitTelemetry();
    return next;
  }

  public setRealityState(next: RealityState): void {
    if (this.reality.state !== next) {
      this.reality.setState(next);
      this.vehicleSynth.playRealityShift(next === 'CORRUPT');
    }
    this.emitTelemetry();
  }

  public setShowcaseAngle(angle: ShowcaseCameraAngle): void {
    this.cameraSystem.setShowcaseAngle(angle);
    this.emitTelemetry();
  }

  public setDiagnosticsEnabled(enabled: boolean): void {
    this.diagnosticsEnabled = enabled;
    if (enabled) {
      this.emitTelemetry();
    }
  }

  public requestScreenshot(label = 'capture'): void {
    this.pendingScreenshotLabel = label;
  }

  private recountNormalMappedMaterials(): void {
    const seen = new Set<THREE.Material>();
    let count = 0;
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (seen.has(mat)) continue;
        seen.add(mat);
        const stdMat = mat as THREE.MeshStandardMaterial;
        if (stdMat.normalMap) {
          count++;
        }
      }
    });
    this.normalMappedMaterialCount = count;
  }

  private captureWebGLScreenshot(label: string): void {
    try {
      const dataUrl = this.renderer.domElement.toDataURL('image/png');
      const link = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const safeLabel = label.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
      link.download = `nexus_${this.raceConfig.trackId}_${this.raceConfig.vehicleId}_${this.reality.state.toLowerCase()}_${this.raceConfig.graphicsQuality}_${safeLabel}_${stamp}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      // Ignore download errors if browser blocks automated click
    }
  }

  public async toggleMute(): Promise<boolean> {
    await this.audio.unlock();
    const muted = this.audio.toggleMute();
    this.emitTelemetry();
    return muted;
  }

  public async exportVehicleGLB(): Promise<void> {
    const player = this.raceDirector.playerActor;
    if (!player) return;
    await this.modelLoader.exportToGLB(player.model.root, `${player.spec.id}.glb`);
  }

  public async importVehicleGLB(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      const nextModel = await this.modelLoader.loadVehicleGLB(url, 4.65);
      const prevCustom = this.customPlayerModel;
      this.customPlayerModel = nextModel;
      const player = this.raceDirector.playerActor;
      if (player) {
        const oldModel = player.model;
        this.scene.remove(oldModel.root);
        disposeObjectSubtree(oldModel.root, { disposeTextures: oldModel === prevCustom });
        player.model = nextModel;
        player.model.root.position.copy(player.physics.position);
        player.model.root.quaternion.copy(player.physics.quaternion);
        this.scene.add(player.model.root);
      } else if (prevCustom) {
        disposeObjectSubtree(prevCustom.root, { disposeTextures: true });
      }
    } finally {
      URL.revokeObjectURL(url);
      this.recountNormalMappedMaterials();
    }
  }

  private setPhase(next: GamePhase): void {
    this.phase = next;
    this.callbacks.onPhaseChange?.(next);
  }

  private getAudioSceneState(): AudioSceneState {
    switch (this.phase) {
      case 'menu':
        return 'menu';
      case 'prep':
        return 'prep';
      case 'countdown':
        return 'countdown';
      case 'paused':
        return 'paused';
      case 'finished':
      case 'results':
        if (this.latestResults?.outcome === 'victory' || this.latestResults?.outcome === 'practice_complete') {
          return 'victory';
        }
        return this.raceDirector.playerActor?.position === 1 ? 'victory' : 'defeat';
      case 'racing':
      default:
        return 'race';
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleMuteHotkey);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleMuteHotkey = (e: KeyboardEvent): void => {
    if (e.code === 'KeyM' && !e.repeat) {
      void this.toggleMute();
    }
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(1, this.mountEl.clientWidth);
    const height = Math.max(1, this.mountEl.clientHeight);
    this.cameraSystem.setAspect(width / height);
    this.postProcessing.resize(width, height);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost?.(false);
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const rawDt = this.clock.getDelta();
    if (rawDt > 0.0005 && rawDt < 0.25) {
      const rawMs = rawDt * 1000;
      this.lastFrameMs = rawMs;
      this.frameIntervalsMs.push(rawMs);
      if (this.frameIntervalsMs.length > 60) {
        this.frameIntervalsMs.shift();
      }
    }
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    const elapsed = this.clock.elapsedTime;

    const { input: polledInput, actions } = this.inputManager.poll();

    // Handle active gameplay / countdown / pause actions
    if (this.phase === 'racing' || this.phase === 'paused' || this.phase === 'countdown') {
      if (actions.pause) {
        this.togglePause();
      }
      if (this.phase === 'racing') {
        if (actions.camera) {
          this.cycleCamera();
          this.emitTelemetry();
        }
        if (actions.reality) {
          this.toggleReality();
        }
        if (actions.reset) {
          this.resetToTrack();
        }
      }
    }

    // Countdown timer state machine (3 -> 2 -> 1 -> GO!)
    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      const nextDisplay = this.countdownTimer > 2.2 ? 3 : this.countdownTimer > 1.2 ? 2 : this.countdownTimer > 0.2 ? 1 : 0;
      if (nextDisplay !== this.countdownValue) {
        this.countdownValue = nextDisplay;
        this.vehicleSynth.playCountdownBeep(nextDisplay as 3 | 2 | 1 | 0);
        this.emitTelemetry();
      }
      if (this.countdownTimer <= 0) {
        this.setPhase('racing');
        this.emitTelemetry();
      }
    }

    const isPaused = this.phase === 'paused';
    const isActiveRace = this.phase === 'racing';
    const isFinishedCoast = this.phase === 'finished';

    if (isActiveRace) {
      this.raceElapsedMs += dt * 1000;
    }

    let wallHitIntensity = 0;
    const player = this.raceDirector.playerActor;

    if (!isPaused && player) {
      if (isActiveRace || isFinishedCoast) {
        const stepRes = this.raceDirector.stepAll(
          dt,
          this.raceElapsedMs,
          this.track,
          this.raceConfig,
          this.reality.blend,
          polledInput,
          true
        );

        if (stepRes.playerReport) {
          this.latestWrongWay = stepRes.playerReport.wrongWay;
          wallHitIntensity = Math.max(stepRes.playerReport.wallHitIntensity, stepRes.playerCarImpact);

          if (wallHitIntensity > 0.18) {
            this.cameraSystem.addImpactShake(wallHitIntensity * 0.42);
            this.vehicleSynth.playWallImpact(wallHitIntensity);
            this.inputManager.triggerImpactFeedback(wallHitIntensity);
          }
          if (stepRes.playerReport.corruptBoostTriggered) {
            this.cameraSystem.addImpactShake(0.18);
            this.vehicleSynth.playRealityShift(true);
          }
          if (stepRes.playerReport.checkpointAdvanced && isActiveRace) {
            this.vehicleSynth.playCheckpointChime(stepRes.playerReport.lapCompleted);
          }
        }

        if (isActiveRace && stepRes.playerPositionChanged !== 0 && this.raceConfig.mode === 'race') {
          this.vehicleSynth.playOvertakeChime(stepRes.playerPositionChanged > 0);
        }

        // Race Finish Detection -> smooth 1.65s cinematic finish sweep -> Results Screen
        if (isActiveRace && stepRes.playerFinishedNow) {
          const trackDef = getTrackById(this.raceConfig.trackId);
          const victory = player.position === 1;
          this.latestResults = this.raceDirector.buildResultsSummary(
            victory ? 'victory' : 'defeat',
            this.raceConfig,
            trackDef.name,
            this.raceElapsedMs
          );
          this.finishTransitionTimer = 1.65;
          this.setPhase('finished');
          this.inputManager.setPreventGameKeys(false);
          this.vehicleSynth.playRaceFinishStinger(victory);
          this.emitTelemetry();
        }

        if (isFinishedCoast) {
          this.finishTransitionTimer -= dt;
          if (this.finishTransitionTimer <= 0) {
            this.setPhase('results');
            this.emitTelemetry();
          }
        }
      }

      this.reality.update(dt);
      this.track.update(elapsed, this.reality.blend);
      this.scenery.update(elapsed, this.reality.blend);
      this.lighting.update(player.physics.position, this.reality.blend, player.physics.heading);
      this.particles.update(
        dt,
        player.physics.position,
        player.physics.heading,
        isActiveRace || isFinishedCoast ? player.physics.speedNormalized : 0,
        isActiveRace ? player.physics.driftIntensity : 0,
        wallHitIntensity
      );
    }

    // Camera choreography per centralized game state
    if (player) {
      const cameraRole: CameraStageRole =
        this.phase === 'menu' || this.phase === 'prep' || this.phase === 'results'
          ? 'menu'
          : this.phase === 'countdown'
            ? 'countdown'
            : this.phase === 'finished'
              ? 'finished'
              : 'race';

      const countdownProgress =
        this.phase === 'countdown'
          ? THREE.MathUtils.clamp(1 - this.countdownTimer / 3.2, 0, 1)
          : 1;

      this.cameraSystem.update(
        dt,
        player.physics.position,
        player.physics.quaternion,
        player.physics.speedNormalized,
        player.physics.steerInputSmoothed,
        cameraRole,
        countdownProgress
      );

      // Engine synth active only while racing / revving at countdown; silent in menu/pause/results
      const engineActive = this.phase === 'racing';
      const idleHum = this.phase === 'countdown';
      const throttleForAudio =
        this.phase === 'countdown'
          ? polledInput.throttle * 0.65
          : this.phase === 'racing'
            ? polledInput.throttle
            : 0;
      const rpmForAudio =
        this.phase === 'countdown'
          ? 0.22 + polledInput.throttle * 0.55
          : player.physics.rpmNormalized;

      this.vehicleSynth.update(
        rpmForAudio,
        player.physics.speedNormalized,
        throttleForAudio,
        player.physics.driftIntensity,
        engineActive,
        idleHum
      );
    }

    this.dynamicMusic.update(
      player?.physics.speedNormalized ?? 0,
      this.reality.blend,
      this.getAudioSceneState()
    );

    const telemetryInterval =
      this.phase === 'racing' || this.phase === 'countdown' || this.phase === 'finished'
        ? 0.05
        : this.diagnosticsEnabled
          ? 0.16
          : 0.25;
    this.telemetryAccumulator += dt;
    if (this.telemetryAccumulator >= telemetryInterval) {
      this.telemetryAccumulator = 0;
      this.emitTelemetry();
    }

    const renderT0 = performance.now();
    this.postProcessing.render(
      this.phase,
      player?.physics.speedNormalized ?? 0,
      this.reality.blend
    );
    this.lastRenderTimeMs = performance.now() - renderT0;

    if (this.pendingScreenshotLabel !== null) {
      const label = this.pendingScreenshotLabel;
      this.pendingScreenshotLabel = null;
      this.captureWebGLScreenshot(label);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private buildDiagnosticsSnapshot(): RenderDiagnosticsSnapshot {
    const pp = this.postProcessing.getDiagnosticsInfo();
    const avgMs =
      this.frameIntervalsMs.length > 0
        ? this.frameIntervalsMs.reduce((acc, v) => acc + v, 0) / this.frameIntervalsMs.length
        : this.lastFrameMs;
    const fpsCurrent = this.lastFrameMs > 0.1 ? Math.round(1000 / this.lastFrameMs) : 0;
    const fpsAverage = avgMs > 0.1 ? Math.round(1000 / avgMs) : 0;

    const perfMem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
    const jsHeapMb =
      typeof perfMem?.usedJSHeapSize === 'number'
        ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10
        : null;

    return {
      fpsCurrent,
      fpsAverage,
      frameTimeMs: Math.round(this.lastFrameMs * 10) / 10,
      renderTimeMs: Math.round(this.lastRenderTimeMs * 100) / 100,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometriesMemory: this.renderer.info.memory.geometries,
      texturesMemory: this.renderer.info.memory.textures,
      jsHeapMb,
      effectiveDpr: Math.round(pp.effectiveDpr * 100) / 100,
      quality: this.raceConfig.graphicsQuality,
      shadowMapSize: pp.shadowMapSize,
      bloomActive: pp.bloomActive,
      gtaoActive: pp.gtaoActive,
      cinematicActive: pp.cinematicActive,
      normalMappedMaterials: this.normalMappedMaterialCount,
      gpuRenderer: this.gpuRenderer,
      showcaseAngle: this.cameraSystem.showcaseAngle,
    };
  }

  private emitTelemetry(): void {
    const latest = this.inputManager.getLatestInput();
    const player = this.raceDirector.playerActor;
    const trackDef = getTrackById(this.raceConfig.trackId);
    const vehicleSpec = getVehicleById(this.raceConfig.vehicleId);
    const standings = this.raceDirector.getStandingsSnapshots();

    this.callbacks.onTelemetry({
      phase: this.phase,
      mode: this.raceConfig.mode,
      trackId: trackDef.id,
      trackName: trackDef.name,
      vehicleId: vehicleSpec.id,
      vehicleName: vehicleSpec.name,
      countdownValue: this.countdownValue,
      speedKmh: player?.physics.speedKmh ?? 0,
      speedNormalized: player?.physics.speedNormalized ?? 0,
      rpmNormalized: player?.physics.rpmNormalized ?? 0.18,
      gear: player?.physics.gear ?? 1,
      isDrifting: player?.physics.isDrifting ?? false,
      driftIntensity: player?.physics.driftIntensity ?? 0,
      throttle: latest.throttle,
      brake: latest.brake,
      steer: player?.physics.steerInputSmoothed ?? 0,
      lap: Math.min(player?.collision.currentLap ?? 1, this.raceConfig.laps),
      totalLaps: this.raceConfig.laps,
      checkpoint: player?.collision.currentCheckpoint ?? 0,
      totalCheckpoints: trackDef.checkpointCount,
      trackProgress: player?.trackProgress ?? 0,
      lapTimeMs: player ? Math.max(0, this.raceElapsedMs - player.collision.lapStartTimeMs) : 0,
      bestLapMs: player?.collision.bestLapMs ?? null,
      lastLapMs: player?.collision.lastLapMs ?? null,
      totalTimeMs: this.raceElapsedMs,
      playerRank: player?.position ?? 1,
      totalParticipants: standings.length,
      standings,
      minimapPath: this.raceDirector.minimapPath,
      realityState: this.reality.state,
      realityBlend: this.reality.blend,
      cameraMode: this.cameraSystem.mode,
      audioEnabled: !this.audio.isMuted(),
      musicIntensityLabel: this.dynamicMusic.getIntensityLabel(),
      wrongWay: this.latestWrongWay,
      paused: this.phase === 'paused',
      activeModality: this.inputManager.getActiveModality(),
      gamepadConnected: this.inputManager.gamepad.getStatus().connected,
      mobilePaired: this.inputManager.getPairingInfo().status === 'paired',
      graphicsQuality: this.raceConfig.graphicsQuality,
      diagnostics: this.buildDiagnosticsSnapshot(),
      results: this.latestResults,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleMuteHotkey);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.inputManager.dispose();
    this.raceDirector.clearParticipants(this.scene, false);
    if (this.customPlayerModel) {
      disposeObjectSubtree(this.customPlayerModel.root, { disposeTextures: true });
      this.customPlayerModel = null;
    }
    disposeObjectSubtree(this.scene);

    if (this.envTex) {
      this.envTex.dispose();
      this.envTex = null;
    }
    this.textures.dispose();
    this.audio.dispose();
    this.postProcessing.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.mountEl) {
      this.mountEl.removeChild(this.renderer.domElement);
    }
  }
}
