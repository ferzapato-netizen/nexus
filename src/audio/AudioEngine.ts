export type AudioBusName = 'music' | 'engine' | 'sfx';

export interface ExternalStemEntry {
  id: string;
  buffer: AudioBuffer;
  gainNode: GainNode;
}

/**
 * Modular Web Audio API hub with master dynamics compressor,
 * isolated buses (music, engine, sfx), and external audio stem loading
 * so licensed .ogg/.mp3/.wav tracks can be plugged in without rewriting systems.
 */
const AUDIO_PREFS_KEY = 'nexus_audio_prefs_v1';

interface StoredAudioPrefs {
  musicVolume: number;
  sfxVolume: number;
  engineVolume: number;
  musicMuted: boolean;
}

const DEFAULT_AUDIO_PREFS: StoredAudioPrefs = {
  musicVolume: 0.62,
  sfxVolume: 0.65,
  engineVolume: 0.42,
  musicMuted: false,
};

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

export class AudioEngine {
  public ctx: AudioContext | null = null;
  public masterGain: GainNode | null = null;
  public musicBus: GainNode | null = null;
  public engineBus: GainNode | null = null;
  public sfxBus: GainNode | null = null;

  private muted = false;
  private initialized = false;
  private prefs: StoredAudioPrefs;
  private externalStems = new Map<string, ExternalStemEntry>();

  constructor() {
    this.prefs = this.loadPrefs();
  }

  private loadPrefs(): StoredAudioPrefs {
    try {
      if (typeof localStorage === 'undefined') return { ...DEFAULT_AUDIO_PREFS };
      const raw = localStorage.getItem(AUDIO_PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredAudioPrefs>;
        return {
          musicVolume: clamp01(parsed.musicVolume ?? DEFAULT_AUDIO_PREFS.musicVolume),
          sfxVolume: clamp01(parsed.sfxVolume ?? DEFAULT_AUDIO_PREFS.sfxVolume),
          engineVolume: clamp01(parsed.engineVolume ?? DEFAULT_AUDIO_PREFS.engineVolume),
          musicMuted: Boolean(parsed.musicMuted),
        };
      }
    } catch {
      // Ignore storage access errors
    }
    return { ...DEFAULT_AUDIO_PREFS };
  }

  private savePrefs(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(AUDIO_PREFS_KEY, JSON.stringify(this.prefs));
      }
    } catch {
      // Ignore storage access errors
    }
  }

  public async unlock(): Promise<void> {
    if (!this.initialized) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.18;

      this.masterGain = ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;

      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = this.prefs.musicMuted ? 0 : this.prefs.musicVolume;

      this.engineBus = ctx.createGain();
      this.engineBus.gain.value = this.prefs.engineVolume;

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.prefs.sfxVolume;

      this.musicBus.connect(compressor);
      this.engineBus.connect(compressor);
      this.sfxBus.connect(compressor);
      compressor.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);

      this.initialized = true;
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  public isReady(): boolean {
    return this.initialized && this.ctx !== null && this.ctx.state === 'running';
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isMusicMuted(): boolean {
    return this.prefs.musicMuted;
  }

  public getMusicVolume(): number {
    return this.prefs.musicVolume;
  }

  public getSfxVolume(): number {
    return this.prefs.sfxVolume;
  }

  public getEngineVolume(): number {
    return this.prefs.engineVolume;
  }

  public setMusicVolume(volume: number): void {
    this.prefs.musicVolume = clamp01(volume);
    if (this.prefs.musicVolume > 0 && this.prefs.musicMuted) {
      this.prefs.musicMuted = false;
    }
    this.savePrefs();
    if (this.musicBus && this.ctx) {
      const target = this.prefs.musicMuted ? 0 : this.prefs.musicVolume;
      this.musicBus.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  public setSfxVolume(volume: number): void {
    this.prefs.sfxVolume = clamp01(volume);
    this.savePrefs();
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.prefs.sfxVolume, this.ctx.currentTime, 0.04);
    }
  }

  public setEngineVolume(volume: number): void {
    this.prefs.engineVolume = clamp01(volume);
    this.savePrefs();
    if (this.engineBus && this.ctx) {
      this.engineBus.gain.setTargetAtTime(this.prefs.engineVolume, this.ctx.currentTime, 0.04);
    }
  }

  public setMusicMuted(mute: boolean): void {
    this.prefs.musicMuted = mute;
    this.savePrefs();
    if (this.musicBus && this.ctx) {
      const target = mute ? 0 : this.prefs.musicVolume;
      this.musicBus.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
    }
  }

  public toggleMusicMute(): boolean {
    this.setMusicMuted(!this.prefs.musicMuted);
    return this.prefs.musicMuted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.85, this.ctx.currentTime, 0.04);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Registers an external audio stem (e.g. an original licensed music layer)
   * into the music bus for seamless future expansion.
   */
  public async registerExternalMusicStem(id: string, url: string): Promise<ExternalStemEntry | null> {
    if (!this.ctx || !this.musicBus) return null;
    const response = await fetch(url);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
    const gainNode = this.ctx.createGain();
    gainNode.gain.value = 0;
    gainNode.connect(this.musicBus);
    const entry = { id, buffer: audioBuffer, gainNode };
    this.externalStems.set(id, entry);
    return entry;
  }

  public getExternalStem(id: string): ExternalStemEntry | undefined {
    return this.externalStems.get(id);
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
    this.externalStems.clear();
  }
}
