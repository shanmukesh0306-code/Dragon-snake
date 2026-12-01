import { describe, expect, it, vi } from 'vitest';
import { SoundEngine, type AudioContextLike } from '../src/audio.ts';

function createMockAudioContext() {
  const oscillatorsCreated: Array<{
    type: string;
    startFreqs: number[];
    started: boolean;
    stopped: boolean;
  }> = [];

  const ctx: AudioContextLike = {
    currentTime: 10,
    state: 'running',
    destination: {},
    createOscillator: () => {
      const record = {
        type: 'sine',
        startFreqs: [] as number[],
        started: false,
        stopped: false,
      };
      oscillatorsCreated.push(record);
      return {
        get type() {
          return record.type as OscillatorType;
        },
        set type(val: OscillatorType) {
          record.type = val;
        },
        frequency: {
          setValueAtTime: (val: number) => {
            record.startFreqs.push(val);
          },
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: () => {
          record.started = true;
        },
        stop: () => {
          record.stopped = true;
        },
      };
    },
    createGain: () => ({
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    }),
  };

  return { ctx, oscillatorsCreated };
}

describe('4.3 SoundEngine Web Audio synthesizer', () => {
  it('respects mute state without initializing AudioContext while muted', () => {
    const factory = vi.fn(() => createMockAudioContext().ctx);
    const engine = new SoundEngine({ muted: true, createContext: factory });

    expect(engine.isMuted()).toBe(true);
    engine.playEat(3);
    engine.playSkillUp();
    expect(factory).not.toHaveBeenCalled();

    engine.setMuted(false);
    expect(engine.isMuted()).toBe(false);
    engine.playEat(3);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('scales eat pitch by Dragon Ball star level and schedules multi-note cues', () => {
    const { ctx, oscillatorsCreated } = createMockAudioContext();
    const engine = new SoundEngine({ createContext: () => ctx });

    engine.playEat(1);
    engine.playEat(7);
    expect(oscillatorsCreated).toHaveLength(2);
    expect(oscillatorsCreated[1].startFreqs[0]).toBeGreaterThan(
      oscillatorsCreated[0].startFreqs[0],
    );
    expect(oscillatorsCreated[0].started).toBe(true);
    expect(oscillatorsCreated[0].stopped).toBe(true);

    const beforeCount = oscillatorsCreated.length;
    engine.handleEvents([
      { type: 'skill_up', slotIndex: 0, position: { x: 2, y: 2 }, newLevel: 2 },
      { type: 'egg_laid', slotIndex: 0, position: { x: 3, y: 3 }, parentGeneration: 1 },
      { type: 'hatched', slotIndex: 0, position: { x: 3, y: 3 }, generation: 2 },
      { type: 'shield_break', slotIndex: 0, position: { x: 1, y: 1 }, remainingCharges: 0 },
      {
        type: 'snake_eliminated',
        slotIndex: 1,
        label: 'P2',
        position: { x: 4, y: 4 },
        droppedFoodCount: 3,
      },
      { type: 'game_over', score: 100, winnerSlot: 0 },
    ]);
    expect(oscillatorsCreated.length).toBeGreaterThan(beforeCount + 9);
  });
});
