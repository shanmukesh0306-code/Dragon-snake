import { describe, expect, it } from 'vitest';
import {
  createInitialSkills,
  directionDelta,
  isOppositeDirection,
  isWithinBounds,
  pointsEqual,
  wrapPoint,
} from '../src/helpers.ts';
import { computeTickMs, rollDragonBallStar, SnakeGame } from '../src/game.ts';
import type { Direction8, GameEvent, Point } from '../src/types.ts';

const ALL_DIRS: readonly Direction8[] = [
  'UP',
  'DOWN',
  'LEFT',
  'RIGHT',
  'UP_LEFT',
  'UP_RIGHT',
  'DOWN_LEFT',
  'DOWN_RIGHT',
];

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

function steerAndStepToward(game: SnakeGame, target: Point): GameEvent[] {
  const state = game.getState();
  if (state.status !== 'RUNNING') {
    return [];
  }
  const head = state.snake.segments[0];
  const body = state.snake.segments;
  const cols = game.config.cols;
  const rows = game.config.rows;

  let bestDir: Direction8 | null = null;
  let bestDist = Infinity;

  for (const dir of ALL_DIRS) {
    if (isOppositeDirection(state.snake.direction, dir)) {
      continue;
    }
    const delta = directionDelta(dir);
    let next: Point = { x: head.x + delta.x, y: head.y + delta.y };
    if (state.wrapWalls) {
      next = wrapPoint(next, cols, rows);
    } else if (!isWithinBounds(next, cols, rows)) {
      continue;
    }

    const hitsBody = body.slice(0, -1).some((seg) => pointsEqual(seg, next));
    if (hitsBody) {
      continue;
    }

    const dist = Math.abs(target.x - next.x) + Math.abs(target.y - next.y);
    if (dist < bestDist) {
      bestDist = dist;
      bestDir = dir;
    }
  }

  if (bestDir && bestDir !== state.snake.direction) {
    game.queueDirection(bestDir);
  }
  return game.step();
}

describe('3.1 queueDirection turn buffering', () => {
  it('auto-starts from READY, accepts valid 8-way turns, and rejects 180-degree reversals', () => {
    const game = new SnakeGame({ storage: createMemoryStorage() });
    expect(game.getState().status).toBe('READY');

    // Initial heading is RIGHT; LEFT is 180-degree opposite.
    expect(game.queueDirection('LEFT')).toBe(false);
    expect(game.getState().status).toBe('RUNNING');

    // Accepts diagonal turn UP_RIGHT, then buffers second turn UP_LEFT.
    expect(game.queueDirection('UP_RIGHT')).toBe(true);
    expect(game.queueDirection('UP_LEFT')).toBe(true);
    // Queue cap is 2.
    expect(game.queueDirection('LEFT')).toBe(false);

    expect(game.getState().snake.turnQueue).toEqual(['UP_RIGHT', 'UP_LEFT']);
  });

  it('rejects a second queued turn that reverses the first queued turn', () => {
    const game = new SnakeGame({ storage: createMemoryStorage() });
    expect(game.queueDirection('UP_RIGHT')).toBe(true);
    expect(game.queueDirection('DOWN_LEFT')).toBe(false);
  });
});

describe('3.2 Dragon Ball spawning & computeTickMs', () => {
  it('rolls weighted star tiers from 1-star to 7-star', () => {
    expect(rollDragonBallStar(() => 0.05)).toBe(1);
    expect(rollDragonBallStar(() => 0.35)).toBe(2);
    expect(rollDragonBallStar(() => 0.60)).toBe(3);
    expect(rollDragonBallStar(() => 0.75)).toBe(4);
    expect(rollDragonBallStar(() => 0.85)).toBe(5);
    expect(rollDragonBallStar(() => 0.93)).toBe(6);
    expect(rollDragonBallStar(() => 0.99)).toBe(7);
  });

  it('never spawns Dragon Balls on snake segments or existing Dragon Balls', () => {
    const game = new SnakeGame({
      config: { cols: 6, rows: 6 },
      rng: () => 0,
      storage: createMemoryStorage(),
    });
    const bonus = game.spawnBonusDragonBall();
    expect(bonus).not.toBeNull();
    expect(bonus?.starLevel).toBe(7);
    expect(bonus?.isBonus).toBe(true);

    const state = game.getState();
    const occupied = new Set(state.snake.segments.map((p) => `${p.x},${p.y}`));
    for (const ball of state.dragonBalls) {
      expect(occupied.has(`${ball.position.x},${ball.position.y}`)).toBe(false);
    }
    expect(
      `${state.dragonBalls[0].position.x},${state.dragonBalls[0].position.y}`,
    ).not.toBe(`${state.dragonBalls[1].position.x},${state.dragonBalls[1].position.y}`);
  });

  it('ramps speed with score/skill level and applies Ki Dash multiplier when unlocked', () => {
    const lv1 = createInitialSkills(0);
    const lv4 = createInitialSkills(35);
    expect(computeTickMs(0, lv1, false)).toBe(130);
    expect(computeTickMs(140, lv1, false)).toBeLessThan(130);
    expect(computeTickMs(0, lv1, true)).toBe(130);
    expect(computeTickMs(0, lv4, true)).toBeLessThan(computeTickMs(0, lv4, false));
  });
});

describe('3.3 step lifecycle, Dragon Ball skills, 10-eat egg laying & parent-dies hatch', () => {
  it('moves diagonally, wraps walls when enabled, and dies on solid wall collision', () => {
    const solidGame = new SnakeGame({
      config: { cols: 8, rows: 8, wrapWalls: false },
      storage: createMemoryStorage(),
    });
    solidGame.queueDirection('UP_RIGHT');
    solidGame.step();
    const afterDiag = solidGame.getState().snake.segments[0];
    expect(afterDiag).toEqual({ x: 4, y: 3 });

    // Walk into top wall.
    for (let i = 0; i < 6; i += 1) {
      solidGame.step();
      if (solidGame.getState().status === 'GAME_OVER') {
        break;
      }
    }
    expect(solidGame.getState().status).toBe('GAME_OVER');

    // Wrap-around mode wraps cleanly across boundaries.
    const wrapGame = new SnakeGame({
      config: { cols: 8, rows: 8, wrapWalls: true },
      storage: createMemoryStorage(),
    });
    wrapGame.queueDirection('UP');
    for (let i = 0; i < 6; i += 1) {
      wrapGame.step();
    }
    expect(wrapGame.getState().status).toBe('RUNNING');
    expect(wrapGame.getState().snake.segments[0].y).toBeGreaterThanOrEqual(0);
    expect(wrapGame.getState().snake.segments[0].y).toBeLessThan(8);
  });

  it('allows stepping into the vacated tail cell without false self-collision', () => {
    const game = new SnakeGame({
      config: { cols: 10, rows: 10, initialLength: 4 },
      rng: () => 0.99, // spawn ball far at bottom-right away from loop
      storage: createMemoryStorage(),
    });
    // Initial length 4 heading RIGHT: segments [(4,5), (3,5), (2,5), (1,5)]
    // Perform a 2x2 clockwise loop: DOWN -> LEFT -> UP -> RIGHT so head enters vacated tail.
    game.queueDirection('DOWN');
    game.step();
    game.queueDirection('LEFT');
    game.step();
    game.queueDirection('UP');
    game.step();
    expect(game.getState().status).toBe('RUNNING');
  });

  it('grants higher score and faster skill progression for higher-star Dragon Balls', () => {
    // Low rng -> 1-star Dragon Ball at (0,0)
    const lowStarGame = new SnakeGame({
      config: { cols: 10, rows: 10, wrapWalls: true, bonusSpawnChance: 0 },
      rng: () => 0.01,
      storage: createMemoryStorage(),
    });
    lowStarGame.start();
    for (let i = 0; i < 30; i += 1) {
      const target = lowStarGame.getState().dragonBalls[0].position;
      const events = steerAndStepToward(lowStarGame, target);
      if (events.some((e) => e.type === 'eat_dragon_ball')) break;
    }
    const lowState = lowStarGame.getState();
    expect(lowState.score).toBe(10);
    expect(lowState.snake.skills.xp).toBe(1);
    expect(lowState.snake.skills.level).toBe(1);

    // High rng -> 7-star Dragon Ball, immediately leveling up to Lv 2 (Magnet + 1.25x)
    const highStarGame = new SnakeGame({
      config: { cols: 10, rows: 10, wrapWalls: true, bonusSpawnChance: 0 },
      rng: () => 0.99,
      storage: createMemoryStorage(),
    });
    highStarGame.start();
    for (let i = 0; i < 30; i += 1) {
      const target = highStarGame.getState().dragonBalls[0].position;
      const events = steerAndStepToward(highStarGame, target);
      if (events.some((e) => e.type === 'eat_dragon_ball')) break;
    }
    const highState = highStarGame.getState();
    expect(highState.score).toBe(70);
    expect(highState.snake.skills.xp).toBe(7);
    expect(highState.snake.skills.level).toBe(2);
    expect(highState.snake.skills.magnetRadius).toBe(1);
  });

  it('uses Spirit Shield to survive a fatal wall collision', () => {
    const game = new SnakeGame({
      config: { cols: 8, rows: 8, wrapWalls: false, bonusSpawnChance: 0 },
      rng: () => 0.99, // 7-star balls: 3 balls -> 21 XP -> Lv 3 unlocks 1 Spirit Shield
      storage: createMemoryStorage(),
    });
    game.start();
    let eaten = 0;
    for (let step = 0; step < 120 && eaten < 3; step += 1) {
      const target = game.getState().dragonBalls[0].position;
      const events = steerAndStepToward(game, target);
      if (events.some((e) => e.type === 'eat_dragon_ball')) eaten += 1;
    }
    expect(game.getState().snake.skills.shieldCharges).toBeGreaterThanOrEqual(1);

    // Deliberately steer into nearest wall and confirm shield_break saves the snake.
    const shieldsBefore = game.getState().snake.skills.shieldCharges;
    let shieldBroke = false;
    game.queueDirection('LEFT');
    for (let i = 0; i < 12; i += 1) {
      const events = game.step();
      if (events.some((e) => e.type === 'shield_break')) {
        shieldBroke = true;
        break;
      }
      game.queueDirection('LEFT');
    }
    expect(shieldBroke).toBe(true);
    expect(game.getState().status).toBe('RUNNING');
    expect(game.getState().snake.skills.shieldCharges).toBe(shieldsBefore - 1);
  });

  it('lays an egg after 10 Dragon Balls, kills old snake on hatch, leaves edible remnants in legacy_feast, and lets Gen 2 repeat', () => {
    let seed = 1;
    const deterministicRng = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const game = new SnakeGame({
      config: {
        cols: 16,
        rows: 16,
        wrapWalls: true,
        eggEatThreshold: 10,
        eggIncubationTicks: 5,
        bonusSpawnChance: 0,
        hatchMode: 'legacy_feast',
      },
      rng: deterministicRng,
      storage: createMemoryStorage(),
    });
    game.start();

    let eggLaid = false;
    let parentDied = false;
    let hatchedGen2 = false;

    for (let step = 0; step < 500 && !hatchedGen2; step += 1) {
      const state = game.getState();
      const target = state.dragonBalls[0].position;
      const events = steerAndStepToward(game, target);
      for (const ev of events) {
        if (ev.type === 'egg_laid') eggLaid = true;
        if (ev.type === 'parent_died') parentDied = true;
        if (ev.type === 'hatched' && ev.generation === 2) hatchedGen2 = true;
      }
    }

    expect(eggLaid).toBe(true);
    expect(parentDied).toBe(true);
    expect(hatchedGen2).toBe(true);

    const gen2State = game.getState();
    expect(gen2State.generation).toBe(2);
    expect(gen2State.totalHatched).toBe(1);
    expect(gen2State.snake.alive).toBe(true);
    expect(gen2State.snake.eatCount).toBe(0);
    expect(gen2State.snake.skills.xp).toBeGreaterThan(0); // inherited 50% parent XP
    expect(gen2State.remnants.length).toBeGreaterThan(0); // dead parent segments available to eat

    // Verify Gen 2 can eat a dead parent remnant segment for bonus points & growth.
    const scoreBeforeRemnant = gen2State.score;
    let ateRemnant = false;
    for (let step = 0; step < 120 && !ateRemnant; step += 1) {
      const rem = game.getState().remnants[0];
      if (!rem) break;
      const events = steerAndStepToward(game, rem.position);
      if (events.some((e) => e.type === 'eat_remnant')) {
        ateRemnant = true;
      }
    }
    expect(ateRemnant).toBe(true);
    expect(game.getState().score).toBeGreaterThan(scoreBeforeRemnant);

    // Verify Gen 2 also lays its own egg after eating 10 Dragon Balls and hatches Gen 3!
    let hatchedGen3 = false;
    for (let step = 0; step < 600 && !hatchedGen3; step += 1) {
      const target = game.getState().dragonBalls[0].position;
      const events = steerAndStepToward(game, target);
      if (events.some((e) => e.type === 'hatched' && e.generation === 3)) {
        hatchedGen3 = true;
      }
    }
    expect(hatchedGen3).toBe(true);
    expect(game.getState().generation).toBe(3);
    expect(game.getState().totalHatched).toBe(2);
  });

  it('clears dead parent segments in fresh_journey mode on hatch', () => {
    let seed = 42;
    const deterministicRng = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const game = new SnakeGame({
      config: {
        cols: 14,
        rows: 14,
        wrapWalls: true,
        eggEatThreshold: 10,
        eggIncubationTicks: 3,
        bonusSpawnChance: 0,
        hatchMode: 'fresh_journey',
      },
      rng: deterministicRng,
      storage: createMemoryStorage(),
    });
    game.start();

    let hatched = false;
    for (let step = 0; step < 500 && !hatched; step += 1) {
      const target = game.getState().dragonBalls[0].position;
      const events = steerAndStepToward(game, target);
      if (events.some((e) => e.type === 'hatched')) hatched = true;
    }

    expect(hatched).toBe(true);
    expect(game.getState().generation).toBe(2);
    expect(game.getState().remnants).toEqual([]);
  });
});

describe('3.4 lifecycle controls', () => {
  it('supports start, togglePause, setWrapWalls, setHatchMode, setDashing, and reset', () => {
    const game = new SnakeGame({ storage: createMemoryStorage() });
    expect(game.getState().status).toBe('READY');

    game.start();
    expect(game.getState().status).toBe('RUNNING');

    game.togglePause();
    expect(game.getState().status).toBe('PAUSED');
    expect(game.step()).toEqual([]); // does not advance while paused

    game.togglePause();
    expect(game.getState().status).toBe('RUNNING');

    game.setWrapWalls(true);
    game.setHatchMode('fresh_journey');
    expect(game.getState().wrapWalls).toBe(true);
    expect(game.getState().hatchMode).toBe('fresh_journey');

    // Dashing stays inactive until Lv 4 unlocks it.
    game.setDashing(true);
    expect(game.getState().dashing).toBe(false);

    game.reset();
    const resetState = game.getState();
    expect(resetState.status).toBe('READY');
    expect(resetState.score).toBe(0);
    expect(resetState.generation).toBe(1);
    expect(resetState.egg).toBeNull();
    expect(resetState.remnants).toEqual([]);
  });
});
