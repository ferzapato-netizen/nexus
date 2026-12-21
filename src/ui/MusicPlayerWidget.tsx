import React, { useEffect, useRef, useState } from 'react';
import {
  Music2,
  Pause,
  Play,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MusicPlayer, MusicPlayerSnapshot } from '../audio/MusicPlayer';

interface MusicPlayerWidgetProps {
  musicPlayer: MusicPlayer | null;
  compact?: boolean;
}

export const MusicPlayerWidget: React.FC<MusicPlayerWidgetProps> = ({
  musicPlayer,
  compact = false,
}) => {
  const [snap, setSnap] = useState<MusicPlayerSnapshot | null>(() =>
    musicPlayer ? musicPlayer.getSnapshot() : null
  );
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!musicPlayer) return;
    return musicPlayer.onChange((next) => setSnap(next));
  }, [musicPlayer]);

  if (!musicPlayer || !snap) return null;

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const added = await musicPlayer.addLocalTrack(file);
      if (added) {
        await musicPlayer.selectTrack(added.id, true);
        if (!snap.isPlaying) {
          await musicPlayer.play();
        }
      }
      e.target.value = '';
    }
  };

  return (
    <div className="bg-[#0c101b] border border-white/12 rounded p-3 space-y-2.5 text-xs">
      {/* Header + Now Playing */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Music2 className="w-3.5 h-3.5 text-[#00ff9d] shrink-0" />
          <div className="min-w-0">
            <div className="font-display font-bold text-[#eef2f6] truncate">
              {snap.currentTrackTitle}
            </div>
            {!compact && (
              <div className="text-[10px] font-mono-tech text-[#8f9eb3]">
                {snap.isPlaying ? 'Reproduciendo' : 'En pausa'}
                {snap.autoSwitchByScene ? ' · Auto por escena' : ' · Selección manual'}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void musicPlayer.prev()}
            title="Pista anterior"
            className="p-1.5 rounded bg-[#070a12] hover:bg-[#141c2e] border border-white/10 text-[#dce4ee] cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void musicPlayer.togglePlay()}
            title={snap.isPlaying ? 'Pausar música' : 'Reproducir música'}
            className="p-1.5 rounded bg-[#00ff9d] hover:bg-[#33ffb1] text-[#05060a] cursor-pointer"
          >
            {snap.isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void musicPlayer.next(true)}
            title="Siguiente pista"
            className="p-1.5 rounded bg-[#070a12] hover:bg-[#141c2e] border border-white/10 text-[#dce4ee] cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => musicPlayer.setShuffle(!snap.shuffle)}
            title="Aleatorio"
            className={`p-1.5 rounded border cursor-pointer ${
              snap.shuffle
                ? 'bg-[#0b1f18] border-[#00ff9d] text-[#00ff9d]'
                : 'bg-[#070a12] border-white/10 text-[#8f9eb3] hover:text-[#eef2f6]'
            }`}
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => musicPlayer.toggleMusicMute()}
            title={snap.musicMuted ? 'Activar música' : 'Silenciar música'}
            className={`p-1.5 rounded border cursor-pointer ${
              snap.musicMuted
                ? 'bg-[#2a0814] border-[#ff1e42]/60 text-[#ff8da1]'
                : 'bg-[#070a12] border-white/10 text-[#00ff9d]'
            }`}
          >
            {snap.musicMuted ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Independent Music / SFX / Engine Volume Sliders */}
      <div className={`grid gap-2 ${compact ? 'grid-cols-2' : 'grid-cols-3'}`}>
        <label className="space-y-1 text-[10px] font-mono-tech text-[#9fb0c4]">
          <span className="flex justify-between">
            <span>Música</span>
            <span>{snap.musicMuted ? '0%' : `${Math.round(snap.musicVolume * 100)}%`}</span>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={snap.musicMuted ? 0 : snap.musicVolume}
            onChange={(e) => musicPlayer.setMusicVolume(Number(e.target.value))}
            className="w-full accent-[#00ff9d] cursor-pointer"
          />
        </label>
        <label className="space-y-1 text-[10px] font-mono-tech text-[#9fb0c4]">
          <span className="flex justify-between">
            <span>Efectos</span>
            <span>{Math.round(snap.sfxVolume * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={snap.sfxVolume}
            onChange={(e) => musicPlayer.setSfxVolume(Number(e.target.value))}
            className="w-full accent-[#00ff9d] cursor-pointer"
          />
        </label>
        {!compact && (
          <label className="space-y-1 text-[10px] font-mono-tech text-[#9fb0c4]">
            <span className="flex justify-between">
              <span>Motor</span>
              <span>{Math.round(snap.engineVolume * 100)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={snap.engineVolume}
              onChange={(e) => musicPlayer.setEngineVolume(Number(e.target.value))}
              className="w-full accent-[#00ff9d] cursor-pointer"
            />
          </label>
        )}
      </div>

      {/* Track List + Local Audio Import */}
      {!compact && (
        <div className="space-y-1.5 pt-1 border-t border-white/10">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tech text-[#8f9eb3]">
            <span>PISTAS ({snap.tracks.length})</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => musicPlayer.setAutoSwitchByScene(!snap.autoSwitchByScene)}
                className={`px-2 py-0.5 rounded border cursor-pointer ${
                  snap.autoSwitchByScene
                    ? 'bg-[#0b1f18] border-[#00ff9d]/60 text-[#00ff9d]'
                    : 'bg-[#070a12] border-white/10 text-[#8f9eb3]'
                }`}
              >
                Auto escena
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#141c2e] hover:bg-[#1e2a45] border border-white/15 text-[#eef2f6] cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                <span>Importar audio</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".mp3,.ogg,.wav,.m4a,audio/*"
                onChange={(e) => void handleImport(e)}
                className="hidden"
              />
            </div>
          </div>

          <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
            {snap.tracks.map((track) => {
              const active = track.id === snap.currentTrackId;
              return (
                <div
                  key={track.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border ${
                    active
                      ? 'bg-[#0b1f18] border-[#00ff9d]/70 text-[#eef2f6]'
                      : 'bg-[#070a12] border-white/8 text-[#b4c2d4] hover:border-white/20'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void musicPlayer.selectTrack(track.id, true)}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="font-display text-[11px] font-bold truncate">
                      {track.title}
                    </div>
                    <div className="text-[10px] font-mono-tech text-[#8394a8] truncate">
                      {track.subtitle}
                    </div>
                  </button>
                  {track.source === 'local' && (
                    <button
                      type="button"
                      onClick={() => void musicPlayer.removeLocalTrack(track.id)}
                      title="Eliminar pista local"
                      className="p-1 rounded hover:bg-[#2a0814] text-[#ff8da1] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {snap.errorMessage && (
            <div className="text-[10px] text-[#ff8da1]">{snap.errorMessage}</div>
          )}
        </div>
      )}

      {/* Compact Track Selector Dropdown inside Pause */}
      {compact && (
        <div className="flex items-center gap-1.5">
          <select
            value={snap.currentTrackId}
            onChange={(e) => void musicPlayer.selectTrack(e.target.value, true)}
            className="flex-1 px-2 py-1 rounded bg-[#070a12] border border-white/15 text-[11px] text-[#eef2f6]"
          >
            {snap.tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            title="Importar audio local (.mp3/.ogg/.wav)"
            className="p-1.5 rounded bg-[#141c2e] hover:bg-[#1e2a45] border border-white/15 text-[#eef2f6] cursor-pointer"
          >
            <Upload className="w-3 h-3" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".mp3,.ogg,.wav,.m4a,audio/*"
            onChange={(e) => void handleImport(e)}
            className="hidden"
          />
        </div>
      )}
    </div>
  );
};
