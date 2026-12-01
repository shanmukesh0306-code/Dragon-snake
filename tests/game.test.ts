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

function steerAndStepToward(game: SnakeGame, target: Point, slotIndex = 0): GameEvent[] {
  const state = game.getState();
  if (state.status !== 'RUNNING') {
    return [];
  }
  const snake = state.snakes.find((s) => s.slotIndex === slotIndex && s.alive);
  if (!snake) {
    return [];
  }
  const head = snake.segments[0];
  const body = snake.segments;
  const cols = game.config.cols;
  const rows = game.config.rows;

  let bestDir: Direction8 | null = null;
  let bestDist = Infinity;

  for (const dir of ALL_DIRS) {
    if (isOppositeDirection(snake.direction, dir)) {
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

  if (bestDir && bestDir !== snake.direction) {
    game.queueDirection(bestDir, slotIndex);
  }
  return game.step();
}

describe('3.1 queueDirection turn buffering', () => {
  it('auto-starts from READY, accepts valid 8-way turns, and rejects 180-degree reversals', () => {
    const game = new SnakeGame({ storage: createMemoryStorage() });
    expect(game.getState().status).toBe('READY');

    expect(game.queueDirection('LEFT')).toBe(false);
    expect(game.getState().status).toBe('RUNNING');

    expect(game.queueDirection('UP_RIGHT')).toBe(true);
    expect(game.queueDirection('UP_LEFT')).toBe(true);
    expect(game.queueDirection('LEFT')).toBe(false);

    expect(game.getState().snakes[0].turnQueue).toEqual(['UP_RIGHT', 'UP_LEFT']);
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
    const occupied = new Set(state.snakes[0].segments.map((p) => `${p.x},${p.y}`));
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

describe('3.3 Solo tick lifecycle, Dragon Ball skills, 10-eat egg laying & parent-dies hatch', () => {
  it('moves diagonally, wraps walls when enabled, and dies on solid wall collision', () => {
    const solidGame = new SnakeGame({
      config: { cols: 8, rows: 8, wrapWalls: false },
      storage: createMemoryStorage(),
    });
    solidGame.queueDirection('UP_RIGHT');
    solidGame.step();
    expect(solidGame.getState().snakes[0].segments[0]).toEqual({ x: 4, y: 3 });

    for (let i = 0; i < 6; i += 1) {
      solidGame.step();
      if (solidGame.getState().status === 'GAME_OVER') break;
    }
    expect(solidGame.getState().status).toBe('GAME_OVER');

    const wrapGame = new SnakeGame({
      config: { cols: 8, rows: 8, wrapWalls: true },
      storage: createMemoryStorage(),
    });
    wrapGame.queueDirection('UP');
    for (let i = 0; i < 6; i += 1) {
      wrapGame.step();
    }
    expect(wrapGame.getState().status).toBe('RUNNING');
    expect(wrapGame.getState().snakes[0].segments[0].y).toBeGreaterThanOrEqual(0);
    expect(wrapGame.getState().snakes[0].segments[0].y).toBeLessThan(8);
  });

  it('allows stepping into the vacated tail cell without false self-collision', () => {
    const game = new SnakeGame({
      config: { cols: 10, rows: 10, initialLength: 4 },
      rng: () => 0.99,
      storage: createMemoryStorage(),
    });
    game.queueDirection('DOWN');
    game.step();
    game.queueDirection('LEFT');
    game.step();
    game.queueDirection('UP');
    game.step();
    expect(game.getState().status).toBe('RUNNING');
  });

  it('grants higher score and faster skill progression for higher-star Dragon Balls', () => {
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
    expect(lowState.snakes[0].skills.xp).toBe(1);
    expect(lowState.snakes[0].skills.level).toBe(1);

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
    expect(highState.snakes[0].skills.xp).toBe(7);
    expect(highState.snakes[0].skills.level).toBe(2);
    expect(highState.snakes[0].skills.magnetRadius).toBe(1);
  });

  it('uses Spirit Shield to survive a fatal wall collision', () => {
    const game = new SnakeGame({
      config: { cols: 8, rows: 8, wrapWalls: false, bonusSpawnChance: 0 },
      rng: () => 0.99,
      storage: createMemoryStorage(),
    });
    game.start();
    let eaten = 0;
    for (let step = 0; step < 120 && eaten < 3; step += 1) {
      const target = game.getState().dragonBalls[0].position;
      const events = steerAndStepToward(game, target);
      if (events.some((e) => e.type === 'eat_dragon_ball')) eaten += 1;
    }
    expect(game.getState().snakes[0].skills.shieldCharges).toBeGreaterThanOrEqual(1);

    const shieldsBefore = game.getState().snakes[0].skills.shieldCharges;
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
    expect(game.getState().snakes[0].skills.shieldCharges).toBe(shieldsBefore - 1);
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
      const target = game.getState().dragonBalls[0].position;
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
    expect(gen2State.snakes[0].alive).toBe(true);
    expect(gen2State.snakes[0].eatCount).toBe(0);
    expect(gen2State.snakes[0].skills.xp).toBeGreaterThan(0);
    expect(gen2State.remnants.length).toBeGreaterThan(0);

    const scoreBeforeRemnant = gen2State.score;
    let ateRemnant = false;
    for (let step = 0; step < 120 && !ateRemnant; step += 1) {
      const rem = game.getState().remnants[0];
      if (!rem) break;
      const events = steerAndStepToward(game, rem.position);
      if (events.some((e) => e.type === 'eat_remnant')) ateRemnant = true;
    }
    expect(ateRemnant).toBe(true);
    expect(game.getState().score).toBeGreaterThan(scoreBeforeRemnant);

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
    expect(game.step()).toEqual([]);

    game.togglePause();
    expect(game.getState().status).toBe('RUNNING');

    game.setWrapWalls(true);
    game.setHatchMode('fresh_journey');
    expect(game.getState().wrapWalls).toBe(true);
    expect(game.getState().hatchMode).toBe('fresh_journey');

    game.setDashing(true);
    expect(game.getState().dashing).toBe(false);

    game.reset();
    const resetState = game.getState();
    expect(resetState.status).toBe('READY');
    expect(resetState.score).toBe(0);
    expect(resetState.generation).toBe(1);
    expect(resetState.eggs).toEqual([]);
    expect(resetState.remnants).toEqual([]);
  });
});

describe('Multiplayer: distinct colors, enemy-body kills, body food drops & Spirit Shield save', () => {
  it('spawns snakes with distinct colors and independent P1/P2 controls in local_2p', () => {
    const game = new SnakeGame({
      config: { mode: 'local_2p', cols: 20, rows: 20 },
      storage: createMemoryStorage(),
    });
    const state = game.getState();
    expect(state.snakes).toHaveLength(2);
    expect(state.snakes[0].paletteIndex).toBe(0);
    expect(state.snakes[1].paletteIndex).toBe(1);
    expect(state.snakes[0].label).toBe('P1');
    expect(state.snakes[1].label).toBe('P2');

    game.queueDirection('UP_RIGHT', 0);
    game.queueDirection('DOWN_LEFT', 1);
    game.step();

    const after = game.getState();
    expect(after.snakes[0].direction).toBe('UP_RIGHT');
    expect(after.snakes[1].direction).toBe('DOWN_LEFT');
  });

  it('kills an unshielded snake hitting another snake body, drops Dragon Balls along its body, and crowns survivor', () => {
    const game = new SnakeGame({
      config: { mode: 'local_2p', cols: 20, rows: 20, bonusSpawnChance: 0 },
      rng: () => 0.01,
      storage: createMemoryStorage(),
    });
    game.start();

    // P1 starts at x=4,y=10 moving RIGHT; P2 starts at x=15,y=10 moving LEFT.
    // Turn P2 UP for 1 step then LEFT so P1 hits P2's body segment cleanly.
    // Actually: keep P1 moving straight RIGHT, steer P2 into P1's body path:
    // At tick 0: P1 head=(4,10), body=(3,10),(2,10); P2 head=(15,10) moving LEFT.
    // Both move along y=10 -> after 5 ticks P1=(9,10) and P2=(10,10) head-on!
    // Let's steer P2 UP once, LEFT 6 times, DOWN once so P2 head hits P1's body!
    game.queueDirection('UP', 1);
    game.step();
    game.queueDirection('LEFT', 1);
    for (let i = 0; i < 6; i += 1) {
      game.step();
    }
    // Now P1 has moved RIGHT across y=10 (around x=11,10; 10,10; 9,10) and P2 is at (9,9)!
    // Wait: let's steer P2 directly onto P1's current body segment!
    const snap = game.getState();
    const p1BodyTarget = snap.snakes[0].segments[1];
    const p2Head = snap.snakes[1].segments[0];
    const dx = Math.sign(p1BodyTarget.x - p2Head.x);
    const dy = Math.sign(p1BodyTarget.y - p2Head.y);
    if (dx === 0 && dy > 0) game.queueDirection('DOWN', 1);
    else if (dx < 0 && dy > 0) game.queueDirection('DOWN_LEFT', 1);
    else if (dx > 0 && dy > 0) game.queueDirection('DOWN_RIGHT', 1);

    const ballsBefore = snap.dragonBalls.length;
    const p2BodyCoords = snap.snakes[1].segments.map((p) => `${p.x},${p.y}`);
    const events = game.step();

    const elim = events.find((e) => e.type === 'snake_eliminated');
    expect(elim).toBeDefined();
    if (elim && elim.type === 'snake_eliminated') {
      expect(elim.slotIndex).toBe(1);
      expect(elim.droppedFoodCount).toBeGreaterThan(0);
    }

    const finalState = game.getState();
    expect(finalState.snakes[0].alive).toBe(true);
    expect(finalState.snakes[1].alive).toBe(false);
    expect(finalState.status).toBe('WON');
    expect(finalState.winnerSlot).toBe(0);
    expect(finalState.dragonBalls.length).toBeGreaterThan(ballsBefore);

    // Confirm dropped Dragon Balls sit on P2's body coordinates.
    const ballKeys = new Set(finalState.dragonBalls.map((b) => `${b.position.x},${b.position.y}`));
    const overlapCount = p2BodyCoords.filter((k) => ballKeys.has(k)).length;
    expect(overlapCount).toBeGreaterThan(0);
  });

  it('saves a snake with active Spirit Shield when colliding with another snake body', () => {
    const game = new SnakeGame({
      config: { mode: 'local_2p', cols: 16, rows: 16, bonusSpawnChance: 0 },
      rng: () => 0.99, // spawns 7-star Dragon Balls so P1 reaches Lv3 (Spirit Shield) fast
      storage: createMemoryStorage(),
    });
    game.start();

    // Feed P1 3 high-star balls while parking P2 in a safe corner loop.
    let p1Eaten = 0;
    for (let step = 0; step < 120 && p1Eaten < 3; step += 1) {
      const s = game.getState();
      if (!s.snakes[0].alive || !s.snakes[1].alive) break;
      const target = s.dragonBalls[0].position;
      // Keep P2 circling safely at bottom-right away from P1.
      const p2Dir: Direction8 =
        step % 4 === 0 ? 'UP' : step % 4 === 1 ? 'LEFT' : step % 4 === 2 ? 'DOWN' : 'RIGHT';
      game.queueDirection(p2Dir, 1);
      const events = steerAndStepToward(game, target, 0);
      if (events.some((e) => e.type === 'eat_dragon_ball' && e.slotIndex === 0)) {
        p1Eaten += 1;
      }
    }

    const beforeCrash = game.getState();
    expect(beforeCrash.snakes[0].skills.shieldCharges).toBeGreaterThanOrEqual(1);

    // Steer P1 directly toward P2's body and confirm Spirit Shield saves P1!
    let shieldSavedP1 = false;
    for (let step = 0; step < 40 && !shieldSavedP1; step += 1) {
      const s = game.getState();
      if (s.status !== 'RUNNING') break;
      const p2Target = s.snakes[1].segments[1] ?? s.snakes[1].segments[0];
      const events = steerAndStepToward(game, p2Target, 0);
      if (events.some((e) => e.type === 'shield_break' && e.slotIndex === 0)) {
        shieldSavedP1 = true;
      }
    }

    expect(shieldSavedP1).toBe(true);
    expect(game.getState().snakes[0].alive).toBe(true);
  });

  it('runs arena_bots mode with 1 human + distinct colored AI Dragon Bots', () => {
    const game = new SnakeGame({
      config: { mode: 'arena_bots', botCount: 2, cols: 20, rows: 20 },
      storage: createMemoryStorage(),
    });
    const init = game.getState();
    expect(init.snakes).toHaveLength(3);
    expect(init.snakes.map((s) => s.paletteIndex)).toEqual([0, 1, 2]);
    expect(init.snakes.map((s) => s.controller)).toEqual(['human_p1', 'bot', 'bot']);

    game.start();
    for (let i = 0; i < 10; i += 1) {
      game.step();
    }
    const after = game.getState();
    expect(after.snakes.some((s) => s.controller === 'bot' && s.alive)).toBe(true);
  });
});
