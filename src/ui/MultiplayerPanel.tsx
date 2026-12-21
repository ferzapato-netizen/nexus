import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Gamepad2,
  Monitor,
  Play,
  RefreshCw,
  Users,
  Wifi,
} from 'lucide-react';
import { RaceConfig } from '../types/game';
import { SplitPlayerInputSource, SplitScreenControlConfig } from '../types/controls';
import { LanInfoResponse, LanRoomState, LanRoomSummary } from '../types/multiplayer';
import { LanMultiplayerClient } from '../net/LanMultiplayerClient';
import { InputManager } from '../controls/InputManager';
import { CustomVehicleMeta } from '../assets3d/CustomVehicleStore';
import { VEHICLE_CATALOG } from '../game/data/vehicles';
import { TRACK_CATALOG } from '../game/data/tracks';

interface MultiplayerPanelProps {
  initialTab?: 'split' | 'lan';
  config: RaceConfig;
  customVehicles: CustomVehicleMeta[];
  activeCustomVehicleId: string | null;
  inputManager: InputManager | null;
  lanClient: LanMultiplayerClient;
  lanRoom: LanRoomState | null;
  lanPlayerId: string | null;
  lanError: string | null;
  onUpdateConfig: (partial: Partial<RaceConfig>) => void;
  onSelectCustomVehicle: (id: string) => void;
  onStartSplitScreen: (opts: {
    player2VehicleId: string;
    player2CustomId?: string | null;
    botCount: number;
  }) => void;
  onUiSound: (kind?: 'click' | 'confirm' | 'back') => void;
}

const INPUT_OPTIONS: Array<{ id: SplitPlayerInputSource; label: string }> = [
  { id: 'kb-wasd', label: 'Teclado WASD' },
  { id: 'kb-arrows', label: 'Teclado Flechas' },
  { id: 'gamepad-0', label: 'Mando 1 (USB/BT)' },
  { id: 'gamepad-1', label: 'Mando 2 (USB/BT)' },
  { id: 'mobile', label: 'Teléfono QR' },
];

export const MultiplayerPanel: React.FC<MultiplayerPanelProps> = ({
  initialTab = 'split',
  config,
  customVehicles,
  activeCustomVehicleId,
  inputManager,
  lanClient,
  lanRoom,
  lanPlayerId,
  lanError,
  onUpdateConfig,
  onSelectCustomVehicle,
  onStartSplitScreen,
  onUiSound,
}) => {
  const [tab, setTab] = useState<'split' | 'lan'>(initialTab);
  const [player2VehicleSelection, setPlayer2VehicleSelection] = useState('spectre-k8');
  const [splitBots, setSplitBots] = useState(2);
  const [splitControls, setSplitControls] = useState<SplitScreenControlConfig>(() =>
    inputManager ? inputManager.getSplitControlConfig() : { p1Source: 'kb-wasd', p2Source: 'kb-arrows' }
  );
  const [connectedPadsCount, setConnectedPadsCount] = useState(0);

  const [playerName, setPlayerName] = useState(() => {
    try {
      return localStorage.getItem('nexus_player_name_v1') || 'PILOTO';
    } catch {
      return 'PILOTO';
    }
  });
  const [roomName, setRoomName] = useState('CIRCUITO LAN');
  const [joinCode, setJoinCode] = useState('');
  const [targetHostUrl, setTargetHostUrl] = useState(() => lanClient.getServerBaseUrl());
  const [rooms, setRooms] = useState<LanRoomSummary[]>([]);
  const [lanInfo, setLanInfo] = useState<LanInfoResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!inputManager) return;
    setSplitControls(inputManager.getSplitControlConfig());
    return inputManager.gamepad.onStatusChange((status) => {
      setConnectedPadsCount(status.connectedPads.length);
    });
  }, [inputManager]);

  const refreshLan = useCallback(async (overrideHost?: string) => {
    const hostToUse = overrideHost ?? targetHostUrl;
    try {
      const [info, list] = await Promise.all([
        lanClient.fetchLanInfo(hostToUse),
        lanClient.fetchRooms(hostToUse),
      ]);
      setLanInfo(info);
      setRooms(list);
      setLocalError(null);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'No se pudo consultar el servidor LAN.'
      );
    }
  }, [lanClient, targetHostUrl]);

  useEffect(() => {
    if (tab === 'lan' || lanRoom) {
      void refreshLan();
    }
  }, [tab, lanRoom, refreshLan]);

  const persistName = (next: string) => {
    setPlayerName(next);
    try {
      localStorage.setItem('nexus_player_name_v1', next);
    } catch {
      // Ignore storage errors
    }
  };

  const selectedVehicle =
    VEHICLE_CATALOG.find((v) => v.id === config.vehicleId) ?? VEHICLE_CATALOG[0];

  const handleP1VehicleChange = (value: string) => {
    onUiSound('click');
    if (value.startsWith('custom:')) {
      onSelectCustomVehicle(value.slice(7));
    } else {
      onUpdateConfig({ vehicleId: value });
    }
  };

  const handleAssignControl = (player: 'p1' | 'p2', source: SplitPlayerInputSource) => {
    onUiSound('click');
    if (inputManager) {
      const updated = inputManager.setSplitControlSource(player, source);
      setSplitControls(updated);
    } else {
      setSplitControls((prev) =>
        player === 'p1'
          ? { p1Source: source, p2Source: source === prev.p2Source ? prev.p1Source : prev.p2Source }
          : { p1Source: source === prev.p1Source ? prev.p2Source : prev.p1Source, p2Source: source }
      );
    }
  };

  const handleCreateRoom = async () => {
    setBusy(true);
    setLocalError(null);
    onUiSound('confirm');
    try {
      await lanClient.createRoom({
        roomName: roomName.trim() || 'SALA LAN',
        playerName: playerName.trim() || 'PILOTO',
        vehicleId: selectedVehicle.id,
        vehicleName: selectedVehicle.name,
        trackId: config.trackId,
        laps: config.laps,
        botCount: Math.min(4, config.botCount),
        difficulty: config.difficulty,
        initialReality: config.initialReality,
        serverHostUrl: targetHostUrl,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Error al crear la sala.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async (codeOverride?: string) => {
    const code = (codeOverride ?? joinCode).trim().toUpperCase();
    if (!code) {
      setLocalError('Introduce el código de sala.');
      return;
    }
    setBusy(true);
    setLocalError(null);
    onUiSound('confirm');
    try {
      await lanClient.joinRoom({
        roomCode: code,
        playerName: playerName.trim() || 'PILOTO',
        vehicleId: selectedVehicle.id,
        vehicleName: selectedVehicle.name,
        serverHostUrl: targetHostUrl,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Error al unirse a la sala.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyUrl = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedUrl(true);
    window.setTimeout(() => setCopiedUrl(false), 1600);
  };

  // --- Active LAN Room Lobby ---
  if (lanRoom) {
    const me = lanRoom.players.find((p) => p.id === lanPlayerId);
    const isHost = Boolean(me?.isHost);
    const track = TRACK_CATALOG.find((t) => t.id === lanRoom.trackId) ?? TRACK_CATALOG[0];

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <div className="text-[11px] font-mono-tech text-[#00ff9d]">
              SALA LAN ACTIVA · CÓDIGO {lanRoom.code}
            </div>
            <h2 className="font-display text-lg font-bold text-[#eef2f6]">
              {lanRoom.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              onUiSound('back');
              lanClient.leaveRoom();
            }}
            className="px-3 py-1.5 rounded bg-[#230912] hover:bg-[#340d1b] border border-[#ff1e42]/45 text-xs text-[#ff8da1] cursor-pointer"
          >
            Salir de sala
          </button>
        </div>

        {/* Shareable LAN URL */}
        {lanInfo?.lanUrl && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#0c1220] border border-white/10 text-[11px] font-mono-tech">
            <span className="text-[#9fb0c4] truncate">
              Red local: <strong className="text-[#eef2f6]">{lanInfo.lanUrl}</strong>
            </span>
            <button
              type="button"
              onClick={() => handleCopyUrl(lanInfo.lanUrl!)}
              className="inline-flex items-center gap-1 text-[#00ff9d] hover:text-white cursor-pointer shrink-0"
            >
              <Copy className="w-3 h-3" />
              <span>{copiedUrl ? 'Copiado' : 'Copiar'}</span>
            </button>
          </div>
        )}

        {/* Host Room Controls */}
        {isHost ? (
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] text-[#8f9eb3] mb-1">Circuito</label>
              <select
                value={lanRoom.trackId}
                onChange={(e) => lanClient.updateRoomConfig({ trackId: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded bg-[#0e1320] border border-white/15 text-[#eef2f6]"
              >
                {TRACK_CATALOG.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-[#8f9eb3] mb-1">Vueltas</label>
                <select
                  value={lanRoom.laps}
                  onChange={(e) => lanClient.updateRoomConfig({ laps: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 rounded bg-[#0e1320] border border-white/15 text-[#eef2f6]"
                >
                  {[1, 2, 3, 5].map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#8f9eb3] mb-1">Bots IA</label>
                <select
                  value={lanRoom.botCount}
                  onChange={(e) => lanClient.updateRoomConfig({ botCount: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 rounded bg-[#0e1320] border border-white/15 text-[#eef2f6]"
                >
                  {[0, 1, 2, 3, 4].map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-xs font-mono-tech text-[#9fb0c4] bg-[#0c101b] border border-white/10 rounded px-3 py-2">
            {track.name} · {lanRoom.laps} vueltas · {lanRoom.botCount} bots IA
          </div>
        )}

        {/* Connected Players List */}
        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
          {lanRoom.players.map((p) => (
            <div
              key={p.id}
              className={`flex items-center justify-between px-3 py-2 rounded border text-xs ${
                p.id === lanPlayerId
                  ? 'bg-[#0b1f18] border-[#00ff9d]/50'
                  : 'bg-[#0c101b] border-white/10'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono-tech text-[#8f9eb3]">#{p.gridSlot + 1}</span>
                <span className="font-display font-bold text-[#eef2f6] truncate">
                  {p.name}
                </span>
                {p.isHost && (
                  <span className="text-[10px] font-mono-tech text-[#00ff9d]">HOST</span>
                )}
              </div>
              <div className="flex items-center gap-2.5 text-[11px] font-mono-tech shrink-0">
                <span className="text-[#9fb0c4]">{p.vehicleName}</span>
                <span className={p.ready ? 'text-[#00ff9d]' : 'text-[#f59e0b]'}>
                  {p.connected ? (p.ready ? 'LISTO' : 'ESPERANDO') : 'OFFLINE'}
                </span>
              </div>
            </div>
          ))}
        </div>

        {(localError || lanError) && (
          <div className="text-xs text-[#ff8da1] bg-[#2a0814] border border-[#ff1e42]/40 rounded px-3 py-2">
            {localError || lanError}
          </div>
        )}

        {/* Lobby Actions */}
        <div className="flex items-center justify-between pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={() => {
              onUiSound('click');
              lanClient.setReady(!me?.ready);
            }}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded border text-xs font-medium cursor-pointer ${
              me?.ready
                ? 'bg-[#0b1f18] border-[#00ff9d] text-[#00ff9d]'
                : 'bg-[#0e1320] border-white/15 text-[#eef2f6]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{me?.ready ? 'Listo' : 'Marcar listo'}</span>
          </button>

          {isHost ? (
            <button
              type="button"
              onClick={() => {
                onUiSound('confirm');
                lanClient.startRace();
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] font-display font-bold text-xs cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Iniciar carrera LAN</span>
            </button>
          ) : (
            <span className="text-[11px] font-mono-tech text-[#8f9eb3]">
              Esperando que el anfitrión inicie...
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="border-b border-white/10 pb-3">
        <h2 className="font-display text-lg font-bold text-[#eef2f6]">
          Multijugador Local y LAN
        </h2>
        <p className="text-xs text-[#8f9eb3]">
          Juega en pantalla dividida (1 PC) con controles independientes o en salas LAN reales por WebSocket.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            onUiSound('click');
            setTab('split');
          }}
          className={`flex items-center justify-center gap-2 py-2.5 rounded border text-xs font-display font-bold cursor-pointer ${
            tab === 'split'
              ? 'bg-[#0b1f18] border-[#00ff9d] text-[#00ff9d]'
              : 'bg-[#0c101b] border-white/12 text-[#c8d4e3]'
          }`}
        >
          <Monitor className="w-4 h-4" />
          <span>Local 2P (1 PC)</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onUiSound('click');
            setTab('lan');
          }}
          className={`flex items-center justify-center gap-2 py-2.5 rounded border text-xs font-display font-bold cursor-pointer ${
            tab === 'lan'
              ? 'bg-[#0b1f18] border-[#00ff9d] text-[#00ff9d]'
              : 'bg-[#0c101b] border-white/12 text-[#c8d4e3]'
          }`}
        >
          <Wifi className="w-4 h-4" />
          <span>Salas LAN</span>
        </button>
      </div>

      {tab === 'split' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-[11px] font-mono-tech text-[#9fb0c4] bg-[#0a0e18] border border-white/10 rounded px-3 py-1.5">
            <span className="inline-flex items-center gap-1.5">
              <Gamepad2 className="w-3.5 h-3.5 text-[#00ff9d]" />
              <span>Mandos detectados: {connectedPadsCount}</span>
            </span>
            <span className="text-[#7f92a8]">Asignación sin conflictos</span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            {/* Player 1 */}
            <div className="p-3 rounded bg-[#0c101b] border border-[#00ff9d]/35 space-y-2">
              <div className="font-mono-tech text-[#00ff9d] font-bold">JUGADOR 1 (Izq.)</div>
              <div>
                <label className="block text-[10px] text-[#8f9eb3] mb-1">Vehículo</label>
                <select
                  value={activeCustomVehicleId ? `custom:${activeCustomVehicleId}` : config.vehicleId}
                  onChange={(e) => handleP1VehicleChange(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-[#070a12] border border-white/15 text-xs text-[#eef2f6]"
                >
                  {VEHICLE_CATALOG.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                  {customVehicles.map((cv) => (
                    <option key={cv.id} value={`custom:${cv.id}`}>
                      GLB · {cv.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-[#8f9eb3] mb-1">Control asignado</label>
                <select
                  value={splitControls.p1Source}
                  onChange={(e) => handleAssignControl('p1', e.target.value as SplitPlayerInputSource)}
                  className="w-full px-2 py-1 rounded bg-[#070a12] border border-[#00ff9d]/35 text-xs text-[#eef2f6]"
                >
                  {INPUT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Player 2 */}
            <div className="p-3 rounded bg-[#0c101b] border border-[#ff1e42]/35 space-y-2">
              <div className="font-mono-tech text-[#ff8da1] font-bold">JUGADOR 2 (Der.)</div>
              <div>
                <label className="block text-[10px] text-[#8f9eb3] mb-1">Vehículo</label>
                <select
                  value={player2VehicleSelection}
                  onChange={(e) => {
                    onUiSound('click');
                    setPlayer2VehicleSelection(e.target.value);
                  }}
                  className="w-full px-2 py-1 rounded bg-[#070a12] border border-white/15 text-xs text-[#eef2f6]"
                >
                  {VEHICLE_CATALOG.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                  {customVehicles.map((cv) => (
                    <option key={cv.id} value={`custom:${cv.id}`}>
                      GLB · {cv.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] text-[#8f9eb3] mb-1">Control asignado</label>
                <select
                  value={splitControls.p2Source}
                  onChange={(e) => handleAssignControl('p2', e.target.value as SplitPlayerInputSource)}
                  className="w-full px-2 py-1 rounded bg-[#070a12] border border-[#ff1e42]/35 text-xs text-[#eef2f6]"
                >
                  {INPUT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs bg-[#0c101b] border border-white/10 rounded px-3 py-2">
            <span className="text-[#9fb0c4]">Rivales IA adicionales ({splitBots})</span>
            <div className="flex gap-1.5">
              {[0, 1, 2, 3, 4].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setSplitBots(n)}
                  className={`w-7 py-1 rounded font-mono-tech border cursor-pointer ${
                    splitBots === n
                      ? 'bg-[#00ff9d] text-[#05060a] border-[#00ff9d] font-bold'
                      : 'bg-[#070a12] border-white/12 text-[#c8d4e3]'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onUiSound('confirm');
              const isP2Custom = player2VehicleSelection.startsWith('custom:');
              onStartSplitScreen({
                player2VehicleId: isP2Custom ? 'spectre-k8' : player2VehicleSelection,
                player2CustomId: isP2Custom ? player2VehicleSelection.slice(7) : null,
                botCount: splitBots,
              });
            }}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] font-display font-bold text-xs cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Iniciar carrera en pantalla dividida</span>
          </button>
        </div>
      )}

      {tab === 'lan' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block text-[11px] text-[#8f9eb3] mb-1">Tu nombre</label>
              <input
                type="text"
                maxLength={20}
                value={playerName}
                onChange={(e) => persistName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-[#0e1320] border border-white/15 text-[#eef2f6]"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#8f9eb3] mb-1">Nombre de sala</label>
              <input
                type="text"
                maxLength={28}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded bg-[#0e1320] border border-white/15 text-[#eef2f6]"
              />
            </div>
          </div>

          <div className="text-xs">
            <label className="block text-[10px] text-[#8f9eb3] mb-1">
              IP / URL del anfitrión (opcional, vacío = este equipo)
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="Ej: 192.168.1.50:3000"
                value={targetHostUrl}
                onChange={(e) => setTargetHostUrl(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded bg-[#0e1320] border border-white/15 text-xs font-mono-tech text-[#eef2f6]"
              />
              <button
                type="button"
                onClick={() => void refreshLan(targetHostUrl)}
                className="px-2.5 py-1.5 rounded bg-[#141c2e] hover:bg-[#1d2842] border border-white/15 text-[11px] text-[#eef2f6] cursor-pointer whitespace-nowrap"
              >
                Conectar IP
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateRoom()}
              className="flex-1 py-2 rounded bg-[#00ff9d] hover:bg-[#33ffb1] disabled:opacity-50 text-[#05060a] font-display font-bold text-xs cursor-pointer"
            >
              Crear sala LAN
            </button>
            <div className="flex gap-1.5 flex-1">
              <input
                type="text"
                maxLength={6}
                placeholder="CÓDIGO"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                className="w-full px-2.5 py-1.5 rounded bg-[#0e1320] border border-white/15 text-xs font-mono-tech text-[#eef2f6] uppercase"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleJoinRoom()}
                className="px-3 py-2 rounded bg-[#141c2e] hover:bg-[#1d2842] border border-white/15 text-xs font-medium text-[#eef2f6] cursor-pointer whitespace-nowrap"
              >
                Unirse
              </button>
            </div>
          </div>

          {/* Open Rooms List */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono-tech text-[#8f9eb3]">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>Salas abiertas ({rooms.length})</span>
              </span>
              <button
                type="button"
                onClick={() => void refreshLan()}
                className="inline-flex items-center gap-1 hover:text-[#00ff9d] cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Actualizar</span>
              </button>
            </div>

            {rooms.length === 0 ? (
              <div className="text-[11px] text-[#7f92a8] bg-[#0c101b] border border-white/8 rounded px-3 py-2">
                No hay salas activas todavía. Crea una sala o conéctate mediante código / IP.
              </div>
            ) : (
              <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                {rooms.map((r) => (
                  <div
                    key={r.code}
                    className="flex items-center justify-between px-3 py-2 rounded bg-[#0c101b] border border-white/10 text-xs"
                  >
                    <div>
                      <span className="font-display font-bold text-[#eef2f6]">{r.name}</span>
                      <span className="ml-2 text-[11px] font-mono-tech text-[#00ff9d]">{r.code}</span>
                      <div className="text-[10px] font-mono-tech text-[#8f9eb3]">
                        Host: {r.hostName} · {r.playerCount}/{r.maxPlayers} · {r.laps} v
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || r.status !== 'lobby'}
                      onClick={() => void handleJoinRoom(r.code)}
                      className="px-2.5 py-1 rounded bg-[#0b1f18] hover:bg-[#113125] disabled:opacity-40 border border-[#00ff9d]/50 text-[11px] font-mono-tech text-[#00ff9d] cursor-pointer"
                    >
                      {r.status === 'lobby' ? 'ENTRAR' : 'EN CURSO'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {lanInfo && (
            <div className="text-[11px] text-[#8f9eb3] bg-[#0a0e18] border border-white/8 rounded p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2 font-mono-tech">
                <span className="text-[#c8d4e3] truncate">
                  IP LAN: <strong className="text-[#00ff9d]">{lanInfo.lanUrl ?? `Puerto ${lanInfo.port}`}</strong>
                </span>
                {lanInfo.lanUrl && (
                  <button
                    type="button"
                    onClick={() => handleCopyUrl(lanInfo.lanUrl!)}
                    className="text-[#00ff9d] hover:text-white cursor-pointer shrink-0"
                  >
                    {copiedUrl ? 'Copiado' : 'Copiar'}
                  </button>
                )}
              </div>
              <p className="text-[10px] leading-snug text-[#7f92a8]">{lanInfo.firewallNote}</p>
            </div>
          )}

          {(localError || lanError) && (
            <div className="text-xs text-[#ff8da1] bg-[#2a0814] border border-[#ff1e42]/40 rounded px-3 py-2">
              {localError || lanError}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
