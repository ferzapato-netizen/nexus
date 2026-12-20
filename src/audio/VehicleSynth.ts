import { VehicleAudioConfig } from '../types/game';
import { AudioEngine } from './AudioEngine';

/**
 * Procedural vehicle & gameplay SFX synthesizer:
 * - Multi-oscillator turbine/combustion engine tracking RPM & throttle
 * - Clean silent/mute support for menu, pause, and results screens
 * - Countdown tones, GO chord, overtake chimes, UI interaction clicks, and Victory/Defeat stingers
 */
export class VehicleSynth {
  private audio: AudioEngine;
  private config: VehicleAudioConfig;
  private started = false;

  private oscMain: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private oscHarmonic: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private driftFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;

  constructor(audio: AudioEngine, config: VehicleAudioConfig) {
    this.audio = audio;
    this.config = config;
  }

  public setConfig(config: VehicleAudioConfig): void {
    this.config = config;
  }

  public start(): void {
    if (this.started || !this.audio.ctx || !this.audio.engineBus || !this.audio.sfxBus) return;
    const ctx = this.audio.ctx;

    this.oscMain = ctx.createOscillator();
    this.oscMain.type = 'sawtooth';
    this.oscMain.frequency.value = this.config.baseFrequency;

    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'triangle';
    this.oscSub.frequency.value = this.config.baseFrequency * 0.5;

    this.oscHarmonic = ctx.createOscillator();
    this.oscHarmonic.type = 'sine';
    this.oscHarmonic.frequency.value = this.config.baseFrequency * this.config.harmonicRatio;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.65;

    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.28;

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 280;
    this.engineFilter.Q.value = 2.8;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.oscMain.connect(this.engineFilter);
    this.oscSub.connect(subGain);
    subGain.connect(this.engineFilter);
    this.oscHarmonic.connect(harmGain);
    harmGain.connect(this.engineFilter);

    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.audio.engineBus);

    this.oscMain.start();
    this.oscSub.start();
    this.oscHarmonic.start();

    const bufferSize = ctx.sampleRate * 1.5;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;

    this.driftFilter = ctx.createBiquadFilter();
    this.driftFilter.type = 'bandpass';
    this.driftFilter.frequency.value = 1350;
    this.driftFilter.Q.value = 3.2;

    this.driftGain = ctx.createGain();
    this.driftGain.gain.value = 0;

    noiseSrc.connect(this.driftFilter);
    this.driftFilter.connect(this.driftGain);
    this.driftGain.connect(this.audio.sfxBus);
    noiseSrc.start();

    this.started = true;
  }

  public update(
    rpmNormalized: number,
    speedNormalized: number,
    throttle: number,
    driftIntensity: number,
    engineActive: boolean,
    idleHum = false
  ): void {
    if (!this.started) {
      if (this.audio.isReady()) this.start();
      else return;
    }
    if (
      !this.audio.ctx ||
      !this.oscMain ||
      !this.oscSub ||
      !this.oscHarmonic ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.driftGain ||
      !this.driftFilter
    ) {
      return;
    }

    const now = this.audio.ctx.currentTime;
    const base = this.config.baseFrequency;
    const targetFreq = base + rpmNormalized * base * 2.75 + speedNormalized * 24;

    this.oscMain.frequency.setTargetAtTime(targetFreq, now, 0.04);
    this.oscSub.frequency.setTargetAtTime(targetFreq * 0.5, now, 0.04);
    this.oscHarmonic.frequency.setTargetAtTime(
      targetFreq * (1.98 + speedNormalized * 0.6),
      now,
      0.04
    );

    const filterCutoff = 220 + rpmNormalized * this.config.filterMaxHz + throttle * 550;
    this.engineFilter.frequency.setTargetAtTime(filterCutoff, now, 0.05);

    const targetEngineGain = engineActive
      ? 0.16 + throttle * 0.14 + speedNormalized * 0.1
      : idleHum
        ? 0.075
        : 0.0;
    this.engineGain.gain.setTargetAtTime(targetEngineGain, now, 0.05);

    const targetDriftGain = engineActive ? driftIntensity * 0.24 : 0;
    this.driftGain.gain.setTargetAtTime(targetDriftGain, now, 0.05);
    this.driftFilter.frequency.setTargetAtTime(1100 + speedNormalized * 900, now, 0.05);
  }

  public playWallImpact(intensity: number): void {
    if (!this.audio.isReady() || !this.audio.ctx || !this.audio.sfxBus) return;
    const ctx = this.audio.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140 + intensity * 80, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(gain);
    gain.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playCheckpointChime(isLapComplete: boolean): void {
    if (!this.audio.isReady() || !this.audio.ctx || !this.audio.sfxBus) return;
    const ctx = this.audio.ctx;
    const now = ctx.currentTime;

    const freqs = isLapComplete ? [587.33, 880, 1174.66] : [523.25, 783.99];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.055);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now + idx * 0.055);
      g.gain.linearRampToValueAtTime(0.14, now + idx * 0.055 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.26);

      osc.connect(g);
      g.connect(this.audio.sfxBus!);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.28);
    });
  }

  public playRealityShift(toCorrupt: boolean): void {
    if (!this.audio.isReady() || !this.audio.ctx || !this.audio.sfxBus) return;
    const ctx = this.audio.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(toCorrupt ? 420 : 95, now);
    osc.frequency.exponentialRampToValueAtTime(toCorrupt ? 68 : 540, now + 0.36);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 6;
    filter.frequency.setValueAtTime(toCorrupt ? 1800 : 320, now);
    filter.frequency.exponentialRampToValueAtTime(toCorrupt ? 220 : 2200, now + 0.36);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playCountdownBeep(step: 3 | 2 | 1 | 0): void {
    if (!this.audio.isReady() || !this.audio.ctx || !this.audio.sfxBus) return;
    const ctx = this.audio.ctx;
    const now = ctx.currentTime;

    const isGo = step === 0;
    const freqs = isGo ? [587.33, 880, 1174.66] : [440];
    freqs.forEach((freq) => {
      const osc = ctx.createOscillator();
      osc.type = isGo ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(isGo ? 0.14 : 0.2, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.48 : 0.22));

      osc.connect(gain);
      gain.connect(this.audio.sfxBus!);
      osc.start(now);
      osc.stop(now + (isGo ? 0.5 : 0.24));
    });
  }

  public playOvertakeChime(gainedRank: boolean): void {
    if (!this.audio.isReady() || !this.audio.ctx || !this.audio.sfxBus) return;
    const ctx = this.audio.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(gainedRank ? 660 : 380, now);
    osc.frequency.exponentialRampToValueAtTime(gainedRank ? 990 : 280, now + 0.16);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(g);
    g.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playRaceFinishStinger(victory: boolean): void {
    if (!this.audio.isReady() || !this.audio.ctx || !this.audio.sfxBus) return;
    const ctx = this.audio.ctx;
    const now = ctx.currentTime;
    const notes = victory ? [587.33, 739.99, 880, 1174.66] : [392.0, 349.23, 293.66, 220.0];

    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = victory ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(f, now + idx * 0.11);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now + idx * 0.11);
      g.gain.linearRampToValueAtTime(0.16, now + idx * 0.11 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.45);

      osc.connect(g);
      g.connect(this.audio.sfxBus!);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.48);
    });
  }

  public playUiSfx(kind: 'click' | 'confirm' | 'back'): void {
    if (!this.audio.isReady() || !this.audio.ctx || !this.audio.sfxBus) return;
    const ctx = this.audio.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const startFreq = kind === 'confirm' ? 620 : kind === 'back' ? 360 : 520;
    const endFreq = kind === 'confirm' ? 940 : kind === 'back' ? 240 : 660;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.075);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);

    osc.connect(g);
    g.connect(this.audio.sfxBus);
    osc.start(now);
    osc.stop(now + 0.09);
  }
}
