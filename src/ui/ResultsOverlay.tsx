import React from 'react';
import { Home, RotateCcw, Trophy } from 'lucide-react';
import { RaceResultsSummary } from '../types/game';

interface ResultsOverlayProps {
  results: RaceResultsSummary;
  onRetry: () => void;
  onReturnMenu: () => void;
}

function formatMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export const ResultsOverlay: React.FC<ResultsOverlayProps> = ({
  results,
  onRetry,
  onReturnMenu,
}) => {
  const isVictory = results.outcome === 'victory';
  const isPractice = results.outcome === 'practice_complete';
  const isAbandoned = results.outcome === 'abandoned';

  const headline = isVictory
    ? 'VICTORIA'
    : isPractice
      ? 'PRÁCTICA COMPLETADA'
      : isAbandoned
        ? 'CARRERA ABANDONADA'
        : 'DERROTA';

  const subtitle = isVictory
    ? 'Dominaste la señal del sector y cruzaste la meta en primer lugar.'
    : isPractice
      ? 'Sesión de entrenamiento cerrada en condiciones seguras.'
      : isAbandoned
        ? 'La simulación se detuvo antes de completar las vueltas reglamentarias.'
        : `Finalizaste en ${results.finalRank}° posición de ${results.totalParticipants} corredores.`;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#04050a]/88 p-4 md:p-8">
      <div className="w-full max-w-3xl bg-[#070910] border border-white/15 rounded-lg p-6 md:p-8 space-y-6">
        {/* Outcome Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="text-xs font-mono-tech text-[#9fb0c4] mb-1">
              {results.trackName} · {results.vehicleName}
            </div>
            <h1
              className={`font-display text-4xl md:text-5xl font-extrabold tracking-tight ${
                isVictory
                  ? 'text-[#00ff9d]'
                  : isPractice
                    ? 'text-[#eef2f6]'
                    : 'text-[#ff1e42]'
              }`}
            >
              {headline}
            </h1>
            <p className="text-sm text-[#a5b4c7] mt-1.5">{subtitle}</p>
          </div>

          {isVictory && (
            <div className="p-3.5 rounded border border-[#00ff9d]/35 bg-[#0b1f18] text-[#00ff9d]">
              <Trophy className="w-8 h-8" />
            </div>
          )}
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-[#0c101b] border border-white/10 rounded p-3.5">
            <div className="text-[11px] text-[#8f9eb3]">Posición final</div>
            <div className="font-display text-2xl font-bold text-[#eef2f6] mt-0.5">
              {results.mode === 'race'
                ? `${results.finalRank}° / ${results.totalParticipants}`
                : 'Libre'}
            </div>
          </div>
          <div className="bg-[#0c101b] border border-white/10 rounded p-3.5">
            <div className="text-[11px] text-[#8f9eb3]">Tiempo total</div>
            <div className="font-mono-tech text-lg font-bold text-[#eef2f6] mt-1">
              {formatMs(results.totalTimeMs)}
            </div>
          </div>
          <div className="bg-[#0c101b] border border-white/10 rounded p-3.5">
            <div className="text-[11px] text-[#8f9eb3]">Mejor vuelta</div>
            <div className="font-mono-tech text-lg font-bold text-[#00ff9d] mt-1">
              {formatMs(results.bestLapMs)}
            </div>
          </div>
          <div className="bg-[#0c101b] border border-white/10 rounded p-3.5">
            <div className="text-[11px] text-[#8f9eb3]">Vueltas</div>
            <div className="font-mono-tech text-lg font-bold text-[#eef2f6] mt-1">
              {results.mode === 'race'
                ? `${results.completedLaps}/${results.totalLaps}`
                : `${results.completedLaps}`}
            </div>
          </div>
        </div>

        {/* Standings Leaderboard */}
        {results.standings.length > 0 && (
          <div className="border border-white/10 rounded overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[#0d111d] text-[#8f9eb3] font-mono-tech border-b border-white/10">
                <tr>
                  <th className="py-2.5 px-3.5">Pos.</th>
                  <th className="py-2.5 px-3.5">Corredor</th>
                  <th className="py-2.5 px-3.5">Vehículo</th>
                  <th className="py-2.5 px-3.5 text-right">Mejor vuelta</th>
                  <th className="py-2.5 px-3.5 text-right">Tiempo / Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8 font-mono-tech">
                {results.standings.map((row) => {
                  const isPlayer = row.kind === 'human';
                  return (
                    <tr
                      key={row.id}
                      className={isPlayer ? 'bg-[#0b1f18]/70 text-[#eef2f6]' : 'bg-[#090c14] text-[#b4c2d4]'}
                    >
                      <td className="py-2.5 px-3.5 font-bold">
                        <span className={isPlayer ? 'text-[#00ff9d]' : ''}>{row.position}°</span>
                      </td>
                      <td className="py-2.5 px-3.5 font-semibold">{row.name}</td>
                      <td className="py-2.5 px-3.5 text-[#8f9eb3]">{row.vehicleName}</td>
                      <td className="py-2.5 px-3.5 text-right">{formatMs(row.bestLapMs)}</td>
                      <td className="py-2.5 px-3.5 text-right">
                        {row.finished && row.finishTimeMs !== null
                          ? formatMs(row.finishTimeMs)
                          : `Vuelta ${Math.min(row.lap, results.totalLaps)} (${Math.round(row.trackProgress * 100)}%)`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Primary Actions */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onReturnMenu}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#121726] hover:bg-[#1a2236] border border-white/15 text-sm font-medium text-[#eef2f6] rounded transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>VOLVER AL MENÚ</span>
          </button>

          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] font-display font-bold text-sm rounded transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>REINTENTAR</span>
          </button>
        </div>
      </div>
    </div>
  );
};
