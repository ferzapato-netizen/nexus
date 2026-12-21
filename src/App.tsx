import { useEffect, useRef, useState } from 'react';
import { GameEngine } from './engine/GameEngine';
import { readSavedGraphicsQuality } from './engine/PostProcessingPipeline';
import {
  GamePhase,
  GraphicsQuality,
  RaceConfig,
  TelemetrySnapshot,
  WebGLContextStatus,
} from './types/game';
import { getDefaultVehicle } from './game/data/vehicles';
import { getDefaultTrack } from './game/data/tracks';
import { MainMenuOverlay } from './ui/MainMenuOverlay';
import { RaceHUD } from './ui/RaceHUD';
import { ResultsOverlay } from './ui/ResultsOverlay';
import { ControlSettingsModal } from './ui/ControlSettingsModal';
import { MobileControllerPage } from './ui/MobileControllerPage';
import { DiagnosticOverlay } from './ui/DiagnosticOverlay';
import { GlbImportModal } from './ui/GlbImportModal';
import { CustomVehicleMeta, customVehicleStore } from './assets3d/CustomVehicleStore';
import { DEFAULT_GLB_NORMALIZATION, GlbNormalizationConfig } from './assets3d/ModelLoader';
import { LanMultiplayerClient } from './net/LanMultiplayerClient';
import { LanRoomState } from './types/multiplayer';

const DEFAULT_QUALITY = readSavedGraphicsQuality();

const DEFAULT_CONFIG: RaceConfig = {
  mode: 'race',
  trackId: getDefaultTrack().id,
  vehicleId: getDefaultVehicle().id,
  laps: 3,
  botCount: 3,
  difficulty: 'normal',
  playerGridOrder: 'back',
  initialReality: 'STABLE',
  graphicsQuality: DEFAULT_QUALITY,
};

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  phase: 'menu',
  mode: 'race',
  trackId: DEFAULT_CONFIG.trackId,
  trackName: getDefaultTrack().name,
  vehicleId: DEFAULT_CONFIG.vehicleId,
  vehicleName: getDefaultVehicle().name,
  countdownValue: 3,
  speedKmh: 0,
  speedNormalized: 0,
  rpmNormalized: 0.18,
  gear: 1,
  isDrifting: false,
  driftIntensity: 0,
  throttle: 0,
  brake: 0,
  steer: 0,
  lap: 1,
  totalLaps: 3,
  checkpoint: 0,
  totalCheckpoints: 8,
  trackProgress: 0,
  lapTimeMs: 0,
  bestLapMs: null,
  lastLapMs: null,
  totalTimeMs: 0,
  playerRank: 1,
  totalParticipants: 1,
  standings: [],
  minimapPath: [],
  realityState: 'STABLE',
  realityBlend: 0,
  cameraMode: 'chase',
  audioEnabled: true,
  musicIntensityLabel: 'CATEDRAL NOCTURNA // MENÚ',
  wrongWay: false,
  paused: false,
  activeModality: 'keyboard',
  gamepadConnected: false,
  mobilePaired: false,
  graphicsQuality: DEFAULT_QUALITY,
  diagnostics: {
    fpsCurrent: 0,
    fpsAverage: 0,
    frameTimeMs: 0,
    renderTimeMs: 0,
    drawCalls: 0,
    triangles: 0,
    geometriesMemory: 0,
    texturesMemory: 0,
    jsHeapMb: null,
    effectiveDpr: 1,
    quality: DEFAULT_QUALITY,
    shadowMapSize: 1024,
    bloomActive: true,
    gtaoActive: false,
    cinematicActive: true,
    normalMappedMaterials: 0,
    gpuRenderer: 'WebGL2',
    showcaseAngle: 'orbit',
    contextState: 'ready',
    contextLossCount: 0,
    bloomScale: 0.5,
    aoScale: 0,
    estimatedPostVramMb: 0,
    postFallbackActive: false,
  },
  results: null,
  splitScreen: false,
  lanRoomCode: null,
};

function MainGameView() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [phase, setPhase] = useState<GamePhase>('menu');
  const [config, setConfig] = useState<RaceConfig>(DEFAULT_CONFIG);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [contextStatus, setContextStatus] = useState<WebGLContextStatus>({
    state: 'ready',
    lossCount: 0,
  });
  const [engineNonce, setEngineNonce] = useState(0);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  const [customVehicles, setCustomVehicles] = useState<CustomVehicleMeta[]>([]);
  const [activeCustomVehicleId, setActiveCustomVehicleId] = useState<string | null>(null);
  const [glbModal, setGlbModal] = useState<{
    id?: string;
    name: string;
    buffer: ArrayBuffer;
    normalization?: GlbNormalizationConfig;
    isEditing: boolean;
  } | null>(null);

  const [lanRoom, setLanRoom] = useState<LanRoomState | null>(null);
  const [lanPlayerId, setLanPlayerId] = useState<string | null>(null);
  const [lanError, setLanError] = useState<string | null>(null);
  const lanClientRef = useRef<LanMultiplayerClient | null>(null);
  if (!lanClientRef.current) {
    lanClientRef.current = new LanMultiplayerClient({
      onRoomChange: (room, playerId) => {
        setLanRoom(room);
        setLanPlayerId(playerId);
        if (room) setLanError(null);
      },
      onRaceCountdown: (room, countdownMs) => {
        const pid = lanClientRef.current?.playerId;
        if (pid && lanClientRef.current) {
          void engineRef.current?.startLanSession(room, pid, lanClientRef.current, countdownMs);
        }
      },
      onRealityChanged: (state) => {
        engineRef.current?.applyRemoteReality(state);
      },
      onError: (msg) => setLanError(msg),
    });
  }

  useEffect(() => {
    customVehicleStore
      .listMeta()
      .then((list) => setCustomVehicles(list))
      .catch(() => {});
    return () => {
      lanClientRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    setContextStatus({ state: 'ready', lossCount: 0 });
    let engine: GameEngine | null = null;
    try {
      engine = new GameEngine(mount, {
        onTelemetry: (snap) => setTelemetry(snap),
        onPhaseChange: (nextPhase) => setPhase(nextPhase),
        onContextStateChange: (status) => setContextStatus(status),
      });
      engineRef.current = engine;
      setConfig(engine.getConfig());
      engine.setDiagnosticsEnabled(diagnosticsOpen);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo inicializar WebGL2 en este navegador.';
      setContextStatus({
        state: 'failed',
        lossCount: 1,
        reason: msg,
      });
    }

    return () => {
      if (engine) {
        engine.dispose();
      }
      engineRef.current = null;
    };
  }, [engineNonce]);

  const handleSafeRestartEngine = (forceQuality?: GraphicsQuality) => {
    if (forceQuality) {
      try {
        localStorage.setItem('nexus_graphics_quality_v1', forceQuality);
      } catch {
        // Ignore storage errors
      }
      setConfig((prev) => ({ ...prev, graphicsQuality: forceQuality }));
    }
    setPhase('menu');
    setEngineNonce((n) => n + 1);
  };

  useEffect(() => {
    engineRef.current?.setDiagnosticsEnabled(diagnosticsOpen);
  }, [diagnosticsOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'F3') {
        e.preventDefault();
        setDiagnosticsOpen((prev) => !prev);
      } else if (e.code === 'F9') {
        e.preventDefault();
        engineRef.current?.requestScreenshot('manual');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateConfig = (partial: Partial<RaceConfig>) => {
    if (partial.vehicleId) {
      setActiveCustomVehicleId(null);
    }
    setConfig((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.updateConfig(next);
      return next;
    });
  };

  const handleOpenImportGLB = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const cleanName = file.name.replace(/\.(glb|gltf)$/i, '').toUpperCase().slice(0, 42) || 'VEHÍCULO GLB';
    setGlbModal({
      name: cleanName,
      buffer,
      normalization: DEFAULT_GLB_NORMALIZATION,
      isEditing: false,
    });
  };

  const handleSaveGlbModal = async (payload: { name: string; normalization: GlbNormalizationConfig }) => {
    if (!glbModal) return;
    try {
      const savedMeta = await customVehicleStore.save({
        id: glbModal.id,
        name: payload.name,
        buffer: glbModal.buffer,
        normalization: payload.normalization,
      });
      const list = await customVehicleStore.listMeta();
      setCustomVehicles(list);
      if (glbModal.isEditing && glbModal.id === activeCustomVehicleId) {
        engineRef.current?.updateActiveCustomVehicleNormalization(
          savedMeta.id,
          savedMeta.normalization,
          savedMeta.name
        );
      } else {
        const full = await customVehicleStore.get(savedMeta.id);
        if (full) {
          await engineRef.current?.selectCustomVehicle(full);
          setActiveCustomVehicleId(full.id);
        }
      }
      setGlbModal(null);
    } catch (err) {
      console.error('Error guardando vehículo GLB:', err);
    }
  };

  const handleSelectCustomVehicle = async (id: string) => {
    const record = await customVehicleStore.get(id);
    if (!record) return;
    await engineRef.current?.selectCustomVehicle(record);
    setActiveCustomVehicleId(record.id);
    if (lanRoom) {
      lanClientRef.current?.setVehicle(record.id, record.name);
    }
  };

  const handleEditCustomVehicle = async (id: string) => {
    const record = await customVehicleStore.get(id);
    if (!record) return;
    setGlbModal({
      id: record.id,
      name: record.name,
      buffer: record.buffer,
      normalization: record.normalization,
      isEditing: true,
    });
  };

  const handleRenameCustomVehicle = async (id: string, name: string) => {
    const updated = await customVehicleStore.rename(id, name);
    if (updated) {
      const list = await customVehicleStore.listMeta();
      setCustomVehicles(list);
      if (activeCustomVehicleId === id) {
        engineRef.current?.updateActiveCustomVehicleNormalization(
          id,
          updated.normalization,
          updated.name
        );
      }
    }
  };

  const handleDeleteCustomVehicle = async (id: string) => {
    await customVehicleStore.remove(id);
    const list = await customVehicleStore.listMeta();
    setCustomVehicles(list);
    if (activeCustomVehicleId === id) {
      setActiveCustomVehicleId(null);
      engineRef.current?.updateConfig({ vehicleId: getDefaultVehicle().id });
    }
  };

  const openControls = () => {
    if (phase === 'racing' || phase === 'countdown') {
      engineRef.current?.setPaused(true);
    }
    setControlsOpen(true);
  };

  const isMenuOrPrep = phase === 'menu' || phase === 'prep';

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#05060a]">
      {/* Isolated WebGL mount container */}
      <div ref={canvasMountRef} className="w-full h-full" />

      {contextStatus.state !== 'ready' && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center bg-[#05060a]/95 text-[#eef2f6]">
          <div className="text-center max-w-md px-6 py-6 bg-[#0a0e19] border border-white/15 rounded-md shadow-2xl space-y-4">
            <h2 className="font-display text-xl font-bold">
              {contextStatus.state === 'failed'
                ? 'Fallo del motor gráfico WebGL'
                : contextStatus.state === 'restoring'
                  ? 'Reconstruyendo motor gráfico'
                  : 'Contexto gráfico interrumpido'}
            </h2>
            <p className="text-sm text-[#9fb0c4]">
              {contextStatus.state === 'failed'
                ? contextStatus.reason ||
                  'El controlador gráfico no pudo restaurar el contexto WebGL2 automáticamente.'
                : contextStatus.state === 'restoring'
                  ? 'Recreando entorno PBR, texturas procedurales, sombras y postprocesamiento...'
                  : 'La simulación se ha pausado de forma segura para conservar tu progreso mientras el navegador restaura WebGL.'}
            </p>
            {contextStatus.lossCount > 0 && (
              <div className="text-xs font-mono-tech text-[#7f92a8]">
                Interrupciones en esta sesión: {contextStatus.lossCount}
                {contextStatus.lossCount >= 2 && contextStatus.state !== 'failed'
                  ? ' · Se reducirá un nivel de calidad para estabilizar la GPU.'
                  : ''}
              </div>
            )}
            {contextStatus.state === 'failed' && (
              <div className="flex flex-col sm:flex-row gap-2 justify-center pt-1">
                <button
                  type="button"
                  onClick={() => handleSafeRestartEngine('low')}
                  className="px-4 py-2 rounded bg-[#00ff9d] text-[#05060a] font-display font-bold text-xs cursor-pointer hover:bg-[#33ffb1]"
                >
                  Reintentar en Perfil Bajo
                </button>
                <button
                  type="button"
                  onClick={() => handleSafeRestartEngine()}
                  className="px-4 py-2 rounded bg-[#141c2e] border border-white/20 text-[#eef2f6] font-display font-bold text-xs cursor-pointer hover:border-white/40"
                >
                  Reiniciar sesión
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {isMenuOrPrep && (
        <MainMenuOverlay
          phase={phase}
          config={config}
          telemetry={telemetry}
          customVehicles={customVehicles}
          activeCustomVehicleId={activeCustomVehicleId}
          inputManager={engineRef.current?.inputManager ?? null}
          musicPlayer={engineRef.current?.musicPlayer ?? null}
          lanClient={lanClientRef.current!}
          lanRoom={lanRoom}
          lanPlayerId={lanPlayerId}
          lanError={lanError}
          onStartQuick={() => void engineRef.current?.startSession(config)}
          onStartSplitScreen={(opts) => {
            void (async () => {
              const p2Record = opts.player2CustomId
                ? await customVehicleStore.get(opts.player2CustomId)
                : null;
              await engineRef.current?.startSplitScreenSession({
                player2VehicleId: opts.player2VehicleId,
                player2CustomRecord: p2Record,
                botCount: opts.botCount,
              });
            })();
          }}
          onUpdateConfig={handleUpdateConfig}
          onEnterPrep={() => engineRef.current?.setMenuPhase('prep')}
          onExitPrep={() => engineRef.current?.setMenuPhase('menu')}
          onImportGLB={(file) => void handleOpenImportGLB(file)}
          onSelectCustomVehicle={(id) => void handleSelectCustomVehicle(id)}
          onEditCustomVehicle={(id) => void handleEditCustomVehicle(id)}
          onRenameCustomVehicle={(id, name) => void handleRenameCustomVehicle(id, name)}
          onDeleteCustomVehicle={(id) => void handleDeleteCustomVehicle(id)}
          onOpenControls={openControls}
          onOpenDiagnostics={() => setDiagnosticsOpen((prev) => !prev)}
          onToggleMute={() => void engineRef.current?.toggleMute()}
          onUiSound={(kind) => void engineRef.current?.unlockAndPlayUiSfx(kind)}
        />
      )}

      {(phase === 'countdown' || phase === 'racing' || phase === 'paused' || phase === 'finished') && (
        <RaceHUD
          telemetry={telemetry}
          musicPlayer={engineRef.current?.musicPlayer ?? null}
          onToggleMute={() => void engineRef.current?.toggleMute()}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onToggleReality={() => engineRef.current?.toggleReality()}
          onResetTrack={() => engineRef.current?.resetToTrack()}
          onExportGLB={() => void engineRef.current?.exportVehicleGLB()}
          onTogglePause={() => engineRef.current?.togglePause()}
          onRestartRace={() => void engineRef.current?.restartSession()}
          onFinishPractice={() => engineRef.current?.finishPracticeSession()}
          onFinishSplitEarly={() => engineRef.current?.finishSplitScreenEarly()}
          onAbandonToMenu={() => {
            if (lanRoom) {
              lanClientRef.current?.leaveRoom();
            }
            engineRef.current?.returnToMenu();
          }}
          onAbandonToResults={() => engineRef.current?.abandonRaceToResults()}
          onOpenControls={openControls}
          onOpenDiagnostics={() => setDiagnosticsOpen((prev) => !prev)}
          onChangeQuality={(graphicsQuality) => handleUpdateConfig({ graphicsQuality })}
        />
      )}

      {phase === 'results' && telemetry.results && (
        <ResultsOverlay
          results={telemetry.results}
          onRetry={() => void engineRef.current?.restartSession()}
          onReturnMenu={() => engineRef.current?.returnToMenu()}
        />
      )}

      {controlsOpen && engineRef.current && (
        <ControlSettingsModal
          inputManager={engineRef.current.inputManager}
          onClose={() => setControlsOpen(false)}
        />
      )}

      {diagnosticsOpen && (
        <DiagnosticOverlay
          telemetry={telemetry}
          onChangeQuality={(graphicsQuality) => handleUpdateConfig({ graphicsQuality })}
          onChangeVehicle={(vehicleId) => handleUpdateConfig({ vehicleId })}
          onChangeTrack={(trackId) => handleUpdateConfig({ trackId })}
          onChangeReality={(state) => engineRef.current?.setRealityState(state)}
          onChangeShowcaseAngle={(angle) => engineRef.current?.setShowcaseAngle(angle)}
          onCaptureScreenshot={(label) => engineRef.current?.requestScreenshot(label)}
          onSimulateContextLoss={() => engineRef.current?.simulateContextLossForTesting() ?? false}
          onClose={() => setDiagnosticsOpen(false)}
        />
      )}
      {glbModal && (
        <GlbImportModal
          initialName={glbModal.name}
          buffer={glbModal.buffer}
          initialNormalization={glbModal.normalization}
          isEditing={glbModal.isEditing}
          onSave={(payload) => void handleSaveGlbModal(payload)}
          onCancel={() => setGlbModal(null)}
        />
      )}
    </main>
  );
}

export default function App() {
  const isControllerRoute =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/controller');

  if (isControllerRoute) {
    return <MobileControllerPage />;
  }

  return <MainGameView />;
}
