import React, { useState } from 'react';
import {
  Activity,
  Camera,
  Download,
  Flag,
  Gamepad2,
  Home,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GraphicsQuality, TelemetrySnapshot } from '../types/game';
import { MusicPlayer } from '../audio/MusicPlayer';
import { MusicPlayerWidget } from './MusicPlayerWidget';

interface RaceHUDProps {
  telemetry: TelemetrySnapshot;
  musicPlayer: MusicPlayer | null;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onToggleReality: () => void;
  onResetTrack: () => void;
  onExportGLB: () => void;
  onTogglePause: () => void;
  onRestartRace: () => void;
  onFinishPractice: () => void;
  onFinishSplitEarly: () => void;
  onAbandonToMenu: () => void;
  onAbandonToResults: () => void;
  onOpenControls: () => void;
  onOpenDiagnostics: () => void;
  onChangeQuality: (quality: GraphicsQuality) => void;
}

function formatLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function formatModalityLabel(modality: TelemetrySnapshot['activeModality']): string {
  switch (modality) {
    case 'xbox':
      return 'Mando Xbox';
    case 'mobile-motion':
      return 'Móvil (Volante)';
    case 'mobile-touch':
      return 'Móvil (Táctil)';
    default:
      return 'Teclado';
  }
}

export const RaceHUD: React.FC<RaceHUDProps> = ({
  telemetry,
  musicPlayer,
  onToggleMute,
  onCycleCamera,
  onToggleReality,
  onResetTrack,
  onExportGLB,
  onTogglePause,
  onRestartRace,
  onFinishPractice,
  onFinishSplitEarly,
  onAbandonToMenu,
  onAbandonToResults,
  onOpenControls,
  onOpenDiagnostics,
  onChangeQuality,
}) => {
  const [confirmLeave, setConfirmLeave] = useState(false);

  const isCorrupt = telemetry.realityState === 'CORRUPT';
  const isRaceMode = telemetry.mode === 'race';
  const isCountdown = telemetry.phase === 'countdown';
  const isFinishedTransition = telemetry.phase === 'finished';
  const isSplit = telemetry.splitScreen && Boolean(telemetry.player2);

  const rpmBars = 14;
  const activeBars = Math.round(telemetry.rpmNormalized * rpmBars);

  const minimapPointsAttr = telemetry.minimapPath
    .map((p) => `${(p.x * 116 + 10).toFixed(1)},${(p.z * 116 + 10).toFixed(1)}`)
    .join(' ');

  const openExitConfirm = () => {
    if (!telemetry.paused) {
      onTogglePause();
    }
    setConfirmLeave(true);
  };

  return (
    <div className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 md:p-5">
      {isSplit && (
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-[#00ff9d]/50 pointer-events-none"
        />
      )}

      {/* Top Row */}
      <div className="flex items-start justify-between gap-3">
        {/* P1 Top Telemetry (always left half) */}
        <div className="bg-[#06080f]/88 border border-[#00ff9d]/30 rounded px-3.5 py-2.5 min-w-[230px]">
          <div className="flex items-center justify-between gap-3 text-[11px] font-mono-tech text-[#9fb0c4] mb-1">
            <span className="text-[#eef2f6] font-semibold">
              {isSplit ? (
                <span className="text-[#00ff9d]">P1 · {telemetry.vehicleName}</span>
              ) : (
                telemetry.trackName
              )}
              {telemetry.lanRoomCode && (
                <span className="ml-2 text-[#00ff9d]">LAN {telemetry.lanRoomCode}</span>
              )}
            </span>
            <span>
              {isRaceMode
                ? `Vuelta ${telemetry.lap}/${telemetry.totalLaps}`
                : `Práctica · V${telemetry.lap}`}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-4">
            {isRaceMode && (
              <div>
                <div className="text-[10px] text-[#8394a8]">Pos.</div>
                <div className="font-display text-xl font-bold text-[#00ff9d]">
                  {telemetry.playerRank}°
                  <span className="text-[11px] font-mono-tech text-[#8f9eb3] ml-0.5">
                    /{telemetry.totalParticipants}
                  </span>
                </div>
              </div>
            )}

            <div>
              <div className="text-[10px] text-[#8394a8]">Tiempo</div>
              <div className="font-mono-tech text-lg font-bold text-[#eef2f6]">
                {formatLapTime(telemetry.lapTimeMs)}
              </div>
            </div>

            <div className="text-right">
              <div className="text-[10px] text-[#8394a8]">Mejor</div>
              <div className="font-mono-tech text-xs font-medium text-[#00ff9d]">
                {formatLapTime(telemetry.bestLapMs)}
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between text-[10px] font-mono-tech text-[#8394a8]">
            <span>
              Control {telemetry.checkpoint + 1}/{telemetry.totalCheckpoints}
            </span>
            <span>{Math.round(telemetry.trackProgress * 100)}%</span>
          </div>
          <div className="mt-0.5 h-1 w-full bg-white/10 rounded overflow-hidden">
            <div
              className="h-full bg-[#00ff9d] transition-[width] duration-100"
              style={{ width: `${Math.round(telemetry.trackProgress * 100)}%` }}
            />
          </div>
        </div>

        {/* Center/Top-Right Global Controls Bar (ALWAYS clearly labeled PAUSA & MENÚ) */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center justify-end gap-1.5 pointer-events-auto">
            {!isSplit && (
              <>
                <button
                  type="button"
                  onClick={onOpenControls}
                  title="Configurar controles, Xbox y teléfono QR"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#06080f]/88 hover:bg-[#121622] border border-[#00ff9d]/30 text-xs font-medium text-[#eef2f6] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Gamepad2 className="w-3.5 h-3.5 text-[#00ff9d]" />
                  <span>{formatModalityLabel(telemetry.activeModality)}</span>
                </button>

                <button
                  type="button"
                  onClick={onCycleCamera}
                  title="Cambiar cámara (C)"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#06080f]/88 hover:bg-[#121622] border border-white/12 text-xs font-medium text-[#dce4ee] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>
                    {telemetry.cameraMode === 'chase'
                      ? 'Persecución'
                      : telemetry.cameraMode === 'hood'
                        ? 'Capó'
                        : 'Órbita'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onToggleReality}
                  title="Alternar estado de realidad (R)"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isCorrupt
                      ? 'bg-[#2b0916]/92 border-[#ff1e42]/60 text-[#ff8da1]'
                      : 'bg-[#06080f]/88 hover:bg-[#121622] border-white/12 text-[#00ff9d]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isCorrupt ? 'Corrupta' : 'Estable'}</span>
                </button>

                <button
                  type="button"
                  onClick={onResetTrack}
                  title="Reubicar en pista (Retroceso)"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#06080f]/88 hover:bg-[#121622] border border-white/12 text-xs font-medium text-[#dce4ee] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden xl:inline">Reubicar</span>
                </button>

                {!isRaceMode && (
                  <button
                    type="button"
                    onClick={onFinishPractice}
                    title="Terminar sesión de práctica"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#06080f]/88 hover:bg-[#121622] border border-white/15 text-xs font-medium text-[#eef2f6] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Flag className="w-3.5 h-3.5 text-[#00ff9d]" />
                    <span>Terminar</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onExportGLB}
                  title="Exportar vehículo procedural como .GLB"
                  className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#06080f]/88 hover:bg-[#121622] border border-white/12 text-xs font-medium text-[#dce4ee] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>.GLB</span>
                </button>
              </>
            )}

            {/* Labeled PAUSE button */}
            <button
              type="button"
              onClick={() => {
                setConfirmLeave(false);
                onTogglePause();
              }}
              title="Pausa (Esc)"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#06080f]/92 hover:bg-[#121622] border border-white/20 text-xs font-display font-bold text-[#eef2f6] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {telemetry.paused ? (
                <>
                  <Play className="w-3.5 h-3.5 text-[#00ff9d]" />
                  <span>REANUDAR</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5 text-[#00ff9d]" />
                  <span>PAUSA</span>
                </>
              )}
            </button>

            {/* Clearly labeled MENÚ button */}
            <button
              type="button"
              onClick={openExitConfirm}
              title="Volver al menú principal"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1b0a12]/92 hover:bg-[#2b0f1c] border border-[#ff1e42]/45 text-xs font-display font-bold text-[#ff8da1] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Home className="w-3.5 h-3.5" />
              <span>MENÚ</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              title="Silenciar / Activar audio (M)"
              className="inline-flex items-center justify-center p-1.5 bg-[#06080f]/88 hover:bg-[#121622] border border-white/12 text-[#dce4ee] rounded transition-colors cursor-pointer shrink-0"
            >
              {telemetry.audioEnabled ? (
                <Volume2 className="w-4 h-4 text-[#00ff9d]" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#ff4d6d]" />
              )}
            </button>
          </div>

          {/* Right Half: P2 Top Telemetry in Split-Screen, otherwise Standings + Minimap */}
          {isSplit && telemetry.player2 ? (
            <div className="bg-[#06080f]/88 border border-[#ff1e42]/45 rounded px-3.5 py-2.5 min-w-[230px]">
              <div className="flex items-center justify-between gap-3 text-[11px] font-mono-tech text-[#9fb0c4] mb-1">
                <span className="text-[#ff8da1] font-semibold">
                  P2 · {telemetry.player2.vehicleName}
                </span>
                <span>
                  Vuelta {telemetry.player2.lap}/{telemetry.totalLaps}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-4">
                <div>
                  <div className="text-[10px] text-[#8394a8]">Pos.</div>
                  <div className="font-display text-xl font-bold text-[#ff8da1]">
                    {telemetry.player2.rank}°
                    <span className="text-[11px] font-mono-tech text-[#8f9eb3] ml-0.5">
                      /{telemetry.totalParticipants}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-[#8394a8]">Mejor</div>
                  <div className="font-mono-tech text-xs font-medium text-[#ff8da1]">
                    {formatLapTime(telemetry.player2.bestLapMs)}
                  </div>
                </div>
              </div>

              <div className="mt-2 flex items-center justify-between text-[10px] font-mono-tech text-[#8394a8]">
                <span>
                  Control {telemetry.player2.checkpoint + 1}/{telemetry.totalCheckpoints}
                </span>
                <span>{Math.round(telemetry.player2.trackProgress * 100)}%</span>
              </div>
              <div className="mt-0.5 h-1 w-full bg-white/10 rounded overflow-hidden">
                <div
                  className="h-full bg-[#ff1e42] transition-[width] duration-100"
                  style={{ width: `${Math.round(telemetry.player2.trackProgress * 100)}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="hidden md:flex items-start gap-2.5">
              {isRaceMode && telemetry.standings.length > 1 && (
                <div className="bg-[#06080f]/88 border border-white/10 rounded px-3 py-2 space-y-1 min-w-[165px]">
                  {telemetry.standings.map((r) => (
                    <div
                      key={r.id}
                      className={`flex items-center justify-between gap-3 text-[11px] font-mono-tech ${
                        r.kind === 'human' ? 'text-[#00ff9d] font-bold' : 'text-[#9fb0c4]'
                      }`}
                    >
                      <span>
                        {r.position}° {r.name}
                      </span>
                      <span>V{Math.min(r.lap, telemetry.totalLaps)}</span>
                    </div>
                  ))}
                </div>
              )}

              {telemetry.minimapPath.length > 2 && (
                <div className="bg-[#06080f]/88 border border-white/10 rounded p-1.5">
                  <svg
                    width={136}
                    height={136}
                    viewBox="0 0 136 136"
                    aria-label="Minimapa del circuito"
                  >
                    <polygon
                      points={minimapPointsAttr}
                      fill="none"
                      stroke="rgba(220,234,255,0.28)"
                      strokeWidth={4}
                      strokeLinejoin="round"
                    />
                    {telemetry.standings.map((r) => (
                      <circle
                        key={r.id}
                        cx={r.normX * 116 + 10}
                        cy={r.normZ * 116 + 10}
                        r={r.kind === 'human' ? 4.5 : 3.2}
                        fill={r.kind === 'human' ? '#00ff9d' : '#ff1e42'}
                      />
                    ))}
                  </svg>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Countdown Callout */}
      {isCountdown && (
        <div className="self-center text-center">
          <div className="text-xs font-mono-tech tracking-[0.25em] text-[#9fb0c4] mb-1">
            PREPARADOS EN PARRILLA
          </div>
          <div
            className={`font-display text-7xl md:text-8xl font-extrabold tracking-tight ${
              telemetry.countdownValue === 0 ? 'text-[#00ff9d]' : 'text-[#eef2f6]'
            }`}
          >
            {telemetry.countdownValue === 0 ? '¡YA!' : telemetry.countdownValue}
          </div>
        </div>
      )}

      {/* Split-Screen Partial Finish Banners & Wrong Way Per Player */}
      {isSplit && telemetry.player2 && !telemetry.paused && !isCountdown && !isFinishedTransition && (
        <div className="grid grid-cols-2 gap-4 items-center">
          <div className="flex flex-col items-center gap-2">
            {telemetry.player1Finished && (
              <div className="bg-[#06080f]/90 border border-[#00ff9d]/60 rounded px-5 py-2.5 text-center pointer-events-auto">
                <div className="font-display text-lg font-bold text-[#00ff9d]">
                  P1 META CRUZADA · {telemetry.playerRank}°
                </div>
                <div className="text-[11px] font-mono-tech text-[#c8d4e3]">
                  Esperando a P2...
                </div>
                <button
                  type="button"
                  onClick={onFinishSplitEarly}
                  className="mt-1.5 px-3 py-1 rounded bg-[#00ff9d] text-[#05060a] text-[11px] font-bold cursor-pointer"
                >
                  Ver resultados ahora
                </button>
              </div>
            )}
            {telemetry.wrongWay && !telemetry.player1Finished && (
              <div className="bg-[#2a0712]/90 border border-[#ff1e42]/70 px-4 py-1.5 rounded font-display text-xs font-bold tracking-widest text-[#ff6b81]">
                P1 · DIRECCIÓN INVERSA
              </div>
            )}
          </div>
          <div className="flex flex-col items-center gap-2">
            {telemetry.player2.finished && (
              <div className="bg-[#06080f]/90 border border-[#ff1e42]/60 rounded px-5 py-2.5 text-center pointer-events-auto">
                <div className="font-display text-lg font-bold text-[#ff8da1]">
                  P2 META CRUZADA · {telemetry.player2.rank}°
                </div>
                <div className="text-[11px] font-mono-tech text-[#c8d4e3]">
                  Esperando a P1...
                </div>
                <button
                  type="button"
                  onClick={onFinishSplitEarly}
                  className="mt-1.5 px-3 py-1 rounded bg-[#ff1e42] text-white text-[11px] font-bold cursor-pointer"
                >
                  Ver resultados ahora
                </button>
              </div>
            )}
            {telemetry.player2.wrongWay && !telemetry.player2.finished && (
              <div className="bg-[#2a0712]/90 border border-[#ff1e42]/70 px-4 py-1.5 rounded font-display text-xs font-bold tracking-widest text-[#ff6b81]">
                P2 · DIRECCIÓN INVERSA
              </div>
            )}
          </div>
        </div>
      )}

      {/* Single-Player Wrong-Way Alert */}
      {!isSplit && telemetry.wrongWay && !telemetry.paused && !isCountdown && !isFinishedTransition && (
        <div className="self-center bg-[#2a0712]/90 border border-[#ff1e42]/70 px-5 py-2 rounded font-display text-sm font-bold tracking-widest text-[#ff6b81]">
          DIRECCIÓN INVERSA
        </div>
      )}

      {/* Cinematic Finish Line Banner */}
      {isFinishedTransition && (
        <div className="self-center text-center bg-[#06080f]/90 border border-[#00ff9d]/50 rounded px-7 py-4">
          <div className="font-display text-3xl font-bold tracking-wider text-[#00ff9d]">
            META CRUZADA
          </div>
          <div className="text-xs font-mono-tech text-[#c8d4e3] mt-1">
            {isSplit && telemetry.player2
              ? `P1: ${telemetry.playerRank}° · P2: ${telemetry.player2.rank}°`
              : `Posición final: ${telemetry.playerRank}° / ${telemetry.totalParticipants}`}
          </div>
        </div>
      )}

      {/* Pause Overlay with Integrated Music Player & Safe Leave Confirmation */}
      {telemetry.paused && (
        <div className="self-center pointer-events-auto bg-[#06080f]/96 border border-white/15 rounded-lg p-5 w-full max-w-md text-center space-y-3.5 max-h-[82vh] overflow-y-auto">
          <div>
            <div className="font-display text-xl font-bold tracking-wider text-[#eef2f6]">
              SIMULACIÓN EN PAUSA
            </div>
            <div className="text-xs font-mono-tech text-[#8f9eb3] mt-0.5">
              {isSplit
                ? `P1: ${telemetry.player1InputLabel ?? 'WASD'} · P2: ${telemetry.player2?.inputLabel ?? 'Flechas'}`
                : `Control activo: ${formatModalityLabel(telemetry.activeModality)}`}
            </div>
          </div>

          {!confirmLeave ? (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onTogglePause}
                className="w-full py-2.5 bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] font-display font-bold text-sm rounded cursor-pointer"
              >
                Reanudar carrera
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLeave(false);
                  onRestartRace();
                }}
                className="w-full py-2 bg-[#101522] hover:bg-[#161c2d] border border-white/15 text-sm font-medium text-[#eef2f6] rounded cursor-pointer"
              >
                Reiniciar carrera
              </button>

              {/* Compact Music Player directly accessible in Pause */}
              <div className="text-left">
                <MusicPlayerWidget musicPlayer={musicPlayer} compact />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onOpenControls}
                  className="py-2 bg-[#101522] hover:bg-[#161c2d] border border-white/15 text-xs font-medium text-[#eef2f6] rounded cursor-pointer"
                >
                  Controles / Mandos
                </button>
                <button
                  type="button"
                  onClick={onOpenDiagnostics}
                  className="py-2 bg-[#101522] hover:bg-[#161c2d] border border-white/12 text-xs font-medium text-[#00ff9d] rounded cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Diagnóstico (F3)</span>
                </button>
              </div>

              <div className="pt-1 border-t border-white/10">
                <div className="text-[11px] font-mono-tech text-[#8f9eb3] mb-1 text-left">
                  Calidad gráfica
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'low' as GraphicsQuality, label: 'Bajo' },
                      { id: 'medium' as GraphicsQuality, label: 'Medio' },
                      { id: 'high' as GraphicsQuality, label: 'Alto' },
                    ] as const
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onChangeQuality(q.id)}
                      className={`py-1.5 rounded text-xs font-display font-semibold border cursor-pointer ${
                        telemetry.graphicsQuality === q.id
                          ? 'bg-[#00ff9d] text-[#05060a] border-[#00ff9d]'
                          : 'bg-[#101522] border-white/12 text-[#c8d4e3] hover:border-white/25'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setConfirmLeave(true)}
                className="w-full py-2.5 bg-[#230912] hover:bg-[#340d1b] border border-[#ff1e42]/45 text-xs font-display font-bold text-[#ff8da1] rounded cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Regresar al menú principal</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3 pt-2 border-t border-white/10">
              <p className="text-xs text-[#d4dfec]">
                ¿Seguro que deseas volver al menú principal? Se limpiará la sesión actual sin perder tus vehículos .GLB ni tus ajustes guardados.
              </p>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmLeave(false);
                    onAbandonToMenu();
                  }}
                  className="w-full py-2.5 bg-[#ff1e42] hover:bg-[#ff3b5b] text-white font-display font-bold text-xs rounded cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>Confirmar salida al menú</span>
                </button>
                {isRaceMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmLeave(false);
                      onAbandonToResults();
                    }}
                    className="w-full py-2 bg-[#121726] hover:bg-[#1a2236] border border-white/15 text-xs text-[#c8d4e3] rounded cursor-pointer"
                  >
                    Ver clasificación parcial
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setConfirmLeave(false)}
                  className="w-full py-2 bg-transparent hover:bg-white/5 border border-white/10 text-xs text-[#9fb0c4] rounded cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom Row: Left = P1 Speedometer in Split-Screen (or Input Status in Single-Player), Right = P2 Speedometer (or P1 in Single-Player) */}
      <div className="flex items-end justify-between gap-4">
        {isSplit && telemetry.player2 ? (
          <>
            {/* Left Half Bottom: P1 Speedometer */}
            <div className="bg-[#06080f]/88 border border-[#00ff9d]/40 rounded px-4 py-2.5 min-w-[215px]">
              <div className="flex items-baseline justify-between gap-4">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono-tech text-3xl font-bold tracking-tight text-[#eef2f6]">
                    {telemetry.speedKmh}
                  </span>
                  <span className="text-[11px] font-mono-tech text-[#8394a8]">KM/H</span>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-[#8394a8]">Marcha</div>
                  <div className="font-display text-lg font-bold text-[#00ff9d]">
                    {telemetry.gear === 0 ? 'R' : telemetry.gear}
                  </div>
                </div>
              </div>
              <div className="mt-1.5 flex items-center gap-0.5">
                {Array.from({ length: rpmBars }).map((_, idx) => (
                  <div
                    key={idx}
                    className={`h-1.5 flex-1 rounded-xs ${
                      idx < activeBars ? (idx >= rpmBars - 3 ? 'bg-[#ff1e42]' : 'bg-[#00ff9d]') : 'bg-white/10'
                    }`}
                  />
                ))}
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] font-mono-tech text-[#9fb0c4]">
                <span>{telemetry.isDrifting ? 'DERRAPE' : telemetry.player1InputLabel ?? 'WASD'}</span>
                <span className="text-[#00ff9d]">P1</span>
              </div>
            </div>

            {/* Right Half Bottom: P2 Speedometer */}
            <div className="bg-[#06080f]/88 border border-[#ff1e42]/45 rounded px-4 py-2.5 min-w-[215px]">
              <div className="flex items-baseline justify-between gap-4">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-mono-tech text-3xl font-bold tracking-tight text-[#eef2f6]">
                    {telemetry.player2.speedKmh}
                  </span>
                  <span className="text-[11px] font-mono-tech text-[#8394a8]">KM/H</span>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-[#8394a8]">Marcha</div>
                  <div className="font-display text-lg font-bold text-[#ff8da1]">
                    {telemetry.player2.gear === 0 ? 'R' : telemetry.player2.gear}
                  </div>
                </div>
              </div>
              <div className="mt-1.5 h-1.5 w-full bg-white/10 rounded overflow-hidden">
                <div
                  className="h-full bg-[#ff1e42] transition-[width] duration-75"
                  style={{ width: `${Math.min(100, Math.round((telemetry.player2.speedKmh / 280) * 100))}%` }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] font-mono-tech text-[#9fb0c4]">
                <span>{telemetry.player2.isDrifting ? 'DERRAPE' : telemetry.player2.inputLabel}</span>
                <span className="text-[#ff8da1]">P2</span>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="hidden md:flex items-center gap-3 bg-[#06080f]/82 border border-white/10 rounded px-3.5 py-2 text-xs text-[#9fb0c4]">
              <span>{telemetry.vehicleName}</span>
              <span aria-hidden="true">·</span>
              <span>Control: {formatModalityLabel(telemetry.activeModality)}</span>
              <span aria-hidden="true">·</span>
              <span>{telemetry.gamepadConnected ? 'Mando detectado' : 'Mando libre'}</span>
            </div>

            <div className="bg-[#06080f]/88 border border-white/12 rounded px-5 py-3.5 min-w-[260px] ml-auto">
              <div className="flex items-baseline justify-between gap-4">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono-tech text-4xl font-bold tracking-tight text-[#eef2f6]">
                    {telemetry.speedKmh}
                  </span>
                  <span className="text-xs font-mono-tech text-[#8394a8]">KM/H</span>
                </div>

                <div className="text-right">
                  <div className="text-[11px] text-[#8394a8]">Marcha</div>
                  <div className="font-display text-xl font-bold text-[#00ff9d]">
                    {telemetry.gear === 0 ? 'R' : telemetry.gear}
                  </div>
                </div>
              </div>

              <div className="mt-2.5 flex items-center gap-1">
                {Array.from({ length: rpmBars }).map((_, idx) => {
                  const active = idx < activeBars;
                  const isRedline = idx >= rpmBars - 3;
                  return (
                    <div
                      key={idx}
                      className={`h-2 flex-1 rounded-xs transition-colors duration-75 ${
                        active
                          ? isRedline
                            ? 'bg-[#ff1e42]'
                            : 'bg-[#00ff9d]'
                          : 'bg-white/10'
                      }`}
                    />
                  );
                })}
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-3 text-[11px] font-mono-tech text-[#9fb0c4]">
                <span className="truncate max-w-[165px]">
                  {telemetry.isDrifting ? 'DERRAPE ACTIVO' : telemetry.musicIntensityLabel}
                </span>
                <span className={isCorrupt ? 'text-[#ff8da1]' : 'text-[#00ff9d]'}>
                  {isCorrupt ? 'CORRUPTA' : 'ESTABLE'}
                </span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
