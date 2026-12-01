import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  loadPreferences,
  loadStats,
  recordScore,
  savePreferences,
} from '../src/storage.ts';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('storage persistence', () => {
  let memoryStorage: Storage;
  const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    Object.defineProperty(window, 'localStorage', {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalDescriptor) {
      Object.defineProperty(window, 'localStorage', originalDescriptor);
    }
  });

  it('returns default stats and preferences when localStorage is empty', () => {
    expect(loadStats()).toEqual({
      highScore: 0,
      gamesPlayed: 0,
      highestGeneration: 1,
      highestSkillLevel: 1,
    });

    expect(loadPreferences()).toEqual({
      wrapWalls: false,
      hatchMode: 'legacy_feast',
      muted: false,
      mode: 'solo',
    });
  });

  it('tracks monotonic high scores, generation, and skill level across games', () => {
    const first = recordScore(120, 2, 3);
    expect(first.isNewRecord).toBe(true);
    expect(first.highScore).toBe(120);
    expect(first.stats).toEqual({
      highScore: 120,
      gamesPlayed: 1,
      highestGeneration: 2,
      highestSkillLevel: 3,
    });

    const second = recordScore(80, 1, 4);
    expect(second.isNewRecord).toBe(false);
    expect(second.highScore).toBe(120);
    expect(second.stats).toEqual({
      highScore: 120,
      gamesPlayed: 2,
      highestGeneration: 2,
      highestSkillLevel: 4,
    });

    const third = recordScore(250, 3, 2);
    expect(third.isNewRecord).toBe(true);
    expect(loadStats()).toEqual({
      highScore: 250,
      gamesPlayed: 3,
      highestGeneration: 3,
      highestSkillLevel: 4,
    });
  });

  it('saves and reloads preferences cleanly', () => {
    const updated = savePreferences({
      wrapWalls: true,
      hatchMode: 'fresh_journey',
      muted: true,
      mode: 'local_2p',
    });
    expect(updated).toEqual({
      wrapWalls: true,
      hatchMode: 'fresh_journey',
      muted: true,
      mode: 'local_2p',
    });
    expect(loadPreferences()).toEqual(updated);

    const partial = savePreferences({ muted: false });
    expect(partial).toEqual({
      wrapWalls: true,
      hatchMode: 'fresh_journey',
      muted: false,
      mode: 'local_2p',
    });
  });

  it('recovers gracefully from corrupted JSON in localStorage', () => {
    memoryStorage.setItem('glock17_dragon_snake_stats_v1', '{broken-json');
    memoryStorage.setItem('glock17_dragon_snake_prefs_v1', 'not-valid-json');

    expect(loadStats()).toEqual({
      highScore: 0,
      gamesPlayed: 0,
      highestGeneration: 1,
      highestSkillLevel: 1,
    });

    expect(loadPreferences()).toEqual({
      wrapWalls: false,
      hatchMode: 'legacy_feast',
      muted: false,
      mode: 'solo',
    });
  });
});
