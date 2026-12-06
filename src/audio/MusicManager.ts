import type { AudioSettings, EpochId } from '../types';

const BGM_MAX_VOLUME = 0.35;
const BGM_CROSSFADE_MS = 1500;
const BGM_DUCK_MS = 600;
const BGM_RESUME_AFTER_POSTCARD_MS = 1200;
const BGM_SOFT_FADE_MS = 450;

const POSTCARD_MAX_VOLUME = 0.50;
const POSTCARD_FADE_IN_MS = 1000;
const POSTCARD_FADE_OUT_MS = 800;
const POSTCARD_INTERRUPT_MS = 350;

export class MusicManager {
  private bgmTracks = new Map<EpochId, HTMLAudioElement>();
  private bgmRafs = new Map<EpochId, number>();

  private postcardTracks = new Map<EpochId, HTMLAudioElement>();
  private postcardRafs = new Map<EpochId, number>();

  private currentBgmEpoch: EpochId | null = null;
  private activePostcardEpoch: EpochId | null = null;

  private unlocked = false;
  private muted = false;
  private adPaused = false;
  private bgmMuted = false;
  private bgmVolumePercent = 8;
  private epochMuted = false;
  private epochVolumePercent = 60;

  private boundVisibilityHandler: () => void;
  private boundBlurHandler: () => void;
  private boundFocusHandler: () => void;
  private boundUnlockHandler: () => void;

  constructor(initialEpoch: EpochId = 1) {
    this.currentBgmEpoch = initialEpoch;

    this.boundVisibilityHandler = () => {
      if (document.hidden) {
        this.pauseAllOnInactive();
      } else {
        this.resumeOnActive();
      }
    };
    this.boundBlurHandler = () => this.pauseAllOnInactive();
    this.boundFocusHandler = () => this.resumeOnActive();
    this.boundUnlockHandler = () => this.handleFirstGesture();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.boundVisibilityHandler);
      window.addEventListener('blur', this.boundBlurHandler);
      window.addEventListener('focus', this.boundFocusHandler);
      window.addEventListener('pointerdown', this.boundUnlockHandler, { passive: true });
      window.addEventListener('keydown', this.boundUnlockHandler, { passive: true });
    }
  }

  private getTargetBgmVolume(): number {
    return (Math.max(0, Math.min(100, this.bgmVolumePercent)) / 100) * BGM_MAX_VOLUME;
  }

  private getTargetPostcardVolume(): number {
    return (Math.max(0, Math.min(100, this.epochVolumePercent)) / 100) * POSTCARD_MAX_VOLUME;
  }

  private isBgmSilenced(): boolean {
    return this.muted || this.adPaused || this.bgmMuted || this.bgmVolumePercent <= 0;
  }

  private isPostcardSilenced(): boolean {
    return this.muted || this.adPaused || this.epochMuted || this.epochVolumePercent <= 0;
  }

  public pauseForAd(): void {
    this.adPaused = true;
    this.pauseAllOnInactive();
  }

  public resumeAfterAd(): void {
    this.adPaused = false;
    this.resumeOnActive();
  }

  private handleFirstGesture(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.boundUnlockHandler);
      window.removeEventListener('keydown', this.boundUnlockHandler);
    }
    if (
      this.currentBgmEpoch !== null &&
      this.activePostcardEpoch === null &&
      !this.isBgmSilenced() &&
      !document.hidden
    ) {
      this.resumeBgm(this.currentBgmEpoch, BGM_CROSSFADE_MS);
    }
  }

  private pauseAllOnInactive(): void {
    if (this.activePostcardEpoch !== null) {
      const ep = this.activePostcardEpoch;
      this.activePostcardEpoch = null;
      this.stopPostcardTrack(ep, POSTCARD_INTERRUPT_MS);
    }
    if (this.currentBgmEpoch !== null) {
      this.pauseBgm(this.currentBgmEpoch, BGM_SOFT_FADE_MS);
    }
  }

  private resumeOnActive(): void {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (
      this.unlocked &&
      this.activePostcardEpoch === null &&
      !this.isBgmSilenced() &&
      this.currentBgmEpoch !== null
    ) {
      this.resumeBgm(this.currentBgmEpoch, BGM_SOFT_FADE_MS);
    }
  }

  private getOrCreateTrack(
    map: Map<EpochId, HTMLAudioElement>,
    epoch: EpochId,
    url: string
  ): HTMLAudioElement {
    let audio = map.get(epoch);
    if (audio) return audio;

    audio = new Audio(url);
    audio.preload = 'none';
    audio.loop = true;
    audio.volume = 0;
    audio.addEventListener('error', () => {
      // Silently ignore missing files or network/decoding errors
    });

    map.set(epoch, audio);
    return audio;
  }

  private cancelFade(rafs: Map<EpochId, number>, epoch: EpochId): void {
    const raf = rafs.get(epoch);
    if (raf !== undefined) {
      cancelAnimationFrame(raf);
      rafs.delete(epoch);
    }
  }

  private fadeTrack(
    map: Map<EpochId, HTMLAudioElement>,
    rafs: Map<EpochId, number>,
    epoch: EpochId,
    targetVol: number,
    durationMs: number,
    onDone?: () => void
  ): void {
    const audio = map.get(epoch);
    if (!audio) {
      onDone?.();
      return;
    }

    this.cancelFade(rafs, epoch);

    const startVol = audio.volume;
    const clampedTarget = Math.max(0, Math.min(1, targetVol));
    if (durationMs <= 0 || Math.abs(startVol - clampedTarget) < 0.002) {
      audio.volume = clampedTarget;
      onDone?.();
      return;
    }

    const startTime = performance.now();
    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = t * t * (3 - 2 * t);
      audio.volume = Math.max(0, Math.min(1, startVol + (clampedTarget - startVol) * eased));

      if (t < 1) {
        rafs.set(epoch, requestAnimationFrame(step));
      } else {
        rafs.delete(epoch);
        onDone?.();
      }
    };

    rafs.set(epoch, requestAnimationFrame(step));
  }

  private pauseBgm(epoch: EpochId, durationMs: number): void {
    const audio = this.bgmTracks.get(epoch);
    if (!audio) return;

    this.fadeTrack(this.bgmTracks, this.bgmRafs, epoch, 0, durationMs, () => {
      try {
        audio.pause();
      } catch {
        // Ignore pause errors
      }
    });
  }

  private resumeBgm(epoch: EpochId, durationMs: number): void {
    if (
      !this.unlocked ||
      this.isBgmSilenced() ||
      this.activePostcardEpoch !== null ||
      (typeof document !== 'undefined' && document.hidden)
    ) {
      return;
    }

    const audio = this.getOrCreateTrack(this.bgmTracks, epoch, `./audio/bgm/bgm-${epoch}.mp3`);
    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Silently ignore autoplay or network errors
        });
      }
    } catch {
      return;
    }

    this.fadeTrack(this.bgmTracks, this.bgmRafs, epoch, this.getTargetBgmVolume(), durationMs);
  }

  public switchBgmEpoch(epoch: EpochId): void {
    const prev = this.currentBgmEpoch;
    if (prev === epoch) {
      const existing = this.bgmTracks.get(epoch);
      if (
        this.unlocked &&
        this.activePostcardEpoch === null &&
        !this.isBgmSilenced() &&
        (typeof document === 'undefined' || !document.hidden) &&
        (!existing || existing.paused)
      ) {
        this.resumeBgm(epoch, BGM_CROSSFADE_MS);
      }
      return;
    }

    for (const otherEpoch of Array.from(this.bgmTracks.keys())) {
      if (otherEpoch !== prev && otherEpoch !== epoch) {
        this.cancelFade(this.bgmRafs, otherEpoch);
        const other = this.bgmTracks.get(otherEpoch);
        if (other && !other.paused) {
          other.volume = 0;
          try {
            other.pause();
          } catch {
            // Ignore
          }
        }
      }
    }

    if (prev !== null) {
      this.pauseBgm(prev, BGM_CROSSFADE_MS);
    }

    this.currentBgmEpoch = epoch;
    if (
      this.unlocked &&
      this.activePostcardEpoch === null &&
      !this.isBgmSilenced() &&
      (typeof document === 'undefined' || !document.hidden)
    ) {
      this.resumeBgm(epoch, BGM_CROSSFADE_MS);
    }
  }

  private stopPostcardTrack(epoch: EpochId, durationMs: number): void {
    const audio = this.postcardTracks.get(epoch);
    if (!audio) return;

    this.fadeTrack(this.postcardTracks, this.postcardRafs, epoch, 0, durationMs, () => {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Ignore pause/seek errors
      }
    });
  }

  public playPostcard(epoch: EpochId): void {
    if (this.activePostcardEpoch !== null && this.activePostcardEpoch !== epoch) {
      this.stopPostcardTrack(this.activePostcardEpoch, POSTCARD_INTERRUPT_MS);
    }

    this.activePostcardEpoch = epoch;

    if (this.currentBgmEpoch !== null) {
      this.pauseBgm(this.currentBgmEpoch, BGM_DUCK_MS);
    }

    if (this.isPostcardSilenced() || (typeof document !== 'undefined' && document.hidden)) {
      return;
    }

    const audio = this.getOrCreateTrack(this.postcardTracks, epoch, `./audio/epoch-${epoch}.mp3`);
    this.cancelFade(this.postcardRafs, epoch);
    try {
      audio.currentTime = 0;
    } catch {
      // Ignore if metadata not yet loaded
    }
    audio.volume = 0;

    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Silently ignore autoplay or network errors
        });
      }
    } catch {
      return;
    }

    this.fadeTrack(
      this.postcardTracks,
      this.postcardRafs,
      epoch,
      this.getTargetPostcardVolume(),
      POSTCARD_FADE_IN_MS
    );
  }

  public stopPostcard(): void {
    if (this.activePostcardEpoch !== null) {
      const epoch = this.activePostcardEpoch;
      this.activePostcardEpoch = null;
      this.stopPostcardTrack(epoch, POSTCARD_FADE_OUT_MS);
    }

    if (
      this.unlocked &&
      !this.isBgmSilenced() &&
      this.currentBgmEpoch !== null &&
      (typeof document === 'undefined' || !document.hidden)
    ) {
      this.resumeBgm(this.currentBgmEpoch, BGM_RESUME_AFTER_POSTCARD_MS);
    }
  }

  public applySettings(settings: AudioSettings): void {
    const wasBgmSilenced = this.isBgmSilenced();
    const wasPostcardSilenced = this.isPostcardSilenced();

    this.muted = settings.muted;
    this.bgmMuted = settings.bgm.muted;
    this.bgmVolumePercent = settings.bgm.volume;
    this.epochMuted = settings.epochMusic.muted;
    this.epochVolumePercent = settings.epochMusic.volume;

    const nowBgmSilenced = this.isBgmSilenced();
    const nowPostcardSilenced = this.isPostcardSilenced();

    // Update BGM state / live volume
    if (this.currentBgmEpoch !== null) {
      if (!wasBgmSilenced && nowBgmSilenced) {
        this.pauseBgm(this.currentBgmEpoch, BGM_SOFT_FADE_MS);
      } else if (
        wasBgmSilenced &&
        !nowBgmSilenced &&
        this.unlocked &&
        this.activePostcardEpoch === null &&
        (typeof document === 'undefined' || !document.hidden)
      ) {
        this.resumeBgm(this.currentBgmEpoch, BGM_SOFT_FADE_MS);
      } else if (!nowBgmSilenced && this.activePostcardEpoch === null) {
        const activeBgm = this.bgmTracks.get(this.currentBgmEpoch);
        if (activeBgm && !activeBgm.paused) {
          this.cancelFade(this.bgmRafs, this.currentBgmEpoch);
          activeBgm.volume = this.getTargetBgmVolume();
        }
      }
    }

    // Update Postcard state / live volume
    if (this.activePostcardEpoch !== null) {
      if (!wasPostcardSilenced && nowPostcardSilenced) {
        this.stopPostcardTrack(this.activePostcardEpoch, POSTCARD_INTERRUPT_MS);
      } else if (!nowPostcardSilenced) {
        const activeCard = this.postcardTracks.get(this.activePostcardEpoch);
        if (activeCard && !activeCard.paused) {
          this.cancelFade(this.postcardRafs, this.activePostcardEpoch);
          activeCard.volume = this.getTargetPostcardVolume();
        }
      }
    }
  }
}
