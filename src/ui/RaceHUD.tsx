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

interface RaceHUDProps {
  telemetry: TelemetrySnapshot;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onToggleReality: () => void;
  onResetTrack: () => void;
  onExportGLB: () => void;
  onTogglePause: () => void;
  onRestartRace: () => void;
  onFinishPractice: () => void;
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
  onToggleMute,
  onCycleCamera,
  onToggleReality,
  onResetTrack,
  onExportGLB,
  onTogglePause,
  onRestartRace,
  onFinishPractice,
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

  const rpmBars = 14;
  const activeBars = Math.round(telemetry.rpmNormalized * rpmBars);

  const minimapPointsAttr = telemetry.minimapPath
    .map((p) => `${(p.x * 116 + 10).toFixed(1)},${(p.z * 116 + 10).toFixed(1)}`)
    .join(' ');

  return (
    <div className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 md:p-6">
      {/* Top Row: Telemetry (Left) & Controls + Minimap (Right) */}
      <div className="flex items-start justify-between gap-4">
        <div className="bg-[#06080f]/88 border border-white/12 rounded px-4 py-3 min-w-[260px]">
          <div className="flex items-center justify-between gap-4 text-xs font-mono-tech text-[#9fb0c4] mb-1.5">
            <span className="text-[#eef2f6] font-semibold">{telemetry.trackName}</span>
            <span>
              {isRaceMode
                ? `Vuelta ${telemetry.lap}/${telemetry.totalLaps}`
                : `Práctica · Vuelta ${telemetry.lap}`}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-5">
            {isRaceMode && (
              <div>
                <div className="text-[11px] text-[#8394a8]">Posición</div>
                <div className="font-display text-2xl font-bold text-[#00ff9d]">
                  {telemetry.playerRank}°
                  <span className="text-xs font-mono-tech text-[#8f9eb3] ml-1">
                    /{telemetry.totalParticipants}
                  </span>
                </div>
              </div>
            )}

            <div>
              <div className="text-[11px] text-[#8394a8]">Tiempo</div>
              <div className="font-mono-tech text-xl font-bold text-[#eef2f6]">
                {formatLapTime(telemetry.lapTimeMs)}
              </div>
            </div>

            <div className="text-right">
              <div className="text-[11px] text-[#8394a8]">Mejor vuelta</div>
              <div className="font-mono-tech text-sm font-medium text-[#00ff9d]">
                {formatLapTime(telemetry.bestLapMs)}
              </div>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between text-[11px] font-mono-tech text-[#8394a8]">
            <span>
              Control {telemetry.checkpoint + 1}/{telemetry.totalCheckpoints}
            </span>
            <span>{Math.round(telemetry.trackProgress * 100)}%</span>
          </div>
          <div className="mt-1 h-1 w-full bg-white/10 rounded overflow-hidden">
            <div
              className="h-full bg-[#00ff9d] transition-[width] duration-100"
              style={{ width: `${Math.round(telemetry.trackProgress * 100)}%` }}
            />
          </div>
        </div>

        {/* Top-Right Compact Controls Bar + Minimap */}
        <div className="flex flex-col items-end gap-2.5">
          <div className="flex flex-wrap items-center justify-end gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={onOpenControls}
              title="Configurar controles, Xbox y teléfono QR"
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#06080f]/88 hover:bg-[#121622] border border-[#00ff9d]/30 text-xs font-medium text-[#eef2f6] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Gamepad2 className="w-3.5 h-3.5 text-[#00ff9d]" />
              <span>{formatModalityLabel(telemetry.activeModality)}</span>
            </button>

            <button
              type="button"
              onClick={onCycleCamera}
              title="Cambiar cámara (C)"
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#06080f]/88 hover:bg-[#121622] border border-white/12 text-xs font-medium text-[#dce4ee] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
              className={`inline-flex items-center gap-1.5 px-3 py-2 border text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isCorrupt
                  ? 'bg-[#2b0916]/92 border-[#ff1e42]/60 text-[#ff8da1]'
                  : 'bg-[#06080f]/88 hover:bg-[#121622] border-white/12 text-[#00ff9d]'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isCorrupt ? 'Realidad: Corrupta' : 'Realidad: Estable'}</span>
            </button>

            <button
              type="button"
              onClick={onResetTrack}
              title="Reubicar en pista (Retroceso)"
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#06080f]/88 hover:bg-[#121622] border border-white/12 text-xs font-medium text-[#dce4ee] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Reubicar</span>
            </button>

            {!isRaceMode && (
              <button
                type="button"
                onClick={onFinishPractice}
                title="Terminar sesión de práctica"
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#06080f]/88 hover:bg-[#121622] border border-white/15 text-xs font-medium text-[#eef2f6] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Flag className="w-3.5 h-3.5 text-[#00ff9d]" />
                <span>Terminar práctica</span>
              </button>
            )}

            <button
              type="button"
              onClick={onExportGLB}
              title="Exportar vehículo procedural como .GLB"
              className="hidden xl:inline-flex items-center gap-1.5 px-3 py-2 bg-[#06080f]/88 hover:bg-[#121622] border border-white/12 text-xs font-medium text-[#dce4ee] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>.GLB</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setConfirmLeave(false);
                onTogglePause();
              }}
              title="Pausa (Esc)"
              className="inline-flex items-center justify-center p-2 bg-[#06080f]/88 hover:bg-[#121622] border border-white/12 text-[#dce4ee] rounded transition-colors cursor-pointer shrink-0"
            >
              {telemetry.paused ? (
                <Play className="w-4 h-4 text-[#00ff9d]" />
              ) : (
                <Pause className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              title="Silenciar / Activar audio (M)"
              className="inline-flex items-center justify-center p-2 bg-[#06080f]/88 hover:bg-[#121622] border border-white/12 text-[#dce4ee] rounded transition-colors cursor-pointer shrink-0"
            >
              {telemetry.audioEnabled ? (
                <Volume2 className="w-4 h-4 text-[#00ff9d]" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#ff4d6d]" />
              )}
            </button>
          </div>

          {/* Minimap & Live Standings (compact, non-obstructive) */}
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

      {/* Cinematic Finish Line Banner */}
      {isFinishedTransition && (
        <div className="self-center text-center bg-[#06080f]/88 border border-[#00ff9d]/50 rounded px-7 py-4">
          <div className="font-display text-3xl font-bold tracking-wider text-[#00ff9d]">
            META CRUZADA
          </div>
          <div className="text-xs font-mono-tech text-[#c8d4e3] mt-1">
            Posición final: {telemetry.playerRank}° / {telemetry.totalParticipants}
          </div>
        </div>
      )}

      {/* Pause Overlay with Safe Leave Confirmation */}
      {telemetry.paused && (
        <div className="self-center pointer-events-auto bg-[#06080f]/95 border border-white/15 rounded-lg p-6 w-full max-w-sm text-center space-y-4">
          <div className="font-display text-xl font-bold tracking-wider text-[#eef2f6]">
            SIMULACIÓN EN PAUSA
          </div>
          <div className="text-xs font-mono-tech text-[#8f9eb3]">
            Control activo: {formatModalityLabel(telemetry.activeModality)}
          </div>

          {!confirmLeave ? (
            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={onTogglePause}
                className="w-full py-2.5 bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] font-display font-bold text-sm rounded cursor-pointer"
              >
                Reanudar
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLeave(false);
                  onRestartRace();
                }}
                className="w-full py-2.5 bg-[#101522] hover:bg-[#161c2d] border border-white/15 text-sm font-medium text-[#eef2f6] rounded cursor-pointer"
              >
                Reiniciar sesión
              </button>
              <button
                type="button"
                onClick={onOpenControls}
                className="w-full py-2.5 bg-[#101522] hover:bg-[#161c2d] border border-white/15 text-sm font-medium text-[#eef2f6] rounded cursor-pointer"
              >
                Configurar controles
              </button>
              <button
                type="button"
                onClick={onOpenDiagnostics}
                className="w-full py-2 bg-[#101522] hover:bg-[#161c2d] border border-white/12 text-xs font-medium text-[#00ff9d] rounded cursor-pointer inline-flex items-center justify-center gap-2"
              >
                <Activity className="w-3.5 h-3.5" />
                <span>Monitor de rendimiento (F3)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetTrack();
                  onTogglePause();
                }}
                className="w-full py-2 bg-transparent hover:bg-white/5 border border-white/10 text-xs text-[#9fb0c4] rounded cursor-pointer"
              >
                Reubicar vehículo y continuar
              </button>
              <div className="pt-1 border-t border-white/10">
                <div className="text-[11px] font-mono-tech text-[#8f9eb3] mb-1.5 text-left">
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
                className="w-full py-2 bg-[#230912] hover:bg-[#340d1b] border border-[#ff1e42]/45 text-xs font-medium text-[#ff8da1] rounded cursor-pointer"
              >
                Volver al menú principal
              </button>
            </div>
          ) : (
            <div className="space-y-3 pt-2 border-t border-white/10">
              <p className="text-xs text-[#d4dfec]">
                ¿Seguro que deseas salir? Se detendrá el progreso actual de la sesión.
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

      {/* Transient Wrong-Way Alert */}
      {telemetry.wrongWay && !telemetry.paused && !isCountdown && !isFinishedTransition && (
        <div className="self-center bg-[#2a0712]/90 border border-[#ff1e42]/70 px-5 py-2 rounded font-display text-sm font-bold tracking-widest text-[#ff6b81]">
          DIRECCIÓN INVERSA
        </div>
      )}

      {/* Bottom Row: Input Status (Left) & Speedometer / RPM / Reality (Right) */}
      <div className="flex items-end justify-between gap-4">
        <div className="hidden md:flex items-center gap-3 bg-[#06080f]/82 border border-white/10 rounded px-3.5 py-2 text-xs text-[#9fb0c4]">
          <span>{telemetry.vehicleName}</span>
          <span aria-hidden="true">·</span>
          <span>Control: {formatModalityLabel(telemetry.activeModality)}</span>
          <span aria-hidden="true">·</span>
          <span>{telemetry.gamepadConnected ? 'Xbox detectado' : 'Xbox libre'}</span>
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
            <span>{telemetry.isDrifting ? 'DERRAPE ACTIVO' : telemetry.musicIntensityLabel}</span>
            <span className={isCorrupt ? 'text-[#ff8da1]' : 'text-[#00ff9d]'}>
              {isCorrupt ? 'CORRUPTA' : 'ESTABLE'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
