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
export class AudioEngine {
  public ctx: AudioContext | null = null;
  public masterGain: GainNode | null = null;
  public musicBus: GainNode | null = null;
  public engineBus: GainNode | null = null;
  public sfxBus: GainNode | null = null;

  private muted = false;
  private initialized = false;
  private externalStems = new Map<string, ExternalStemEntry>();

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
      this.musicBus.gain.value = 0.62;

      this.engineBus = ctx.createGain();
      this.engineBus.gain.value = 0.42;

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = 0.65;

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
