import { useEffect, useRef, useState } from 'react';
import { GameEngine } from './engine/GameEngine';
import { detectDefaultQuality } from './engine/PostProcessingPipeline';
import { GamePhase, RaceConfig, TelemetrySnapshot } from './types/game';
import { getDefaultVehicle } from './game/data/vehicles';
import { getDefaultTrack } from './game/data/tracks';
import { MainMenuOverlay } from './ui/MainMenuOverlay';
import { RaceHUD } from './ui/RaceHUD';
import { ResultsOverlay } from './ui/ResultsOverlay';
import { ControlSettingsModal } from './ui/ControlSettingsModal';
import { MobileControllerPage } from './ui/MobileControllerPage';
import { DiagnosticOverlay } from './ui/DiagnosticOverlay';

const DEFAULT_QUALITY = detectDefaultQuality(false);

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
  },
  results: null,
};

function MainGameView() {
  const canvasMountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [phase, setPhase] = useState<GamePhase>('menu');
  const [config, setConfig] = useState<RaceConfig>(DEFAULT_CONFIG);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [contextLost, setContextLost] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new GameEngine(mount, {
      onTelemetry: (snap) => setTelemetry(snap),
      onPhaseChange: (nextPhase) => setPhase(nextPhase),
      onContextLost: (lost) => setContextLost(lost),
    });
    engineRef.current = engine;
    setConfig(engine.getConfig());

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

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
    setConfig((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.updateConfig(next);
      return next;
    });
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

      {contextLost && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#05060a]/90 text-[#eef2f6]">
          <div className="text-center max-w-md px-6">
            <h2 className="font-display text-xl font-bold mb-2">Contexto gráfico interrumpido</h2>
            <p className="text-sm text-[#9fb0c4]">
              Restaurando el motor WebGL de NEXUS SECTOR...
            </p>
          </div>
        </div>
      )}

      {isMenuOrPrep && (
        <MainMenuOverlay
          phase={phase}
          config={config}
          telemetry={telemetry}
          onStartQuick={() => void engineRef.current?.startSession(config)}
          onUpdateConfig={handleUpdateConfig}
          onEnterPrep={() => engineRef.current?.setMenuPhase('prep')}
          onExitPrep={() => engineRef.current?.setMenuPhase('menu')}
          onImportGLB={(file) => void engineRef.current?.importVehicleGLB(file)}
          onOpenControls={openControls}
          onOpenDiagnostics={() => setDiagnosticsOpen((prev) => !prev)}
          onToggleMute={() => void engineRef.current?.toggleMute()}
          onUiSound={(kind) => void engineRef.current?.unlockAndPlayUiSfx(kind)}
        />
      )}

      {(phase === 'countdown' || phase === 'racing' || phase === 'paused' || phase === 'finished') && (
        <RaceHUD
          telemetry={telemetry}
          onToggleMute={() => void engineRef.current?.toggleMute()}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onToggleReality={() => engineRef.current?.toggleReality()}
          onResetTrack={() => engineRef.current?.resetToTrack()}
          onExportGLB={() => void engineRef.current?.exportVehicleGLB()}
          onTogglePause={() => engineRef.current?.togglePause()}
          onRestartRace={() => void engineRef.current?.restartSession()}
          onFinishPractice={() => engineRef.current?.finishPracticeSession()}
          onAbandonToMenu={() => engineRef.current?.returnToMenu()}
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
          onClose={() => setDiagnosticsOpen(false)}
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
