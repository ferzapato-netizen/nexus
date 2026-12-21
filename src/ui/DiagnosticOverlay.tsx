import React, { useState } from 'react';
import { Activity, Camera, Download, Eye, Sparkles, X } from 'lucide-react';
import {
  GraphicsQuality,
  RealityState,
  ShowcaseCameraAngle,
  TelemetrySnapshot,
} from '../types/game';
import { TRACK_CATALOG } from '../game/data/tracks';
import { VEHICLE_CATALOG } from '../game/data/vehicles';

interface DiagnosticOverlayProps {
  telemetry: TelemetrySnapshot;
  onChangeQuality: (quality: GraphicsQuality) => void;
  onChangeVehicle: (vehicleId: string) => void;
  onChangeTrack: (trackId: string) => void;
  onChangeReality: (state: RealityState) => void;
  onChangeShowcaseAngle: (angle: ShowcaseCameraAngle) => void;
  onCaptureScreenshot: (label?: string) => void;
  onSimulateContextLoss?: () => boolean;
  onClose: () => void;
}

const SHOWCASE_ANGLES: Array<{ id: ShowcaseCameraAngle; label: string }> = [
  { id: 'orbit', label: 'Órbita' },
  { id: 'front_3_4', label: 'Frontal 3/4' },
  { id: 'rear_3_4', label: 'Trasera 3/4' },
  { id: 'low_side', label: 'Lateral' },
  { id: 'asphalt_vista', label: 'Asfalto + Arq.' },
];

export const DiagnosticOverlay: React.FC<DiagnosticOverlayProps> = ({
  telemetry,
  onChangeQuality,
  onChangeVehicle,
  onChangeTrack,
  onChangeReality,
  onChangeShowcaseAngle,
  onCaptureScreenshot,
  onSimulateContextLoss,
  onClose,
}) => {
  const [lastSavedLabel, setLastSavedLabel] = useState<string | null>(null);
  const [contextTestMsg, setContextTestMsg] = useState<string | null>(null);
  const d = telemetry.diagnostics;
  const isShowcase =
    telemetry.phase === 'menu' ||
    telemetry.phase === 'prep' ||
    telemetry.phase === 'results';

  const handleCapture = () => {
    const label = isShowcase ? d.showcaseAngle : telemetry.phase;
    onCaptureScreenshot(label);
    setLastSavedLabel(`${telemetry.trackId} · ${telemetry.vehicleId} · ${d.quality}`);
  };

  return (
    <aside
      aria-label="Monitor de rendimiento y validación visual"
      className="fixed top-16 right-4 z-50 w-[348px] max-w-[calc(100vw-2rem)] max-h-[calc(100vh-5rem)] overflow-y-auto pointer-events-auto bg-[#05070d]/95 border border-[#00ff9d]/35 rounded-md p-3.5 text-[#dce4ee] shadow-2xl space-y-3"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 pb-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#00ff9d]" />
          <div>
            <div className="font-display text-xs font-bold tracking-wider text-[#eef2f6]">
              DIAGNÓSTICO & VALIDACIÓN
            </div>
            <div className="text-[10px] font-mono-tech text-[#8f9eb3]">
              Pulsa F3 para ocultar · F9 captura PNG limpio
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Cerrar monitor (F3)"
          className="p-1 text-[#8f9eb3] hover:text-white rounded hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Live Performance Metrics */}
      <div className="grid grid-cols-2 gap-2 font-mono-tech text-xs">
        <div className="bg-[#0b0f1a] border border-white/10 rounded p-2">
          <div className="text-[10px] text-[#8394a8]">FPS actual / prom.</div>
          <div className="text-base font-bold text-[#00ff9d] tabular-nums">
            {d.fpsCurrent}{' '}
            <span className="text-xs font-normal text-[#9fb0c4]">/ {d.fpsAverage} fps</span>
          </div>
        </div>

        <div className="bg-[#0b0f1a] border border-white/10 rounded p-2">
          <div className="text-[10px] text-[#8394a8]">Frame / Envío GL</div>
          <div className="text-base font-bold text-[#eef2f6] tabular-nums">
            {d.frameTimeMs.toFixed(1)}
            <span className="text-[11px] font-normal text-[#9fb0c4]">
              {' '}ms · {d.renderTimeMs.toFixed(2)} ms
            </span>
          </div>
        </div>

        <div className="bg-[#0b0f1a] border border-white/10 rounded p-2">
          <div className="text-[10px] text-[#8394a8]">Draw calls / Triángulos</div>
          <div className="text-sm font-bold text-[#eef2f6] tabular-nums">
            {d.drawCalls} <span className="text-[11px] font-normal text-[#9fb0c4]">calls</span>
          </div>
          <div className="text-[11px] text-[#8f9eb3] tabular-nums">
            {d.triangles.toLocaleString('es-ES')} tris
          </div>
        </div>

        <div className="bg-[#0b0f1a] border border-white/10 rounded p-2">
          <div className="text-[10px] text-[#8394a8]">Memoria geom. / tex.</div>
          <div className="text-sm font-bold text-[#eef2f6] tabular-nums">
            {d.geometriesMemory}G · {d.texturesMemory}T
          </div>
          <div className="text-[11px] text-[#8f9eb3] tabular-nums">
            {d.jsHeapMb !== null ? `Heap JS: ${d.jsHeapMb} MB` : `DPR efectivo: ${d.effectiveDpr}x`}
          </div>
        </div>
      </div>

      {/* GPU & Active Pipeline Verification */}
      <div className="bg-[#0b0f1a] border border-white/10 rounded p-2 space-y-1.5 text-[11px] font-mono-tech">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#8394a8]">GPU:</span>
          <span className="text-[#c8d4e3] truncate max-w-[245px]" title={d.gpuRenderer}>
            {d.gpuRenderer}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1 text-center text-[10px]">
          <div
            className={`py-1 px-1 rounded border ${
              d.shadowMapSize > 0
                ? 'bg-[#0b1f18] border-[#00ff9d]/40 text-[#00ff9d]'
                : 'bg-[#070910] border-white/10 text-[#6e7e94]'
            }`}
          >
            {d.shadowMapSize > 0 ? `Sombras ${d.shadowMapSize}` : 'Sombras OFF'}
          </div>
          <div
            className={`py-1 px-1 rounded border ${
              d.bloomActive
                ? 'bg-[#0b1f18] border-[#00ff9d]/40 text-[#00ff9d]'
                : 'bg-[#070910] border-white/10 text-[#6e7e94]'
            }`}
          >
            {d.bloomActive ? `Bloom ${Math.round(d.bloomScale * 100)}%` : 'Bloom OFF'}
          </div>
          <div
            className={`py-1 px-1 rounded border ${
              d.gtaoActive
                ? 'bg-[#0b1f18] border-[#00ff9d]/40 text-[#00ff9d]'
                : 'bg-[#070910] border-white/10 text-[#6e7e94]'
            }`}
          >
            {d.gtaoActive ? `GTAO ${Math.round(d.aoScale * 100)}%` : 'GTAO OFF'}
          </div>
          <div className="py-1 px-1 rounded border bg-[#0b1f18] border-[#00ff9d]/40 text-[#00ff9d]">
            N-Maps: {d.normalMappedMaterials}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px] pt-0.5 text-[#9fb0c4]">
          <span>
            VRAM post est.:{' '}
            <strong className="text-[#eef2f6]">{d.estimatedPostVramMb.toFixed(1)} MB</strong>
            {d.postFallbackActive ? ' (fallback directo)' : ''}
          </span>
          <span>
            WebGL:{' '}
            <strong className={d.contextState === 'ready' ? 'text-[#00ff9d]' : 'text-[#ff8da1]'}>
              {d.contextState}
            </strong>
            {d.contextLossCount > 0 ? ` (${d.contextLossCount})` : ''}
          </span>
        </div>
      </div>

      {/* Quick Graphics Profile Comparison */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-mono-tech text-[#9fb0c4]">
          <span>Perfil activo (comparar misma escena)</span>
          <span className="text-[#00ff9d] uppercase">{d.quality} · {d.effectiveDpr}x</span>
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
              className={`py-1.5 rounded text-xs font-display font-bold border transition-colors cursor-pointer ${
                d.quality === q.id
                  ? 'bg-[#00ff9d] text-[#05060a] border-[#00ff9d]'
                  : 'bg-[#0c101b] border-white/12 text-[#c8d4e3] hover:border-white/30'
              }`}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>

      {/* Visual Inspection Controls */}
      <div className="space-y-2 border-t border-white/10 pt-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-mono-tech text-[#9fb0c4]">
          <Eye className="w-3.5 h-3.5 text-[#00ff9d]" />
          <span>Inspección visual rápida</span>
        </div>

        {/* Reality Switch (Available in all phases) */}
        <div className="grid grid-cols-2 gap-1.5">
          {(['STABLE', 'CORRUPT'] as RealityState[]).map((r) => {
            const active = telemetry.realityState === r;
            return (
              <button
                key={r}
                type="button"
                onClick={() => onChangeReality(r)}
                className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded text-xs font-mono-tech border cursor-pointer ${
                  active
                    ? r === 'CORRUPT'
                      ? 'bg-[#2b0916] border-[#ff1e42] text-[#ff8da1] font-bold'
                      : 'bg-[#0b1f18] border-[#00ff9d] text-[#00ff9d] font-bold'
                    : 'bg-[#0c101b] border-white/12 text-[#9fb0c4] hover:border-white/30'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>{r === 'STABLE' ? 'Estable' : 'Corrupta'}</span>
              </button>
            );
          })}
        </div>

        {isShowcase && (
          <>
            {/* Vehicle & Track Selectors */}
            <div className="grid grid-cols-2 gap-1.5">
              {VEHICLE_CATALOG.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onChangeVehicle(v.id)}
                  className={`py-1.5 px-2 rounded text-[11px] font-display font-semibold border truncate cursor-pointer ${
                    telemetry.vehicleId === v.id
                      ? 'bg-[#121a2d] border-[#00ff9d] text-[#eef2f6]'
                      : 'bg-[#0c101b] border-white/12 text-[#9fb0c4] hover:border-white/30'
                  }`}
                >
                  {v.name}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {TRACK_CATALOG.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChangeTrack(t.id)}
                  className={`py-1.5 px-2 rounded text-[11px] font-mono-tech border truncate cursor-pointer ${
                    telemetry.trackId === t.id
                      ? 'bg-[#121a2d] border-[#00ff9d] text-[#eef2f6]'
                      : 'bg-[#0c101b] border-white/12 text-[#9fb0c4] hover:border-white/30'
                  }`}
                >
                  {t.sectorCode}
                </button>
              ))}
            </div>

            {/* Camera Angles */}
            <div className="space-y-1">
              <div className="flex items-center gap-1 text-[10px] font-mono-tech text-[#8394a8]">
                <Camera className="w-3 h-3" />
                <span>Ángulo de inspección (vitrina)</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {SHOWCASE_ANGLES.map((ang) => (
                  <button
                    key={ang.id}
                    type="button"
                    onClick={() => onChangeShowcaseAngle(ang.id)}
                    className={`py-1 px-1.5 rounded text-[10px] font-mono-tech border cursor-pointer ${
                      d.showcaseAngle === ang.id
                        ? 'bg-[#00ff9d] text-[#05060a] border-[#00ff9d] font-bold'
                        : 'bg-[#0c101b] border-white/12 text-[#c8d4e3] hover:border-white/25'
                    }`}
                  >
                    {ang.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Clean WebGL Buffer Screenshot */}
        <button
          type="button"
          onClick={handleCapture}
          className="w-full inline-flex items-center justify-center gap-2 py-2 bg-[#12192b] hover:bg-[#19243d] border border-[#00ff9d]/45 rounded text-xs font-display font-bold text-[#00ff9d] cursor-pointer transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Capturar PNG limpio del canvas (F9)</span>
        </button>

        {lastSavedLabel && (
          <div className="text-[10px] font-mono-tech text-[#8f9eb3] text-center">
            Captura solicitada: {lastSavedLabel}
          </div>
        )}

        {onSimulateContextLoss && (
          <button
            type="button"
            onClick={() => {
              const ok = onSimulateContextLoss();
              setContextTestMsg(
                ok
                  ? 'Pérdida WebGL simulada (restaurando en 1.8 s)...'
                  : 'WEBGL_lose_context no disponible en este navegador.'
              );
            }}
            className="w-full py-1.5 bg-[#1a1118] hover:bg-[#2a1520] border border-[#ff1e42]/35 rounded text-[11px] font-mono-tech text-[#ff9eb0] cursor-pointer transition-colors"
          >
            Simular pérdida WebGL (test)
          </button>
        )}

        {contextTestMsg && (
          <div className="text-[10px] font-mono-tech text-[#8f9eb3] text-center">
            {contextTestMsg}
          </div>
        )}
      </div>
    </aside>
  );
};
