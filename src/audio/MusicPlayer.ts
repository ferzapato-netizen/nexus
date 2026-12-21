import { AudioSceneState } from '../types/game';
import { AudioEngine } from './AudioEngine';

export type MusicTrackSource = 'procedural' | 'local';

export interface MusicTrackInfo {
  id: string;
  title: string;
  subtitle: string;
  source: MusicTrackSource;
  bpm?: number;
  mood: 'ambient' | 'darkwave' | 'corrupt' | 'drift' | 'custom';
}

export interface MusicPlayerSnapshot {
  tracks: MusicTrackInfo[];
  currentTrackId: string;
  currentTrackTitle: string;
  isPlaying: boolean;
  shuffle: boolean;
  autoSwitchByScene: boolean;
  musicVolume: number;
  sfxVolume: number;
  engineVolume: number;
  musicMuted: boolean;
  errorMessage: string | null;
}

interface ProceduralTrackPreset extends MusicTrackInfo {
  source: 'procedural';
  bpm: number;
  roots: number[];
  victoryRoots: number[];
  bassOffsets: number[];
  leadScale: number[];
  padWaveform: OscillatorType;
  leadWaveform: OscillatorType;
  bassQ: number;
  drumIntensity: number;
  reverbFilterHz: number;
}

interface StoredLocalTrackMeta {
  id: string;
  title: string;
  size: number;
  mimeType: string;
  addedAt: number;
}

interface StoredLocalTrackRecord extends StoredLocalTrackMeta {
  buffer: ArrayBuffer;
}

interface StoredMusicPrefs {
  currentTrackId: string;
  isPlaying: boolean;
  shuffle: boolean;
  autoSwitchByScene: boolean;
}

const PREFS_KEY = 'nexus_music_player_prefs_v1';
const DB_NAME = 'nexus_custom_music_db';
const STORE_NAME = 'tracks';
const DB_VERSION = 1;

export const BUILTIN_MUSIC_TRACKS: ProceduralTrackPreset[] = [
  {
    id: 'catedral-nocturna',
    title: 'Catedral Nocturna',
    subtitle: 'Ambiente gótico · 92 BPM',
    source: 'procedural',
    bpm: 92,
    mood: 'ambient',
    roots: [73.42, 65.41, 58.27, 55.0], // D2, C2, Bb1, A1
    victoryRoots: [73.42, 82.41, 98.0, 110.0],
    bassOffsets: [1, 1, 1.5, 1, 1.189, 1, 1.335, 1],
    leadScale: [293.66, 349.23, 440.0, 523.25, 587.33, 659.25],
    padWaveform: 'triangle',
    leadWaveform: 'sine',
    bassQ: 1.8,
    drumIntensity: 0.35,
    reverbFilterHz: 880,
  },
  {
    id: 'senal-oscura',
    title: 'Señal Oscura',
    subtitle: 'Darkwave de carrera · 134 BPM',
    source: 'procedural',
    bpm: 134,
    mood: 'darkwave',
    roots: [73.42, 58.27, 49.0, 55.0], // D2, Bb1, G1, A1
    victoryRoots: [73.42, 82.41, 98.0, 110.0],
    bassOffsets: [1, 1, 2, 1, 1.5, 1, 1.335, 1.122],
    leadScale: [293.66, 349.23, 440.0, 466.16, 554.37, 587.33],
    padWaveform: 'sawtooth',
    leadWaveform: 'sawtooth',
    bassQ: 3.5,
    drumIntensity: 1.0,
    reverbFilterHz: 1120,
  },
  {
    id: 'fractura-matrix',
    title: 'Fractura Matrix',
    subtitle: 'Industrial corrupto · 146 BPM',
    source: 'procedural',
    bpm: 146,
    mood: 'corrupt',
    roots: [82.41, 87.31, 65.41, 73.42], // E2, F2, C2, D2 (Phrygian)
    victoryRoots: [82.41, 98.0, 110.0, 123.47],
    bassOffsets: [1, 1.059, 1, 1.5, 2, 1, 1.498, 1.059],
    leadScale: [329.63, 349.23, 440.0, 493.88, 523.25, 659.25],
    padWaveform: 'sawtooth',
    leadWaveform: 'square',
    bassQ: 5.2,
    drumIntensity: 1.15,
    reverbFilterHz: 1480,
  },
  {
    id: 'deriva-abismal',
    title: 'Deriva Abismal',
    subtitle: 'Synthwave nocturno · 118 BPM',
    source: 'procedural',
    bpm: 118,
    mood: 'drift',
    roots: [65.41, 51.91, 58.27, 49.0], // C2, Ab1, Bb1, G1
    victoryRoots: [65.41, 73.42, 87.31, 98.0],
    bassOffsets: [1, 1, 1.5, 2, 1, 1.5, 1.335, 1.189],
    leadScale: [261.63, 311.13, 349.23, 392.0, 466.16, 523.25],
    padWaveform: 'triangle',
    leadWaveform: 'sawtooth',
    bassQ: 2.8,
    drumIntensity: 0.78,
    reverbFilterHz: 1020,
  },
];

function openMusicDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Error abriendo IndexedDB'));
  });
}

/**
 * Integrated Music Player for NEXUS: DEAD SIGNAL.
 * - 4 distinct built-in original procedural synth tracks (zero external/copyrighted audio)
 * - Optional local audio import (.mp3 / .ogg / .wav) persisted in IndexedDB
 * - Smooth gain crossfades between tracks, play/pause, next/prev, shuffle, scene auto-switch
 * - Persists user preferences in localStorage; single engine-owned instance prevents duplication
 */
export class MusicPlayer {
  private readonly audio: AudioEngine;
  private prefs: StoredMusicPrefs;
  private localTracks = new Map<string, StoredLocalTrackMeta>();
  private memoryBuffers = new Map<string, ArrayBuffer>();
  private decodedCache = new Map<string, AudioBuffer>();

  private activeProceduralGain: GainNode | null = null;
  private activeLocalSource: AudioBufferSourceNode | null = null;
  private activeLocalGain: GainNode | null = null;

  private activeTrackId: string;
  private isPlaying: boolean;
  private runningScheduler = false;
  private nextStepTime = 0;
  private currentStep = 0;
  private energy = 0.14;
  private realityBlend = 0;
  private sceneState: AudioSceneState = 'menu';
  private lastSceneTrackHint: AudioSceneState = 'menu';
  private noiseBuffer: AudioBuffer | null = null;
  private errorMessage: string | null = null;
  private listeners = new Set<(snap: MusicPlayerSnapshot) => void>();
  private dbLoaded = false;

  constructor(audio: AudioEngine) {
    this.audio = audio;
    this.prefs = this.loadPrefs();
    this.activeTrackId = this.prefs.currentTrackId;
    this.isPlaying = this.prefs.isPlaying;
    void this.loadLocalTracksFromDb();
  }

  private loadPrefs(): StoredMusicPrefs {
    const fallback: StoredMusicPrefs = {
      currentTrackId: BUILTIN_MUSIC_TRACKS[0].id,
      isPlaying: true,
      shuffle: false,
      autoSwitchByScene: true,
    };
    try {
      if (typeof localStorage === 'undefined') return fallback;
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredMusicPrefs>;
        return {
          currentTrackId:
            typeof parsed.currentTrackId === 'string' && parsed.currentTrackId.length > 0
              ? parsed.currentTrackId
              : fallback.currentTrackId,
          isPlaying: parsed.isPlaying !== undefined ? Boolean(parsed.isPlaying) : fallback.isPlaying,
          shuffle: Boolean(parsed.shuffle),
          autoSwitchByScene:
            parsed.autoSwitchByScene !== undefined
              ? Boolean(parsed.autoSwitchByScene)
              : fallback.autoSwitchByScene,
        };
      }
    } catch {
      // Ignore storage errors
    }
    return fallback;
  }

  private savePrefs(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
      }
    } catch {
      // Ignore storage errors
    }
  }

  private async loadLocalTracksFromDb(): Promise<void> {
    if (this.dbLoaded) return;
    this.dbLoaded = true;
    try {
      const db = await openMusicDb();
      const records = await new Promise<StoredLocalTrackRecord[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as StoredLocalTrackRecord[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      for (const rec of records) {
        this.localTracks.set(rec.id, {
          id: rec.id,
          title: rec.title,
          size: rec.size,
          mimeType: rec.mimeType,
          addedAt: rec.addedAt,
        });
        this.memoryBuffers.set(rec.id, rec.buffer);
      }
      db.close();
      // Fall back safely if saved track ID was deleted
      if (!this.getTrackById(this.activeTrackId)) {
        this.activeTrackId = BUILTIN_MUSIC_TRACKS[0].id;
        this.prefs.currentTrackId = this.activeTrackId;
        this.savePrefs();
      }
      this.emit();
    } catch {
      // Graceful fallback when IndexedDB is unavailable
    }
  }

  public getAllTracks(): MusicTrackInfo[] {
    const locals: MusicTrackInfo[] = Array.from(this.localTracks.values())
      .sort((a, b) => a.addedAt - b.addedAt)
      .map((meta) => ({
        id: meta.id,
        title: meta.title,
        subtitle: `Audio local · ${(meta.size / (1024 * 1024)).toFixed(1)} MB`,
        source: 'local',
        mood: 'custom',
      }));
    return [...BUILTIN_MUSIC_TRACKS, ...locals];
  }

  private getTrackById(id: string): MusicTrackInfo | undefined {
    const builtIn = BUILTIN_MUSIC_TRACKS.find((t) => t.id === id);
    if (builtIn) return builtIn;
    const local = this.localTracks.get(id);
    if (local) {
      return {
        id: local.id,
        title: local.title,
        subtitle: `Audio local · ${(local.size / (1024 * 1024)).toFixed(1)} MB`,
        source: 'local',
        mood: 'custom',
      };
    }
    return undefined;
  }

  private getProceduralPreset(id: string): ProceduralTrackPreset | undefined {
    return BUILTIN_MUSIC_TRACKS.find((t) => t.id === id);
  }

  public getSnapshot(): MusicPlayerSnapshot {
    const current = this.getTrackById(this.activeTrackId) ?? BUILTIN_MUSIC_TRACKS[0];
    return {
      tracks: this.getAllTracks(),
      currentTrackId: current.id,
      currentTrackTitle: current.title,
      isPlaying: this.isPlaying,
      shuffle: this.prefs.shuffle,
      autoSwitchByScene: this.prefs.autoSwitchByScene,
      musicVolume: this.audio.getMusicVolume(),
      sfxVolume: this.audio.getSfxVolume(),
      engineVolume: this.audio.getEngineVolume(),
      musicMuted: this.audio.isMusicMuted(),
      errorMessage: this.errorMessage,
    };
  }

  public onChange(listener: (snap: MusicPlayerSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  public getIntensityLabel(): string {
    const current = this.getTrackById(this.activeTrackId);
    const title = current ? current.title.toUpperCase() : 'NEXUS OST';
    if (!this.isPlaying || this.audio.isMusicMuted()) {
      return `${title} · PAUSA`;
    }
    if (this.sceneState === 'paused') {
      return `${title} · PAUSADO`;
    }
    if (this.realityBlend > 0.5) {
      return `${title} · CORRUPTA`;
    }
    return title;
  }

  public async play(): Promise<void> {
    await this.audio.unlock();
    this.isPlaying = true;
    this.prefs.isPlaying = true;
    this.errorMessage = null;
    this.savePrefs();
    this.startCurrentTrackWithCrossfade();
    this.emit();
  }

  public pause(): void {
    this.isPlaying = false;
    this.prefs.isPlaying = false;
    this.savePrefs();
    this.fadeOutActiveLocal(0.35);
    this.fadeProceduralGain(0.0001, 0.3);
    this.emit();
  }

  public async togglePlay(): Promise<boolean> {
    if (this.isPlaying) {
      this.pause();
      return false;
    }
    await this.play();
    return true;
  }

  public async selectTrack(trackId: string, manual = true): Promise<void> {
    if (!this.getTrackById(trackId)) return;
    if (manual) {
      this.prefs.autoSwitchByScene = false;
    }
    if (this.activeTrackId === trackId && this.isPlaying) {
      this.savePrefs();
      this.emit();
      return;
    }
    this.activeTrackId = trackId;
    this.prefs.currentTrackId = trackId;
    this.currentStep = 0;
    this.errorMessage = null;
    this.savePrefs();

    if (this.isPlaying) {
      await this.audio.unlock();
      this.startCurrentTrackWithCrossfade();
    }
    this.emit();
  }

  public async next(manual = true): Promise<void> {
    const all = this.getAllTracks();
    if (all.length === 0) return;
    let nextId = all[0].id;
    if (this.prefs.shuffle && all.length > 1) {
      const candidates = all.filter((t) => t.id !== this.activeTrackId);
      nextId = candidates[Math.floor(Math.random() * candidates.length)].id;
    } else {
      const idx = all.findIndex((t) => t.id === this.activeTrackId);
      nextId = all[(idx + 1) % all.length].id;
    }
    await this.selectTrack(nextId, manual);
  }

  public async prev(): Promise<void> {
    const all = this.getAllTracks();
    if (all.length === 0) return;
    const idx = all.findIndex((t) => t.id === this.activeTrackId);
    const prevIdx = (idx - 1 + all.length) % all.length;
    await this.selectTrack(all[prevIdx].id, true);
  }

  public setShuffle(enabled: boolean): void {
    this.prefs.shuffle = enabled;
    this.savePrefs();
    this.emit();
  }

  public setAutoSwitchByScene(enabled: boolean): void {
    this.prefs.autoSwitchByScene = enabled;
    this.savePrefs();
    this.emit();
  }

  public setMusicVolume(volume: number): void {
    this.audio.setMusicVolume(volume);
    this.emit();
  }

  public setSfxVolume(volume: number): void {
    this.audio.setSfxVolume(volume);
    this.emit();
  }

  public setEngineVolume(volume: number): void {
    this.audio.setEngineVolume(volume);
    this.emit();
  }

  public toggleMusicMute(): void {
    this.audio.toggleMusicMute();
    this.emit();
  }

  public async addLocalTrack(file: File): Promise<MusicTrackInfo | null> {
    const extOk = /\.(mp3|ogg|wav|m4a)$/i.test(file.name);
    if (!extOk) {
      this.errorMessage = 'Formato no compatible. Usa archivos .mp3, .ogg o .wav.';
      this.emit();
      return null;
    }
    try {
      const buffer = await file.arrayBuffer();
      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const title = file.name.replace(/\.(mp3|ogg|wav|m4a)$/i, '').slice(0, 42) || 'Pista local';
      const meta: StoredLocalTrackMeta = {
        id,
        title,
        size: buffer.byteLength,
        mimeType: file.type || 'audio/mpeg',
        addedAt: Date.now(),
      };
      this.localTracks.set(id, meta);
      this.memoryBuffers.set(id, buffer);
      this.errorMessage = null;

      try {
        const db = await openMusicDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          tx.objectStore(STORE_NAME).put({ ...meta, buffer });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      } catch {
        // Still playable in-memory during this session
      }

      this.emit();
      return {
        id,
        title,
        subtitle: `Audio local · ${(meta.size / (1024 * 1024)).toFixed(1)} MB`,
        source: 'local',
        mood: 'custom',
      };
    } catch {
      this.errorMessage = 'No se pudo leer el archivo de audio.';
      this.emit();
      return null;
    }
  }

  public async removeLocalTrack(trackId: string): Promise<void> {
    if (!this.localTracks.has(trackId)) return;
    this.localTracks.delete(trackId);
    this.memoryBuffers.delete(trackId);
    this.decodedCache.delete(trackId);

    try {
      const db = await openMusicDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(trackId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      db.close();
    } catch {
      // Ignore IndexedDB delete failure
    }

    if (this.activeTrackId === trackId) {
      await this.selectTrack(BUILTIN_MUSIC_TRACKS[0].id, false);
    } else {
      this.emit();
    }
  }

  private ensureProceduralGain(): GainNode | null {
    const ctx = this.audio.ctx;
    const bus = this.audio.musicBus;
    if (!ctx || !bus) return null;
    if (!this.activeProceduralGain) {
      this.activeProceduralGain = ctx.createGain();
      this.activeProceduralGain.gain.value = 0.0001;
      this.activeProceduralGain.connect(bus);
    }
    return this.activeProceduralGain;
  }

  private fadeProceduralGain(target: number, durationSec: number): void {
    const ctx = this.audio.ctx;
    if (!ctx || !this.activeProceduralGain) return;
    const now = ctx.currentTime;
    this.activeProceduralGain.gain.cancelScheduledValues(now);
    this.activeProceduralGain.gain.setTargetAtTime(Math.max(0.0001, target), now, durationSec / 3);
  }

  private fadeOutActiveLocal(durationSec: number): void {
    const src = this.activeLocalSource;
    const gain = this.activeLocalGain;
    this.activeLocalSource = null;
    this.activeLocalGain = null;
    if (!src || !gain || !this.audio.ctx) return;

    const now = this.audio.ctx.currentTime;
    try {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, Math.max(0.05, durationSec / 3));
      src.stop(now + durationSec + 0.05);
    } catch {
      // Ignore if already stopped
    }
    setTimeout(() => {
      try {
        src.disconnect();
        gain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }, Math.ceil((durationSec + 0.15) * 1000));
  }

  private startCurrentTrackWithCrossfade(): void {
    if (!this.audio.isReady() || !this.audio.ctx || !this.audio.musicBus) return;
    const current = this.getTrackById(this.activeTrackId);
    if (!current) return;

    if (current.source === 'local') {
      this.fadeProceduralGain(0.0001, 0.75);
      void this.playLocalTrack(current.id);
    } else {
      this.fadeOutActiveLocal(0.75);
      const gain = this.ensureProceduralGain();
      if (gain) {
        this.fadeProceduralGain(1.0, 0.75);
      }
      this.nextStepTime = this.audio.ctx.currentTime + 0.05;
      this.runningScheduler = true;
    }
  }

  private async playLocalTrack(trackId: string): Promise<void> {
    const ctx = this.audio.ctx;
    const bus = this.audio.musicBus;
    if (!ctx || !bus) return;

    let decoded = this.decodedCache.get(trackId);
    if (!decoded) {
      const raw = this.memoryBuffers.get(trackId);
      if (!raw) {
        this.errorMessage = 'No se encontró el búfer de audio local.';
        this.emit();
        return;
      }
      try {
        decoded = await ctx.decodeAudioData(raw.slice(0));
        this.decodedCache.set(trackId, decoded);
      } catch {
        this.errorMessage = 'Error decodificando el archivo de audio local.';
        this.emit();
        await this.selectTrack(BUILTIN_MUSIC_TRACKS[0].id, false);
        return;
      }
    }

    // Abort if user switched away while decoding
    if (this.activeTrackId !== trackId || !this.isPlaying) return;

    this.fadeOutActiveLocal(0.7);
    const src = ctx.createBufferSource();
    src.buffer = decoded;
    src.loop = !this.prefs.shuffle;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.92, ctx.currentTime + 0.75);

    src.connect(gain);
    gain.connect(bus);
    src.onended = () => {
      if (this.activeLocalSource === src && this.isPlaying && this.prefs.shuffle) {
        void this.next(false);
      }
    };
    src.start(0);

    this.activeLocalSource = src;
    this.activeLocalGain = gain;
  }

  public update(speedNormalized: number, realityBlend: number, sceneState: AudioSceneState): void {
    this.realityBlend = realityBlend;
    this.sceneState = sceneState;

    // Optional automatic mood switch between Menu and Race (never interrupts user manual track choice)
    if (this.prefs.autoSwitchByScene && sceneState !== this.lastSceneTrackHint) {
      this.lastSceneTrackHint = sceneState;
      const desiredId =
        sceneState === 'menu' || sceneState === 'prep'
          ? 'catedral-nocturna'
          : sceneState === 'race'
            ? realityBlend > 0.55
              ? 'fractura-matrix'
              : 'senal-oscura'
            : null;
      if (desiredId && desiredId !== this.activeTrackId && this.getTrackById(desiredId)?.source === 'procedural') {
        this.activeTrackId = desiredId;
        this.prefs.currentTrackId = desiredId;
        this.savePrefs();
        if (this.isPlaying && this.audio.isReady()) {
          this.startCurrentTrackWithCrossfade();
        }
        this.emit();
      }
    }

    let targetEnergy = 0.14;
    switch (sceneState) {
      case 'menu':
        targetEnergy = 0.14;
        break;
      case 'prep':
        targetEnergy = 0.24;
        break;
      case 'countdown':
        targetEnergy = 0.36;
        break;
      case 'paused':
        targetEnergy = 0.08;
        break;
      case 'victory':
        targetEnergy = 0.58;
        break;
      case 'defeat':
        targetEnergy = 0.10;
        break;
      case 'race':
      default:
        targetEnergy = 0.28 + speedNormalized * 0.72;
        break;
    }
    this.energy += (targetEnergy - this.energy) * 0.08;

    if (!this.isPlaying || !this.audio.isReady() || !this.audio.ctx || !this.audio.musicBus) {
      return;
    }

    const current = this.getTrackById(this.activeTrackId) ?? BUILTIN_MUSIC_TRACKS[0];
    if (current.source === 'local') {
      if (!this.activeLocalSource && this.memoryBuffers.has(current.id)) {
        this.startCurrentTrackWithCrossfade();
      }
      return;
    }

    // Procedural track scheduling
    const preset = this.getProceduralPreset(current.id) ?? BUILTIN_MUSIC_TRACKS[0];
    const stepDuration = 60 / preset.bpm / 4;
    const bus = this.ensureProceduralGain();
    if (!bus) return;

    if (!this.runningScheduler) {
      this.runningScheduler = true;
      this.nextStepTime = this.audio.ctx.currentTime + 0.05;
      this.buildNoiseBuffer(this.audio.ctx);
      this.fadeProceduralGain(1.0, 0.45);
    } else if (!this.noiseBuffer) {
      this.buildNoiseBuffer(this.audio.ctx);
    }

    // Avoid runaway backlog after tab backgrounding or pause
    if (this.nextStepTime < this.audio.ctx.currentTime - 0.15) {
      this.nextStepTime = this.audio.ctx.currentTime + 0.05;
    }

    while (this.nextStepTime < this.audio.ctx.currentTime + 0.1) {
      this.scheduleStep(preset, bus, stepDuration, this.currentStep, this.nextStepTime);
      this.nextStepTime += stepDuration;
      this.currentStep = (this.currentStep + 1) % 64;
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): void {
    const len = Math.floor(ctx.sampleRate * 0.35);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private scheduleStep(
    preset: ProceduralTrackPreset,
    dest: AudioNode,
    stepDuration: number,
    step: number,
    time: number
  ): void {
    const ctx = this.audio.ctx;
    if (!ctx) return;

    const bar = Math.floor(step / 16);
    const stepInBar = step % 16;
    const chordIdx = bar % preset.roots.length;
    const roots = this.sceneState === 'victory' ? preset.victoryRoots : preset.roots;
    const rootFreq = roots[chordIdx];

    if (stepInBar === 0) {
      const padVol = this.sceneState === 'paused' ? 0.032 : this.sceneState === 'defeat' ? 0.055 : 0.092;
      this.triggerPad(
        ctx,
        dest,
        rootFreq * 2,
        time,
        stepDuration * 15.5,
        padVol,
        preset.padWaveform,
        preset.reverbFilterHz,
        this.sceneState === 'victory'
      );
    }

    if (this.sceneState === 'paused') return;

    if (this.sceneState === 'defeat') {
      if (stepInBar === 0) {
        this.triggerBass(ctx, dest, rootFreq, time, stepDuration, 0.08, preset.bassQ);
      }
      return;
    }

    if (this.sceneState === 'countdown') {
      if (stepInBar % 4 === 0) {
        this.triggerBass(ctx, dest, rootFreq * 1.5, time, stepDuration, 0.14, preset.bassQ);
      }
      return;
    }

    if (this.sceneState === 'victory') {
      if (step % 2 === 0) {
        const note = preset.leadScale[(step + bar) % preset.leadScale.length];
        this.triggerLead(ctx, dest, note, time, stepDuration, 0.08, preset.leadWaveform);
      }
      if (stepInBar % 4 === 0) {
        this.triggerKick(ctx, dest, time, 0.22);
      }
      return;
    }

    // Menu / Ambient arpeggio so every preset sounds distinct immediately on selection
    if (this.sceneState === 'menu' || this.sceneState === 'prep') {
      if (preset.mood !== 'ambient' && stepInBar % 4 === 0) {
        this.triggerKick(ctx, dest, time, 0.16 * preset.drumIntensity);
      }
      if (step % 4 === 0) {
        const note = preset.leadScale[(step / 4 + bar) % preset.leadScale.length];
        this.triggerLead(ctx, dest, note, time, stepDuration * 2.2, 0.055, preset.leadWaveform);
      }
      if (preset.mood !== 'ambient' && step % 2 === 0) {
        const ratio = preset.bassOffsets[step % preset.bassOffsets.length];
        this.triggerBass(ctx, dest, rootFreq * ratio, time, stepDuration, 0.11, preset.bassQ);
      }
      return;
    }

    // Active Race layers
    if (this.energy > 0.22) {
      const bassLevel = Math.min(1, (this.energy - 0.22) / 0.28) * 0.21;
      const ratio = preset.bassOffsets[step % preset.bassOffsets.length];
      const glitchDetune = (this.realityBlend > 0.3 || preset.mood === 'corrupt') && step % 5 === 0 ? 1.06 : 1.0;
      this.triggerBass(ctx, dest, rootFreq * ratio * glitchDetune, time, stepDuration, bassLevel, preset.bassQ);
    }

    if (this.energy > 0.38 && preset.drumIntensity > 0) {
      const drumMix = Math.min(1, (this.energy - 0.38) / 0.32) * preset.drumIntensity;
      if (stepInBar % 4 === 0) {
        this.triggerKick(ctx, dest, time, 0.33 * drumMix);
      }
      if (stepInBar === 4 || stepInBar === 12) {
        this.triggerSnare(ctx, dest, time, 0.19 * drumMix);
      }
      if (stepInBar % 2 === 1) {
        this.triggerHiHat(ctx, dest, time, 0.07 * drumMix);
      }
    }

    const leadActivity = Math.max(
      this.energy > 0.65 ? (this.energy - 0.65) / 0.35 : preset.mood === 'ambient' ? 0.35 : 0.18,
      this.realityBlend * 0.85
    );
    if (leadActivity > 0.08 && (step % 2 === 0 || this.realityBlend > 0.5 || preset.mood === 'corrupt')) {
      const noteIdx = (step * 3 + bar) % preset.leadScale.length;
      const freq = preset.leadScale[noteIdx] * (this.realityBlend > 0.5 && step % 7 === 0 ? 1.5 : 1);
      this.triggerLead(ctx, dest, freq, time, stepDuration, 0.095 * leadActivity, preset.leadWaveform);
    }
  }

  private triggerPad(
    ctx: AudioContext,
    dest: AudioNode,
    baseFreq: number,
    time: number,
    dur: number,
    peakGain: number,
    waveform: OscillatorType,
    filterHz: number,
    majorThird = false
  ): void {
    const third = majorThird ? 1.2599 : 1.1892;
    const intervals = [1, third, 1.4983, 2];
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(
      (this.sceneState === 'paused' ? 320 : filterHz * 0.6) + this.energy * 420 + this.realityBlend * 380,
      time
    );
    filter.Q.value = 1.4;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(peakGain, time + 0.35);
    env.gain.setValueAtTime(peakGain * 0.82, time + dur * 0.75);
    env.gain.exponentialRampToValueAtTime(0.001, time + dur);

    filter.connect(env);
    env.connect(dest);

    intervals.forEach((mul, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? waveform : 'triangle';
      osc.frequency.setValueAtTime(baseFreq * mul, time);
      osc.detune.setValueAtTime((i - 1.5) * 6, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.05);
    });
  }

  private triggerBass(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    time: number,
    stepDuration: number,
    level: number,
    q: number
  ): void {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240 + this.energy * 740, time);
    filter.frequency.exponentialRampToValueAtTime(135, time + stepDuration * 0.9);
    filter.Q.value = q;

    const env = ctx.createGain();
    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + stepDuration * 0.92);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + stepDuration);
  }

  private triggerKick(ctx: AudioContext, dest: AudioNode, time: number, level: number): void {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, time);
    osc.frequency.exponentialRampToValueAtTime(38, time + 0.11);

    const env = ctx.createGain();
    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.19);

    osc.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + 0.2);
  }

  private triggerSnare(ctx: AudioContext, dest: AudioNode, time: number, level: number): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650 + this.realityBlend * 650, time);
    filter.Q.value = 1.8;

    const env = ctx.createGain();
    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.16);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(time);
    src.stop(time + 0.17);
  }

  private triggerHiHat(ctx: AudioContext, dest: AudioNode, time: number, level: number): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(6500, time);

    const env = ctx.createGain();
    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + 0.055);

    src.connect(filter);
    filter.connect(env);
    env.connect(dest);
    src.start(time);
    src.stop(time + 0.06);
  }

  private triggerLead(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    time: number,
    stepDuration: number,
    level: number,
    waveform: OscillatorType
  ): void {
    const osc = ctx.createOscillator();
    osc.type = this.realityBlend > 0.45 ? 'square' : waveform;
    osc.frequency.setValueAtTime(freq, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, time);
    filter.Q.value = 3.5;

    const env = ctx.createGain();
    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + stepDuration * 0.85);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + stepDuration * 0.9);
  }

  public dispose(): void {
    this.runningScheduler = false;
    this.fadeOutActiveLocal(0.05);
    if (this.activeProceduralGain) {
      try {
        this.activeProceduralGain.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.activeProceduralGain = null;
    }
    this.decodedCache.clear();
    this.memoryBuffers.clear();
    this.listeners.clear();
  }
}
