import { AudioSceneState } from '../types/game';
import { AudioEngine } from './AudioEngine';

/**
 * Dynamic adaptive soundtrack sequencer (134 BPM, D Harmonic Minor):
 * Supports distinct musical states: Menu, Prep, Countdown, Race (4 layers),
 * Pause (ducked atmospheric drone), Victory, and Defeat.
 */
export class DynamicMusic {
  private audio: AudioEngine;
  private readonly stepDuration = 60 / 134 / 4; // 16th note
  private nextStepTime = 0;
  private currentStep = 0;
  private running = false;

  private energy = 0.12;
  private realityBlend = 0;
  private sceneState: AudioSceneState = 'menu';
  private padChordIndex = 0;

  // D Harmonic Minor progressions
  private readonly chordRoots = [73.42, 58.27, 49.0, 55.0]; // D2, Bb1, G1, A1
  private readonly victoryRoots = [73.42, 82.41, 98.0, 110.0]; // D2, E2, G2, A2
  private readonly bassOffsets = [1, 1, 2, 1, 1.5, 1, 1.335, 1.122];
  private readonly leadScale = [293.66, 349.23, 440.0, 466.16, 554.37, 587.33];
  private readonly victoryScale = [293.66, 369.99, 440.0, 587.33, 659.25, 739.99];

  private noiseBuffer: AudioBuffer | null = null;
  private intensityLabel = 'CORO GÓTICO // MENÚ';

  constructor(audio: AudioEngine) {
    this.audio = audio;
  }

  public getIntensityLabel(): string {
    return this.intensityLabel;
  }

  public update(
    speedNormalized: number,
    realityBlend: number,
    sceneState: AudioSceneState
  ): void {
    this.realityBlend = realityBlend;
    this.sceneState = sceneState;

    let targetEnergy = 0.12;
    switch (sceneState) {
      case 'menu':
        targetEnergy = 0.12;
        this.intensityLabel = 'CATEDRAL NOCTURNA // MENÚ';
        break;
      case 'prep':
        targetEnergy = 0.22;
        this.intensityLabel = 'PREPARACIÓN DE GRID';
        break;
      case 'countdown':
        targetEnergy = 0.34;
        this.intensityLabel = 'IGNICIÓN // CUENTA REGRESIVA';
        break;
      case 'paused':
        targetEnergy = 0.06;
        this.intensityLabel = 'SIMULACIÓN EN PAUSA';
        break;
      case 'victory':
        targetEnergy = 0.56;
        this.intensityLabel = 'SEÑAL DOMINADA // VICTORIA';
        break;
      case 'defeat':
        targetEnergy = 0.10;
        this.intensityLabel = 'SEÑAL PERDIDA // DERROTA';
        break;
      case 'race':
      default:
        targetEnergy = 0.22 + speedNormalized * 0.78;
        if (realityBlend > 0.5) {
          this.intensityLabel = 'SEÑAL CORRUPTA // GLITCH';
        } else if (this.energy > 0.78) {
          this.intensityLabel = 'VELOCIDAD MÁXIMA // OVERDRIVE';
        } else if (this.energy > 0.5) {
          this.intensityLabel = 'PERSECUCIÓN INDUSTRIAL';
        } else if (this.energy > 0.28) {
          this.intensityLabel = 'PULSO DARKWAVE';
        } else {
          this.intensityLabel = 'CORO GÓTICO // INICIO';
        }
        break;
    }

    this.energy += (targetEnergy - this.energy) * 0.08;

    if (!this.audio.isReady() || !this.audio.ctx || !this.audio.musicBus) return;

    if (!this.running) {
      this.running = true;
      this.nextStepTime = this.audio.ctx.currentTime + 0.05;
      this.buildNoiseBuffer(this.audio.ctx);
    }

    while (this.nextStepTime < this.audio.ctx.currentTime + 0.1) {
      this.scheduleStep(this.currentStep, this.nextStepTime);
      this.nextStepTime += this.stepDuration;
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

  private scheduleStep(step: number, time: number): void {
    const ctx = this.audio.ctx;
    const bus = this.audio.musicBus;
    if (!ctx || !bus) return;

    const bar = Math.floor(step / 16);
    const stepInBar = step % 16;
    this.padChordIndex = bar % 4;

    const roots = this.sceneState === 'victory' ? this.victoryRoots : this.chordRoots;
    const rootFreq = roots[this.padChordIndex];

    // LAYER 1: Gothic Organ / Choir Pad (ducked gently when paused)
    if (stepInBar === 0) {
      const padVol = this.sceneState === 'paused' ? 0.035 : this.sceneState === 'defeat' ? 0.055 : 0.09;
      this.triggerGothicPad(
        ctx,
        bus,
        rootFreq * 2,
        time,
        this.stepDuration * 15.5,
        padVol,
        this.sceneState === 'victory'
      );
    }

    if (this.sceneState === 'paused' || this.sceneState === 'defeat') {
      // Minimal atmospheric tick only
      if (this.sceneState === 'defeat' && stepInBar === 0) {
        this.triggerBassNote(ctx, bus, rootFreq, time, 0.08);
      }
      return;
    }

    // Countdown rhythmic tension pulse
    if (this.sceneState === 'countdown') {
      if (stepInBar % 4 === 0) {
        this.triggerBassNote(ctx, bus, rootFreq * 1.5, time, 0.14);
      }
      return;
    }

    // Victory triumphant arpeggio
    if (this.sceneState === 'victory') {
      if (step % 2 === 0) {
        const note = this.victoryScale[(step + bar) % this.victoryScale.length];
        this.triggerLeadNote(ctx, bus, note, time, 0.085);
      }
      if (stepInBar % 4 === 0) {
        this.triggerKick(ctx, bus, time, 0.22);
      }
      return;
    }

    // Prep gentle bass pulse
    if (this.sceneState === 'prep' && stepInBar % 4 === 0) {
      this.triggerBassNote(ctx, bus, rootFreq, time, 0.1);
    }

    // LAYER 2: Driving Darkwave Bass (above 24% energy in race)
    if (this.sceneState === 'race' && this.energy > 0.24) {
      const bassLevel = Math.min(1, (this.energy - 0.24) / 0.26) * 0.21;
      const ratio = this.bassOffsets[step % this.bassOffsets.length];
      const glitchDetune = this.realityBlend > 0.3 && step % 5 === 0 ? 1.06 : 1.0;
      this.triggerBassNote(ctx, bus, rootFreq * ratio * glitchDetune, time, bassLevel);
    }

    // LAYER 3: Industrial Techno Percussion (above 45% energy in race)
    if (this.sceneState === 'race' && this.energy > 0.45) {
      const drumMix = Math.min(1, (this.energy - 0.45) / 0.3);
      if (stepInBar % 4 === 0) {
        this.triggerKick(ctx, bus, time, 0.36 * drumMix);
      }
      if (stepInBar === 4 || stepInBar === 12) {
        this.triggerIndustrialSnare(ctx, bus, time, 0.21 * drumMix);
      }
      if (stepInBar % 2 === 1) {
        this.triggerHiHat(ctx, bus, time, 0.075 * drumMix);
      }
    }

    // LAYER 4: Overdrive Lead / Corrupt Glitch Arp
    if (this.sceneState === 'race') {
      const leadActivity = Math.max(
        this.energy > 0.74 ? (this.energy - 0.74) / 0.26 : 0,
        this.realityBlend * 0.85
      );
      if (leadActivity > 0.1 && (step % 2 === 0 || this.realityBlend > 0.5)) {
        const noteIdx = (step * 3 + bar) % this.leadScale.length;
        const freq =
          this.leadScale[noteIdx] * (this.realityBlend > 0.5 && step % 7 === 0 ? 1.5 : 1);
        this.triggerLeadNote(ctx, bus, freq, time, 0.105 * leadActivity);
      }
    }
  }

  private triggerGothicPad(
    ctx: AudioContext,
    dest: AudioNode,
    baseFreq: number,
    time: number,
    dur: number,
    peakGain: number,
    majorThird = false
  ): void {
    const third = majorThird ? 1.2599 : 1.1892;
    const intervals = [1, third, 1.4983, 2];
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(
      (this.sceneState === 'paused' ? 340 : 620) + this.energy * 480 + this.realityBlend * 420,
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
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(baseFreq * mul, time);
      osc.detune.setValueAtTime((i - 1.5) * 7, time);
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + dur + 0.05);
    });
  }

  private triggerBassNote(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    time: number,
    level: number
  ): void {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(260 + this.energy * 780, time);
    filter.frequency.exponentialRampToValueAtTime(140, time + this.stepDuration * 0.9);
    filter.Q.value = 3.5;

    const env = ctx.createGain();
    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + this.stepDuration * 0.92);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + this.stepDuration);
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

  private triggerIndustrialSnare(ctx: AudioContext, dest: AudioNode, time: number, level: number): void {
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

  private triggerLeadNote(
    ctx: AudioContext,
    dest: AudioNode,
    freq: number,
    time: number,
    level: number
  ): void {
    const osc = ctx.createOscillator();
    osc.type = this.realityBlend > 0.45 ? 'square' : 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, time);
    filter.Q.value = 4.0;

    const env = ctx.createGain();
    env.gain.setValueAtTime(level, time);
    env.gain.exponentialRampToValueAtTime(0.001, time + this.stepDuration * 0.85);

    osc.connect(filter);
    filter.connect(env);
    env.connect(dest);
    osc.start(time);
    osc.stop(time + this.stepDuration * 0.9);
  }
}
