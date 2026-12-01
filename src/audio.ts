import type { DragonBallStar, GameEvent } from './types.ts';

export interface OscillatorNodeLike {
  type: OscillatorType;
  frequency: {
    setValueAtTime: (value: number, startTime: number) => void;
    exponentialRampToValueAtTime: (value: number, endTime: number) => void;
  };
  connect: (dest: unknown) => void;
  start: (when?: number) => void;
  stop: (when?: number) => void;
}

export interface GainNodeLike {
  gain: {
    setValueAtTime: (value: number, startTime: number) => void;
    exponentialRampToValueAtTime: (value: number, endTime: number) => void;
  };
  connect: (dest: unknown) => void;
}

export interface AudioContextLike {
  currentTime: number;
  state?: string;
  destination: unknown;
  resume?: () => Promise<void> | void;
  createOscillator: () => OscillatorNodeLike;
  createGain: () => GainNodeLike;
}

export interface SoundEngineOptions {
  muted?: boolean;
  createContext?: () => AudioContextLike | null;
}

function defaultContextFactory(): AudioContextLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: new () => AudioContextLike;
    webkitAudioContext?: new () => AudioContextLike;
  };
  const Ctor = win.AudioContext ?? win.webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

/**
 * Zero-asset procedural Web Audio synthesizer for Dragon Ball pickups,
 * skill-ups, Spirit Shield saves, egg laying, hatching, and game-over cues.
 */
export class SoundEngine {
  private muted: boolean;
  private readonly createContext: () => AudioContextLike | null;
  private ctx: AudioContextLike | null = null;

  constructor(options: SoundEngineOptions = {}) {
    this.muted = options.muted ?? false;
    this.createContext = options.createContext ?? defaultContextFactory;
  }

  /** Enables or disables audio synthesis. */
  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  /** Returns whether audio output is currently muted. */
  isMuted(): boolean {
    return this.muted;
  }

  /** Triggers sound effects corresponding to a batch of tick events. */
  handleEvents(events: readonly GameEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'eat_dragon_ball':
          this.playEat(ev.starLevel);
          break;
        case 'eat_remnant':
          this.playRemnant();
          break;
        case 'skill_up':
          this.playSkillUp();
          break;
        case 'shield_break':
          this.playShieldBreak();
          break;
        case 'egg_laid':
          this.playLayEgg();
          break;
        case 'hatched':
          this.playHatch();
          break;
        case 'snake_eliminated':
          this.playSnakeLost();
          break;
        case 'game_over':
          this.playGameOver();
          break;
        default:
          break;
      }
    }
  }

  playEat(starLevel: DragonBallStar = 1): void {
    const baseFreq = 380 + starLevel * 55;
    this.playTone(baseFreq, baseFreq * 1.35, 0.11, 'sine', 0.12);
  }

  playRemnant(): void {
    this.playTone(520, 740, 0.12, 'triangle', 0.1);
  }

  playSkillUp(): void {
    this.playArpeggio([523.25, 659.25, 783.99, 1046.5], 0.06, 0.12, 'triangle');
  }

  playShieldBreak(): void {
    this.playTone(720, 260, 0.18, 'sawtooth', 0.11);
  }

  playLayEgg(): void {
    this.playArpeggio([440, 587.33], 0.08, 0.13, 'sine');
  }

  playHatch(): void {
    this.playArpeggio([493.88, 659.25, 880], 0.07, 0.14, 'triangle');
  }

  playSnakeLost(): void {
    this.playTone(340, 140, 0.22, 'sawtooth', 0.12);
  }

  playGameOver(): void {
    this.playArpeggio([392, 311.13, 246.94], 0.11, 0.14, 'sawtooth');
  }

  private ensureContext(): AudioContextLike | null {
    if (this.muted) {
      return null;
    }
    if (!this.ctx) {
      this.ctx = this.createContext();
    }
    if (this.ctx?.state === 'suspended' && this.ctx.resume) {
      try {
        void this.ctx.resume();
      } catch {
        // Ignore autoplay resume errors until next user gesture.
      }
    }
    return this.ctx;
  }

  private playArpeggio(
    freqs: readonly number[],
    stepSec: number,
    gainPeak: number,
    type: OscillatorType,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    freqs.forEach((freq, idx) => {
      this.scheduleNote(ctx, freq, freq * 1.04, idx * stepSec, 0.13, type, gainPeak);
    });
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    durationSec: number,
    type: OscillatorType,
    gainPeak: number,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    this.scheduleNote(ctx, startFreq, endFreq, 0, durationSec, type, gainPeak);
  }

  private scheduleNote(
    ctx: AudioContextLike,
    startFreq: number,
    endFreq: number,
    offsetSec: number,
    durationSec: number,
    type: OscillatorType,
    gainPeak: number,
  ): void {
    try {
      const startTime = ctx.currentTime + offsetSec;
      const endTime = startTime + durationSec;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(startFreq, startTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), endTime);

      gain.gain.setValueAtTime(gainPeak, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, endTime);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(startTime);
      osc.stop(endTime);
    } catch {
      // Ignore audio scheduling errors in restricted environments.
    }
  }
}
