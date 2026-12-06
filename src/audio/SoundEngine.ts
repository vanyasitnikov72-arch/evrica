/**
 * Tactile "Inventor's Desk" Web Audio API synthesizer.
 * Uses a master DynamicsCompressorNode, lowpass warmth filter, and comfortable gain <= 0.25.
 */
import type { AudioSettings } from '../types';

export type SfxKey =
  | 'fire'
  | 'water'
  | 'earth'
  | 'metal'
  | 'nature'
  | 'tech'
  | 'cosmos'
  | 'stamp'
  | 'fail';

const SFX_KEYS: SfxKey[] = [
  'fire',
  'water',
  'earth',
  'metal',
  'nature',
  'tech',
  'cosmos',
  'stamp',
  'fail',
];

const PALETTE_TO_SFX: Record<string, SfxKey> = {
  fire: 'fire',
  energy: 'fire',
  water: 'water',
  ice: 'water',
  earth: 'earth',
  craft: 'earth',
  shadow: 'earth',
  metal: 'metal',
  gold: 'metal',
  nature: 'nature',
  life: 'nature',
  air: 'nature',
  tech: 'tech',
  cosmos: 'cosmos',
};

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private craftMaster: GainNode | null = null;
  private craftFilter: BiquadFilterNode | null = null;
  private craftSfxBus: GainNode | null = null;
  private uiMaster: GainNode | null = null;
  private uiFilter: BiquadFilterNode | null = null;
  private uiSfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private sfxLoading = new Map<SfxKey, Promise<AudioBuffer | null>>();
  private sfxPreloaded = false;
  public muted = false;
  private adPaused = false;
  private craftMuted = false;
  private craftScale = 0.6;
  private uiMuted = false;
  private uiScale = 0.6;

  constructor() {
    if (typeof window !== 'undefined') {
      const unlockAndPreload = () => {
        window.removeEventListener('pointerdown', unlockAndPreload);
        window.removeEventListener('keydown', unlockAndPreload);
        this.preloadAllSfx();
      };
      window.addEventListener('pointerdown', unlockAndPreload, { passive: true });
      window.addEventListener('keydown', unlockAndPreload, { passive: true });
      window.addEventListener('blur', () => {
        if (this.ctx && this.ctx.state === 'running') {
          void this.ctx.suspend();
        }
      });
      window.addEventListener('focus', () => {
        if (this.ctx && this.ctx.state === 'suspended' && !this.muted && !document.hidden) {
          void this.ctx.resume();
        }
      });
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden && this.ctx.state === 'running') {
          void this.ctx.suspend();
        } else if (!document.hidden && this.ctx.state === 'suspended' && !this.muted) {
          void this.ctx.resume();
        }
      });
    }
  }

  private ensureContext(): AudioContext | null {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      const ctx = new AudioCtx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-16, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.005, ctx.currentTime);
      compressor.release.setValueAtTime(0.12, ctx.currentTime);

      const craftMaster = ctx.createGain();
      craftMaster.gain.setValueAtTime(0.24 * this.craftScale, ctx.currentTime);
      const craftFilter = ctx.createBiquadFilter();
      craftFilter.type = 'lowpass';
      craftFilter.frequency.setValueAtTime(2100, ctx.currentTime);
      craftFilter.Q.setValueAtTime(0.7, ctx.currentTime);
      craftFilter.connect(craftMaster);
      craftMaster.connect(compressor);

      const craftSfxBus = ctx.createGain();
      craftSfxBus.gain.setValueAtTime(this.craftScale, ctx.currentTime);
      craftSfxBus.connect(compressor);

      const uiMaster = ctx.createGain();
      uiMaster.gain.setValueAtTime(0.24 * this.uiScale, ctx.currentTime);
      const uiFilter = ctx.createBiquadFilter();
      uiFilter.type = 'lowpass';
      uiFilter.frequency.setValueAtTime(2100, ctx.currentTime);
      uiFilter.Q.setValueAtTime(0.7, ctx.currentTime);
      uiFilter.connect(uiMaster);
      uiMaster.connect(compressor);

      const uiSfxBus = ctx.createGain();
      uiSfxBus.gain.setValueAtTime(this.uiScale, ctx.currentTime);
      uiSfxBus.connect(compressor);

      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.craftMaster = craftMaster;
      this.craftFilter = craftFilter;
      this.craftSfxBus = craftSfxBus;
      this.uiMaster = uiMaster;
      this.uiFilter = uiFilter;
      this.uiSfxBus = uiSfxBus;
      this.noiseBuffer = this.createNoiseBuffer(ctx);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    return this.ctx;
  }

  public applySettings(settings: AudioSettings): void {
    this.muted = settings.muted;
    this.craftMuted = settings.craftSfx.muted || settings.craftSfx.volume <= 0;
    this.craftScale = Math.max(0, Math.min(1, settings.craftSfx.volume / 100));
    this.uiMuted = settings.uiSfx.muted || settings.uiSfx.volume <= 0;
    this.uiScale = Math.max(0, Math.min(1, settings.uiSfx.volume / 100));

    if (this.ctx) {
      const now = this.ctx.currentTime;
      this.craftMaster?.gain.setValueAtTime(0.24 * this.craftScale, now);
      this.craftSfxBus?.gain.setValueAtTime(this.craftScale, now);
      this.uiMaster?.gain.setValueAtTime(0.24 * this.uiScale, now);
      this.uiSfxBus?.gain.setValueAtTime(this.uiScale, now);
    }
  }

  public pauseForAd(): void {
    this.adPaused = true;
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend();
    }
  }

  public resumeAfterAd(): void {
    this.adPaused = false;
    if (this.ctx && this.ctx.state === 'suspended' && !this.muted && !document.hidden) {
      void this.ctx.resume();
    }
  }

  private ensureGraph(channel: 'craft' | 'ui' = 'craft'): {
    ctx: AudioContext;
    out: AudioNode;
    rawOut: AudioNode;
    sfxBus: AudioNode;
  } | null {
    if (this.muted || this.adPaused) return null;
    if (channel === 'craft' && this.craftMuted) return null;
    if (channel === 'ui' && this.uiMuted) return null;

    const ctx = this.ensureContext();
    if (!ctx) return null;

    if (!this.sfxPreloaded) {
      this.preloadAllSfx();
    }

    if (channel === 'ui') {
      return {
        ctx,
        out: this.uiFilter!,
        rawOut: this.uiMaster!,
        sfxBus: this.uiSfxBus!,
      };
    }

    return {
      ctx,
      out: this.craftFilter!,
      rawOut: this.craftMaster!,
      sfxBus: this.craftSfxBus!,
    };
  }

  public preloadAllSfx(): void {
    if (this.sfxPreloaded) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.sfxPreloaded = true;
    for (const key of SFX_KEYS) {
      void this.loadSfxBuffer(key, ctx);
    }
  }

  private async loadSfxBuffer(key: SfxKey, ctx: AudioContext): Promise<AudioBuffer | null> {
    const cached = this.sfxBuffers.get(key);
    if (cached) return cached;

    const existingPromise = this.sfxLoading.get(key);
    if (existingPromise) return existingPromise;

    const promise = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(`./audio/sfx/${key}.mp3`);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.sfxBuffers.set(key, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.sfxLoading.delete(key);
      }
    })();

    this.sfxLoading.set(key, promise);
    return promise;
  }

  private playBufferSfx(
    key: SfxKey,
    volume: number,
    rateMin: number,
    rateSpan: number,
    channel: 'craft' | 'ui'
  ): boolean {
    const g = this.ensureGraph(channel);
    if (!g) return false;
    const { ctx, sfxBus } = g;

    const buffer = this.sfxBuffers.get(key);
    if (!buffer) {
      void this.loadSfxBuffer(key, ctx);
      return false;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rateMin + Math.random() * rateSpan;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0, Math.min(1, volume)), ctx.currentTime);

    source.connect(gain);
    gain.connect(sfxBus);
    source.start(ctx.currentTime);
    return true;
  }

  /** Play elemental SFX mapped from element palette with ±8% pitch variation */
  playElementSfx(palette?: string, volume = 0.45): boolean {
    const key: SfxKey = (palette && PALETTE_TO_SFX[palette]) || 'earth';
    return this.playBufferSfx(key, volume, 0.92, 0.16, 'craft');
  }

  /** Play wax/ink stamp thump with tight ±4% pitch variation, falling back to synth thud */
  playStamp(volume = 0.55): void {
    if (this.muted || this.uiMuted) return;
    if (this.playBufferSfx('stamp', volume, 0.96, 0.08, 'ui')) {
      return;
    }
    const g = this.ensureGraph('ui');
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(130, now);
    thud.frequency.exponentialRampToValueAtTime(45, now + 0.09);

    thudGain.gain.setValueAtTime(0.001, now);
    thudGain.gain.linearRampToValueAtTime(0.25, now + 0.006);
    thudGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.095);

    thud.connect(thudGain);
    thudGain.connect(out);
    thud.start(now);
    thud.stop(now + 0.11);
  }

  /** Soft warm chord for new element discovery (paired with elemental SFX + delayed stamp) */
  playDiscoveryChord(): void {
    const g = this.ensureGraph();
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;

    const notes = [523.25, 659.25, 783.99, 987.77];
    notes.forEach((freq, idx) => {
      const t = now + 0.035 + idx * 0.055;

      const tri = ctx.createOscillator();
      const sin = ctx.createOscillator();
      const noteGain = ctx.createGain();

      tri.type = 'triangle';
      sin.type = 'sine';
      tri.frequency.setValueAtTime(freq, t);
      sin.frequency.setValueAtTime(freq * 2, t);

      const triMix = ctx.createGain();
      const sinMix = ctx.createGain();
      triMix.gain.setValueAtTime(0.75, t);
      sinMix.gain.setValueAtTime(0.25, t);

      noteGain.gain.setValueAtTime(0.0008, t);
      noteGain.gain.linearRampToValueAtTime(0.14, t + 0.01);
      noteGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.56);

      tri.connect(triMix);
      sin.connect(sinMix);
      triMix.connect(noteGain);
      sinMix.connect(noteGain);
      noteGain.connect(out);

      tri.start(t);
      sin.start(t);
      tri.stop(t + 0.58);
      sin.stop(t + 0.58);
    });
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private playFilteredNoise(
    ctx: AudioContext,
    dest: AudioNode,
    type: BiquadFilterType,
    freq: number,
    duration: number,
    peakGain: number,
    startTime = ctx.currentTime
  ): void {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, startTime);
    filter.Q.setValueAtTime(1.2, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  /** Soft card-on-desk thud + paper micro-transient */
  playSelect(): void {
    const g = this.ensureGraph('ui');
    if (!g) return;
    const { ctx, out, rawOut } = g;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.045);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.048);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.055);

    this.playFilteredNoise(ctx, rawOut, 'bandpass', 1200, 0.02, 0.09, now);
  }

  playSlot(): void {
    this.playSelect();
  }

  /** Quiet dry mechanical click for tabs and UI switches */
  playClick(): void {
    const g = this.ensureGraph('ui');
    if (!g) return;
    const { ctx, out, rawOut } = g;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(600, now);
    osc.frequency.exponentialRampToValueAtTime(300, now + 0.02);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.024);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.03);

    this.playFilteredNoise(ctx, rawOut, 'highpass', 900, 0.015, 0.06, now);
  }

  /** 3 quick muffled clockwork ticks spaced 60ms apart */
  playCraftStart(): void {
    const g = this.ensureGraph();
    if (!g) return;
    const { ctx, out, rawOut } = g;
    const now = ctx.currentTime;

    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.06;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(480 + i * 55, t);
      osc.frequency.exponentialRampToValueAtTime(220, t + 0.022);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.026);

      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.032);

      this.playFilteredNoise(ctx, rawOut, 'bandpass', 1500, 0.014, 0.04, t);
    }
  }

  /** New element discovery: dull stamp thump + warm xylophone/brass arpeggio */
  playDiscovery(): void {
    const g = this.ensureGraph();
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;

    // 1. Dull tactile stamp thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(130, now);
    thud.frequency.exponentialRampToValueAtTime(45, now + 0.09);

    thudGain.gain.setValueAtTime(0.001, now);
    thudGain.gain.linearRampToValueAtTime(0.25, now + 0.006);
    thudGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.095);

    thud.connect(thudGain);
    thudGain.connect(out);
    thud.start(now);
    thud.stop(now + 0.11);

    // 2. Warm xylophone/brass chord arpeggio (C5, E5, G5, B5)
    const notes = [523.25, 659.25, 783.99, 987.77];
    notes.forEach((freq, idx) => {
      const t = now + 0.035 + idx * 0.055;

      const tri = ctx.createOscillator();
      const sin = ctx.createOscillator();
      const noteGain = ctx.createGain();

      tri.type = 'triangle';
      sin.type = 'sine';
      tri.frequency.setValueAtTime(freq, t);
      sin.frequency.setValueAtTime(freq * 2, t);

      const triMix = ctx.createGain();
      const sinMix = ctx.createGain();
      triMix.gain.setValueAtTime(0.75, t);
      sinMix.gain.setValueAtTime(0.25, t);

      noteGain.gain.setValueAtTime(0.0008, t);
      noteGain.gain.linearRampToValueAtTime(0.16, t + 0.01);
      noteGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.56);

      tri.connect(triMix);
      sin.connect(sinMix);
      triMix.connect(noteGain);
      sinMix.connect(noteGain);
      noteGain.connect(out);

      tri.start(t);
      sin.start(t);
      tri.stop(t + 0.58);
      sin.stop(t + 0.58);
    });
  }

  playSuccessNew(): void {
    this.playDiscovery();
  }

  /** Repeat craft: calm soft double chime (E5 -> G5) */
  playAlreadyFound(): void {
    const g = this.ensureGraph();
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;

    [659.25, 783.99].forEach((freq, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.0008, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.24);

      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  playSuccessRepeat(): void {
    this.playAlreadyFound();
  }

  /** Failed craft: fail.mp3 on craftSfx channel (0.38) with synth wooden knock fallback */
  playFail(): void {
    if (this.playBufferSfx('fail', 0.38, 0.94, 0.12, 'craft')) {
      return;
    }
    const g = this.ensureGraph('craft');
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;

    [0, 0.07].forEach((offset) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(120, t);
      osc.frequency.exponentialRampToValueAtTime(75, t + 0.06);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.22, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.065);

      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.075);
    });
  }

  /** Hint: light paper rustle + quiet warm A5 note */
  playHint(): void {
    const g = this.ensureGraph('ui');
    if (!g) return;
    const { ctx, out, rawOut } = g;
    const now = ctx.currentTime;

    this.playFilteredNoise(ctx, rawOut, 'bandpass', 1400, 0.07, 0.08, now);

    const t = now + 0.025;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t); // A5

    gain.gain.setValueAtTime(0.0008, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.22);

    osc.connect(gain);
    gain.connect(out);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  /** Warm, deep ascending chord for the Epoch Transition Postcard */
  playEpochCard(): void {
    const g = this.ensureGraph();
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;

    // Warm resonant chord: C4, G4, B4, D5, E5
    const notes = [261.63, 392.0, 493.88, 587.33, 659.25];
    notes.forEach((freq, i) => {
      const t = now + i * 0.085;
      const tri = ctx.createOscillator();
      const sin = ctx.createOscillator();
      const gain = ctx.createGain();

      tri.type = 'triangle';
      sin.type = 'sine';
      tri.frequency.setValueAtTime(freq, t);
      sin.frequency.setValueAtTime(freq * 0.5, t);

      gain.gain.setValueAtTime(0.0008, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.95);

      tri.connect(gain);
      sin.connect(gain);
      gain.connect(out);

      tri.start(t);
      sin.start(t);
      tri.stop(t + 1.0);
      sin.stop(t + 1.0);
    });
  }

  /** Warm epoch unlock arpeggio */
  playEpochUnlock(): void {
    const g = this.ensureGraph();
    if (!g) return;
    const { ctx, out } = g;
    const now = ctx.currentTime;

    const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
    notes.forEach((freq, i) => {
      const t = now + i * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.0008, t);
      gain.gain.linearRampToValueAtTime(0.15, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.55);

      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }
}
