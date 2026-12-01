import type { GameMode, HatchMode } from './types.ts';

export interface StoredStats {
  highScore: number;
  gamesPlayed: number;
  highestGeneration: number;
  highestSkillLevel: number;
}

export interface StoredPreferences {
  wrapWalls: boolean;
  hatchMode: HatchMode;
  muted: boolean;
  mode: GameMode;
}

export interface ScoreRecordResult {
  highScore: number;
  isNewRecord: boolean;
  stats: StoredStats;
}

const STATS_KEY = 'glock17_dragon_snake_stats_v1';
const PREFS_KEY = 'glock17_dragon_snake_prefs_v1';

const DEFAULT_STATS: StoredStats = {
  highScore: 0,
  gamesPlayed: 0,
  highestGeneration: 1,
  highestSkillLevel: 1,
};

const DEFAULT_PREFS: StoredPreferences = {
  wrapWalls: false,
  hatchMode: 'legacy_feast',
  muted: false,
  mode: 'solo',
};

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) {
    return storage;
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function toNonNegativeInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return fallback;
}

/** Loads persisted player stats from localStorage with safe fallbacks. */
export function loadStats(storage?: Storage): StoredStats {
  const store = resolveStorage(storage);
  if (!store) {
    return { ...DEFAULT_STATS };
  }

  try {
    const raw = store.getItem(STATS_KEY);
    if (!raw) {
      return { ...DEFAULT_STATS };
    }
    const parsed = JSON.parse(raw) as Partial<StoredStats>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_STATS };
    }

    return {
      highScore: toNonNegativeInt(parsed.highScore, 0),
      gamesPlayed: toNonNegativeInt(parsed.gamesPlayed, 0),
      highestGeneration: Math.max(1, toNonNegativeInt(parsed.highestGeneration, 1)),
      highestSkillLevel: Math.max(1, toNonNegativeInt(parsed.highestSkillLevel, 1)),
    };
  } catch {
    return { ...DEFAULT_STATS };
  }
}

/** Records a completed run's score, generation, and skill level to localStorage. */
export function recordScore(
  score: number,
  generation = 1,
  skillLevel = 1,
  storage?: Storage,
): ScoreRecordResult {
  const current = loadStats(storage);
  const cleanScore = toNonNegativeInt(score, 0);
  const cleanGen = Math.max(1, toNonNegativeInt(generation, 1));
  const cleanSkill = Math.max(1, toNonNegativeInt(skillLevel, 1));

  const isNewRecord = cleanScore > current.highScore;
  const nextStats: StoredStats = {
    highScore: Math.max(current.highScore, cleanScore),
    gamesPlayed: current.gamesPlayed + 1,
    highestGeneration: Math.max(current.highestGeneration, cleanGen),
    highestSkillLevel: Math.max(current.highestSkillLevel, cleanSkill),
  };

  const store = resolveStorage(storage);
  if (store) {
    try {
      store.setItem(STATS_KEY, JSON.stringify(nextStats));
    } catch {
      // Ignore quota or restricted storage errors so gameplay never crashes.
    }
  }

  return {
    highScore: nextStats.highScore,
    isNewRecord,
    stats: nextStats,
  };
}

/** Loads saved gameplay preferences (wall mode, hatch mode, audio mute). */
export function loadPreferences(storage?: Storage): StoredPreferences {
  const store = resolveStorage(storage);
  if (!store) {
    return { ...DEFAULT_PREFS };
  }

  try {
    const raw = store.getItem(PREFS_KEY);
    if (!raw) {
      return { ...DEFAULT_PREFS };
    }
    const parsed = JSON.parse(raw) as Partial<StoredPreferences>;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_PREFS };
    }

    const hatchMode: HatchMode =
      parsed.hatchMode === 'fresh_journey' ? 'fresh_journey' : 'legacy_feast';
    const mode: GameMode =
      parsed.mode === 'local_2p' || parsed.mode === 'arena_bots' ? parsed.mode : 'solo';

    return {
      wrapWalls: typeof parsed.wrapWalls === 'boolean' ? parsed.wrapWalls : false,
      hatchMode,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
      mode,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

/** Persists gameplay preferences safely to localStorage. */
export function savePreferences(
  prefs: Partial<StoredPreferences>,
  storage?: Storage,
): StoredPreferences {
  const current = loadPreferences(storage);
  const next: StoredPreferences = {
    wrapWalls: prefs.wrapWalls ?? current.wrapWalls,
    hatchMode: prefs.hatchMode ?? current.hatchMode,
    muted: prefs.muted ?? current.muted,
    mode: prefs.mode ?? current.mode,
  };

  const store = resolveStorage(storage);
  if (store) {
    try {
      store.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota or restricted storage errors.
    }
  }

  return next;
}
