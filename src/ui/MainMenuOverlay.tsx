import React, { useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Car,
  Flag,
  Gamepad2,
  Map as MapIcon,
  Play,
  Sliders,
  Sparkles,
  Upload,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BotDifficulty,
  GameModeId,
  GamePhase,
  GraphicsQuality,
  RaceConfig,
  TelemetrySnapshot,
} from '../types/game';
import { VEHICLE_CATALOG } from '../game/data/vehicles';
import { TRACK_CATALOG } from '../game/data/tracks';

type MenuSection = 'root' | 'modes' | 'vehicles' | 'tracks' | 'multiplayer' | 'settings';

interface MainMenuOverlayProps {
  phase: GamePhase;
  config: RaceConfig;
  telemetry: TelemetrySnapshot;
  onStartQuick: () => void;
  onUpdateConfig: (partial: Partial<RaceConfig>) => void;
  onEnterPrep: () => void;
  onExitPrep: () => void;
  onImportGLB: (file: File) => void;
  onOpenControls: () => void;
  onOpenDiagnostics: () => void;
  onToggleMute: () => void;
  onUiSound: (kind?: 'click' | 'confirm' | 'back') => void;
}

export const MainMenuOverlay: React.FC<MainMenuOverlayProps> = ({
  config,
  telemetry,
  onStartQuick,
  onUpdateConfig,
  onEnterPrep,
  onExitPrep,
  onImportGLB,
  onOpenControls,
  onOpenDiagnostics,
  onToggleMute,
  onUiSound,
}) => {
  const [section, setSection] = useState<MenuSection>('root');
  const [standbyMode, setStandbyMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedVehicle =
    VEHICLE_CATALOG.find((v) => v.id === config.vehicleId) ?? VEHICLE_CATALOG[0];
  const selectedTrack =
    TRACK_CATALOG.find((t) => t.id === config.trackId) ?? TRACK_CATALOG[0];

  const openSection = (next: MenuSection) => {
    onUiSound('click');
    setSection(next);
    if (next === 'root') {
      onExitPrep();
    } else {
      onEnterPrep();
    }
  };

  const handleBackOrExit = () => {
    onUiSound('back');
    if (section !== 'root') {
      setSection('root');
      onExitPrep();
    } else {
      setStandbyMode(true);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportGLB(file);
      e.target.value = '';
    }
  };

  if (standbyMode) {
    return (
      <div className="absolute inset-0 z-20 flex flex-col items-center justify-end pb-14 pointer-events-none bg-gradient-to-t from-[#04050a]/90 via-transparent to-[#04050a]/50">
        <div className="text-center pointer-events-auto space-y-4">
          <div className="text-xs font-mono-tech tracking-[0.28em] text-[#9fb0c4]">
            NEXUS: DEAD SIGNAL · MODO ESPERA
          </div>
          <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight text-[#eef2f6]">
            {selectedVehicle.name}
          </h1>
          <button
            type="button"
            onClick={() => {
              onUiSound('confirm');
              setStandbyMode(false);
            }}
            className="inline-flex items-center gap-2.5 px-7 py-3 bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] font-display font-bold text-sm rounded transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Entrar al menú</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none bg-gradient-to-r from-[#04050a]/88 via-[#04050a]/30 to-transparent">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <span className="font-display text-lg md:text-xl font-bold tracking-[0.14em] text-[#eef2f6] whitespace-nowrap shrink-0">
            NEXUS: DEAD SIGNAL
          </span>
        </div>

        <div className="flex items-center gap-3 pointer-events-auto">
          <div className="hidden sm:flex items-center gap-3 text-xs font-mono-tech text-[#9fb0c4]">
            <span>{selectedTrack.name}</span>
            <span aria-hidden="true">·</span>
            <span>{selectedVehicle.name}</span>
            <span aria-hidden="true">·</span>
            <span>{config.mode === 'race' ? `Carrera (${config.laps} v)` : 'Práctica libre'}</span>
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            title="Silenciar / Activar audio (M)"
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#070910]/90 hover:bg-[#121726] border border-white/12 text-xs text-[#dce4ee] rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {telemetry.audioEnabled ? (
              <Volume2 className="w-4 h-4 text-[#00ff9d]" />
            ) : (
              <VolumeX className="w-4 h-4 text-[#ff1e42]" />
            )}
            <span className="hidden md:inline">
              {telemetry.audioEnabled ? 'Audio' : 'Silenciado'}
            </span>
          </button>
        </div>
      </header>

      {/* Main Content Split: Left Command Rail + Optional Prep Drawer (Center-Right 3D Car stays unobstructed!) */}
      <div className="flex flex-col lg:flex-row items-start lg:items-end justify-between gap-6 my-auto py-4">
        {/* Left Navigation Rail (7 Required Options) */}
        <nav
          aria-label="Menú principal"
          className="w-full max-w-[330px] pointer-events-auto space-y-2"
        >
          <div className="mb-4">
            <div className="text-xs font-mono-tech text-[#00ff9d] mb-1">
              {selectedVehicle.name} · {selectedVehicle.codename}
            </div>
            <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-[#eef2f6] leading-[1.05]">
              Corre entre la realidad y el colapso.
            </h1>
          </div>

          {/* 1. INICIAR */}
          <button
            type="button"
            onClick={onStartQuick}
            className="w-full flex items-center justify-between px-4 py-3 bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] font-display font-bold text-sm tracking-wide rounded transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-2.5">
              <Play className="w-4 h-4 fill-current" />
              <span>INICIAR</span>
            </span>
            <span className="text-[11px] font-mono-tech opacity-80">
              {config.mode === 'race' ? `${config.botCount} bots` : 'Libre'}
            </span>
          </button>

          {/* 2..6 Navigation Items */}
          {[
            { id: 'modes' as MenuSection, label: 'MODOS DE JUEGO', icon: Flag, meta: config.mode === 'race' ? 'Carrera' : 'Práctica' },
            { id: 'vehicles' as MenuSection, label: 'SELECCIÓN DE VEHÍCULO', icon: Car, meta: selectedVehicle.name },
            { id: 'tracks' as MenuSection, label: 'SELECCIÓN DE CIRCUITO', icon: MapIcon, meta: selectedTrack.name },
            { id: 'multiplayer' as MenuSection, label: 'MULTIJUGADOR', icon: Users, meta: 'LAN' },
            { id: 'settings' as MenuSection, label: 'CONFIGURACIÓN', icon: Sliders, meta: 'Controles y audio' },
          ].map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openSection(active ? 'root' : item.id)}
                className={`w-full flex items-center justify-between px-4 py-2.5 rounded border text-left transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#121728]/95 border-[#00ff9d] text-[#eef2f6]'
                    : 'bg-[#070910]/90 hover:bg-[#101524] border-white/12 text-[#d4dfec]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 font-display text-xs font-semibold tracking-wider">
                  <Icon className={`w-4 h-4 ${active ? 'text-[#00ff9d]' : 'text-[#8f9eb3]'}`} />
                  <span>{item.label}</span>
                </span>
                <span className="text-[11px] font-mono-tech text-[#8f9eb3] truncate max-w-[110px]">
                  {item.meta}
                </span>
              </button>
            );
          })}

          {/* 7. SALIR / VOLVER */}
          <button
            type="button"
            onClick={handleBackOrExit}
            className="w-full flex items-center justify-between px-4 py-2.5 rounded border border-white/10 bg-[#070910]/85 hover:bg-[#1a0b12] hover:border-[#ff1e42]/40 text-[#b4c2d4] hover:text-[#ff8da1] transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-2.5 font-display text-xs font-semibold tracking-wider">
              <ArrowLeft className="w-4 h-4" />
              <span>{section === 'root' ? 'SALIR / ESPERA' : 'VOLVER'}</span>
            </span>
          </button>
        </nav>

        {/* Contextual Preparation Drawer (stays compact so center 3D VALKYRIE-IX remains visible) */}
        {section !== 'root' && (
          <section className="w-full max-w-lg pointer-events-auto bg-[#070910]/94 border border-white/15 rounded-lg p-5 md:p-6 space-y-5">
            {section === 'modes' && (
              <>
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#eef2f6]">
                      Modos de juego
                    </h2>
                    <p className="text-xs text-[#8f9eb3]">
                      Configura práctica libre o carrera competitiva contra IA.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      {
                        id: 'race' as GameModeId,
                        title: 'Carrera (Race)',
                        desc: 'Parrilla, cuenta regresiva, bots IA y clasificación final.',
                      },
                      {
                        id: 'practice' as GameModeId,
                        title: 'Práctica (Practice)',
                        desc: 'Conducción libre sin rivales para probar trazadas y realidad.',
                      },
                    ] as const
                  ).map((m) => {
                    const active = config.mode === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onUiSound('click');
                          onUpdateConfig({ mode: m.id });
                        }}
                        className={`p-3.5 rounded border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0b1f18] border-[#00ff9d] text-white'
                            : 'bg-[#0c101b] border-white/10 hover:border-white/25 text-[#c8d4e3]'
                        }`}
                      >
                        <div className="font-display text-sm font-bold">{m.title}</div>
                        <div className="text-xs text-[#8f9eb3] mt-1">{m.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {config.mode === 'race' && (
                  <div className="space-y-3.5 pt-1">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-[#9fb0c4] mb-1.5">
                          Vueltas ({config.laps})
                        </label>
                        <div className="flex gap-1.5">
                          {[1, 2, 3, 5].map((laps) => (
                            <button
                              key={laps}
                              type="button"
                              onClick={() => {
                                onUiSound('click');
                                onUpdateConfig({ laps });
                              }}
                              className={`flex-1 py-1.5 rounded text-xs font-mono-tech border cursor-pointer ${
                                config.laps === laps
                                  ? 'bg-[#00ff9d] text-[#05060a] border-[#00ff9d] font-bold'
                                  : 'bg-[#0c101b] border-white/12 text-[#c8d4e3]'
                              }`}
                            >
                              {laps}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs text-[#9fb0c4] mb-1.5">
                          Rivales IA ({config.botCount})
                        </label>
                        <div className="flex gap-1.5">
                          {[1, 2, 3, 4, 5].map((bots) => (
                            <button
                              key={bots}
                              type="button"
                              onClick={() => {
                                onUiSound('click');
                                onUpdateConfig({ botCount: bots });
                              }}
                              className={`flex-1 py-1.5 rounded text-xs font-mono-tech border cursor-pointer ${
                                config.botCount === bots
                                  ? 'bg-[#00ff9d] text-[#05060a] border-[#00ff9d] font-bold'
                                  : 'bg-[#0c101b] border-white/12 text-[#c8d4e3]'
                              }`}
                            >
                              {bots}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-[#9fb0c4] mb-1.5">
                          Dificultad IA
                        </label>
                        <div className="flex gap-1.5">
                          {(
                            [
                              { id: 'easy' as BotDifficulty, label: 'Fácil' },
                              { id: 'normal' as BotDifficulty, label: 'Normal' },
                              { id: 'hard' as BotDifficulty, label: 'Difícil' },
                            ] as const
                          ).map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => {
                                onUiSound('click');
                                onUpdateConfig({ difficulty: d.id });
                              }}
                              className={`flex-1 py-1.5 rounded text-xs border cursor-pointer ${
                                config.difficulty === d.id
                                  ? 'bg-[#00ff9d]/20 border-[#00ff9d] text-[#00ff9d] font-semibold'
                                  : 'bg-[#0c101b] border-white/12 text-[#c8d4e3]'
                              }`}
                            >
                              {d.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs text-[#9fb0c4] mb-1.5">
                          Posición de salida
                        </label>
                        <div className="flex gap-1.5">
                          {(
                            [
                              { id: 'front' as const, label: 'Frente' },
                              { id: 'middle' as const, label: 'Centro' },
                              { id: 'back' as const, label: 'Atrás' },
                            ] as const
                          ).map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                onUiSound('click');
                                onUpdateConfig({ playerGridOrder: p.id });
                              }}
                              className={`flex-1 py-1.5 rounded text-xs border cursor-pointer ${
                                config.playerGridOrder === p.id
                                  ? 'bg-[#00ff9d]/20 border-[#00ff9d] text-[#00ff9d] font-semibold'
                                  : 'bg-[#0c101b] border-white/12 text-[#c8d4e3]'
                              }`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      onUiSound('click');
                      onUpdateConfig({
                        initialReality:
                          config.initialReality === 'STABLE' ? 'CORRUPT' : 'STABLE',
                      });
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded border text-xs cursor-pointer ${
                      config.initialReality === 'CORRUPT'
                        ? 'bg-[#2a0814] border-[#ff1e42]/60 text-[#ff8da1]'
                        : 'bg-[#0c101b] border-white/15 text-[#00ff9d]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      Inicio: {config.initialReality === 'CORRUPT' ? 'Realidad Corrupta' : 'Realidad Estable'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onStartQuick}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] font-display font-bold text-xs rounded cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Lanzar sesión</span>
                  </button>
                </div>
              </>
            )}

            {section === 'vehicles' && (
              <>
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#eef2f6]">
                      Selección de vehículo
                    </h2>
                    <p className="text-xs text-[#8f9eb3]">
                      Cambia el vehículo en vivo en la escena 3D o carga un modelo .GLB propio.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#121726] hover:bg-[#1a2236] border border-white/15 rounded text-xs text-[#dce4ee] cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Cargar .GLB</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".glb,.gltf"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </div>

                <div className="space-y-3">
                  {VEHICLE_CATALOG.map((v) => {
                    const active = v.id === config.vehicleId;
                    const topKmh = Math.round(v.physics.maxSpeed * 3.6);
                    const accelPct = Math.round((v.physics.acceleration / 42) * 100);
                    const gripPct = Math.round((v.physics.grip / 11) * 100);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          onUiSound('click');
                          onUpdateConfig({ vehicleId: v.id });
                        }}
                        className={`w-full p-4 rounded border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0b1f18] border-[#00ff9d]'
                            : 'bg-[#0c101b] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <div>
                            <span className="font-display text-base font-bold text-[#eef2f6]">
                              {v.name}
                            </span>
                            <span className="ml-2 text-xs font-mono-tech text-[#00ff9d]">
                              {v.codename}
                            </span>
                          </div>
                          <span className="text-xs font-mono-tech text-[#9fb0c4]">
                            {topKmh} km/h · {v.physics.mass} kg
                          </span>
                        </div>
                        <p className="text-xs text-[#9fb0c4] mt-1.5">{v.description}</p>
                        <div className="grid grid-cols-3 gap-3 mt-3 text-[11px] font-mono-tech text-[#8f9eb3]">
                          <div>
                            <div className="flex justify-between mb-1">
                              <span>Vel. máx</span>
                              <span>{topKmh}</span>
                            </div>
                            <div className="h-1 bg-white/10 rounded overflow-hidden">
                              <div
                                className="h-full bg-[#eef2f6]"
                                style={{ width: `${Math.min(100, Math.round((topKmh / 300) * 100))}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="flex justify-between mb-1">
                              <span>Aceleración</span>
                              <span>{accelPct}%</span>
                            </div>
                            <div className="h-1 bg-white/10 rounded overflow-hidden">
                              <div
                                className="h-full bg-[#00ff9d]"
                                style={{ width: `${Math.min(100, accelPct)}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="flex justify-between mb-1">
                              <span>Agarre</span>
                              <span>{gripPct}%</span>
                            </div>
                            <div className="h-1 bg-white/10 rounded overflow-hidden">
                              <div
                                className="h-full bg-[#a78bfa]"
                                style={{ width: `${Math.min(100, gripPct)}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {section === 'tracks' && (
              <>
                <div className="border-b border-white/10 pb-3">
                  <h2 className="font-display text-lg font-bold text-[#eef2f6]">
                    Selección de circuito
                  </h2>
                  <p className="text-xs text-[#8f9eb3]">
                    Elige el sector de la simulación donde competirán todos los corredores.
                  </p>
                </div>

                <div className="space-y-3">
                  {TRACK_CATALOG.map((t) => {
                    const active = t.id === config.trackId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onUiSound('click');
                          onUpdateConfig({ trackId: t.id });
                        }}
                        className={`w-full p-4 rounded border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0b1f18] border-[#00ff9d]'
                            : 'bg-[#0c101b] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-baseline justify-between">
                          <div>
                            <span className="font-display text-base font-bold text-[#eef2f6]">
                              {t.name}
                            </span>
                            <span className="ml-2 text-xs font-mono-tech text-[#00ff9d]">
                              {t.sectorCode}
                            </span>
                          </div>
                          <span className="text-xs font-mono-tech text-[#9fb0c4]">
                            {t.difficultyLabel}
                          </span>
                        </div>
                        <p className="text-xs text-[#9fb0c4] mt-1.5">{t.description}</p>
                        <div className="mt-2.5 flex items-center gap-3 text-[11px] font-mono-tech text-[#8f9eb3]">
                          <span>Ancho: {t.roadWidth} m</span>
                          <span aria-hidden="true">·</span>
                          <span>Puntos de control: {t.checkpointCount}</span>
                          <span aria-hidden="true">·</span>
                          <span>Túneles: {t.tunnelIntervals.length}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {section === 'multiplayer' && (
              <>
                <div className="border-b border-white/10 pb-3">
                  <h2 className="font-display text-lg font-bold text-[#eef2f6]">
                    Multijugador LAN
                  </h2>
                  <p className="text-xs text-[#8f9eb3]">
                    Arquitectura de participantes compartida lista para la Etapa 3.
                  </p>
                </div>

                <div className="space-y-3 text-xs text-[#c8d4e3] leading-relaxed">
                  <p>
                    El sistema unificado de corredores (<span className="font-mono-tech text-[#00ff9d]">RaceDirector</span>)
                    ya coordina humanos y bots IA bajo las mismas reglas de parrilla, vueltas y clasificación.
                  </p>
                  <p className="text-[#9fb0c4]">
                    En la <strong className="text-[#eef2f6]">Etapa 3</strong> se habilitarán las salas LAN por código mediante WebSocket (<span className="font-mono-tech">/ws/multiplayer</span>) para competir en red local entre dispositivos, manteniendo la compatibilidad con teclado, mando Xbox y volante móvil por QR.
                  </p>
                </div>

                <div className="flex justify-end pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => openSection('modes')}
                    className="px-4 py-2 bg-[#121726] hover:bg-[#1a2236] border border-white/15 rounded text-xs font-medium text-[#eef2f6] cursor-pointer"
                  >
                    Jugar Carrera vs IA ahora
                  </button>
                </div>
              </>
            )}

            {section === 'settings' && (
              <>
                <div className="border-b border-white/10 pb-3">
                  <h2 className="font-display text-lg font-bold text-[#eef2f6]">
                    Configuración
                  </h2>
                  <p className="text-xs text-[#8f9eb3]">
                    Audio adaptativo, controles de PC/Xbox y emparejamiento móvil por QR.
                  </p>
                </div>

                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => {
                      onUiSound('click');
                      onOpenControls();
                    }}
                    className="w-full flex items-center justify-between px-4 py-3 bg-[#0c101b] hover:bg-[#141a2b] border border-[#00ff9d]/35 rounded text-left cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5 text-sm font-medium text-[#eef2f6]">
                      <Gamepad2 className="w-4 h-4 text-[#00ff9d]" />
                      <span>Configurar controles, Xbox y teléfono QR</span>
                    </span>
                    <span className="text-xs font-mono-tech text-[#00ff9d]">Abrir</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleMute}
                    className="w-full flex items-center justify-between px-4 py-3 bg-[#0c101b] hover:bg-[#141a2b] border border-white/12 rounded text-left cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5 text-sm font-medium text-[#eef2f6]">
                      {telemetry.audioEnabled ? (
                        <Volume2 className="w-4 h-4 text-[#00ff9d]" />
                      ) : (
                        <VolumeX className="w-4 h-4 text-[#ff1e42]" />
                      )}
                      <span>Sonido y banda sonora dinámica</span>
                    </span>
                    <span className="text-xs font-mono-tech text-[#9fb0c4]">
                      {telemetry.audioEnabled ? 'Activo' : 'Silenciado'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onUiSound('click');
                      onUpdateConfig({
                        initialReality:
                          config.initialReality === 'STABLE' ? 'CORRUPT' : 'STABLE',
                      });
                    }}
                    className="w-full flex items-center justify-between px-4 py-3 bg-[#0c101b] hover:bg-[#141a2b] border border-white/12 rounded text-left cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5 text-sm font-medium text-[#eef2f6]">
                      <Sparkles className="w-4 h-4 text-[#a78bfa]" />
                      <span>Previsualizar estado de simulación en menú</span>
                    </span>
                    <span className="text-xs font-mono-tech text-[#00ff9d]">
                      {config.initialReality === 'CORRUPT' ? 'Corrupta' : 'Estable'}
                    </span>
                  </button>

                  <div className="p-3.5 bg-[#0c101b] border border-white/12 rounded space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-[#eef2f6]">Calidad gráfica</span>
                      <span className="text-[11px] font-mono-tech text-[#8f9eb3]">
                        {config.graphicsQuality === 'low'
                          ? 'Sin postproceso · Máx. FPS'
                          : config.graphicsQuality === 'medium'
                            ? 'Bloom selectivo + Sombras 1K'
                            : 'GTAO + Bloom + Sombras 2K'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'low' as GraphicsQuality, label: 'Bajo' },
                          { id: 'medium' as GraphicsQuality, label: 'Medio' },
                          { id: 'high' as GraphicsQuality, label: 'Alto' },
                        ] as const
                      ).map((q) => {
                        const active = config.graphicsQuality === q.id;
                        return (
                          <button
                            key={q.id}
                            type="button"
                            onClick={() => {
                              onUiSound('click');
                              onUpdateConfig({ graphicsQuality: q.id });
                            }}
                            className={`py-2 rounded text-xs font-display font-semibold border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#00ff9d] text-[#05060a] border-[#00ff9d]'
                                : 'bg-[#070910] border-white/12 text-[#c8d4e3] hover:border-white/25'
                            }`}
                          >
                            {q.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onUiSound('click');
                      onOpenDiagnostics();
                    }}
                    className="w-full flex items-center justify-between px-4 py-3 bg-[#0c101b] hover:bg-[#141a2b] border border-white/12 rounded text-left cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5 text-sm font-medium text-[#eef2f6]">
                      <Activity className="w-4 h-4 text-[#00ff9d]" />
                      <span>Monitor de rendimiento y validación visual</span>
                    </span>
                    <span className="text-xs font-mono-tech text-[#00ff9d]">F3</span>
                  </button>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      {/* Subtle Bottom Helper Strip */}
      <footer className="flex items-center justify-between text-[11px] font-mono-tech text-[#8394a8]">
        <span>Controles: W/A/S/D o Flechas · Espacio Derrape · R Realidad · C Cámara · Esc Pausa</span>
        <span className="hidden md:inline">{telemetry.musicIntensityLabel}</span>
      </footer>
    </div>
  );
};
