import { describe, expect, it } from 'vitest';
import {
  applyDragonBallXp,
  bodyDropStarLevel,
  createInitialSkills,
  directionDelta,
  findSafeSpawnDirection,
  getSlotSpawnSetup,
  isOppositeDirection,
  isWithinBounds,
  pointKey,
  pointsEqual,
  wrapPoint,
} from '../src/helpers.ts';
import type { Direction8 } from '../src/types.ts';

describe('directionDelta', () => {
  it('returns exact unit deltas for cardinal and diagonal directions', () => {
    const cases: Array<[Direction8, { x: number; y: number }]> = [
      ['UP', { x: 0, y: -1 }],
      ['DOWN', { x: 0, y: 1 }],
      ['LEFT', { x: -1, y: 0 }],
      ['RIGHT', { x: 1, y: 0 }],
      ['UP_LEFT', { x: -1, y: -1 }],
      ['UP_RIGHT', { x: 1, y: -1 }],
      ['DOWN_LEFT', { x: -1, y: 1 }],
      ['DOWN_RIGHT', { x: 1, y: 1 }],
    ];

    for (const [dir, expected] of cases) {
      expect(directionDelta(dir)).toEqual(expected);
    }
  });
});

describe('isOppositeDirection', () => {
  it('detects 180-degree reversals for cardinal and diagonal pairs', () => {
    expect(isOppositeDirection('UP', 'DOWN')).toBe(true);
    expect(isOppositeDirection('LEFT', 'RIGHT')).toBe(true);
    expect(isOppositeDirection('UP_LEFT', 'DOWN_RIGHT')).toBe(true);
    expect(isOppositeDirection('UP_RIGHT', 'DOWN_LEFT')).toBe(true);
  });

  it('allows 45-degree and 90-degree turns', () => {
    expect(isOppositeDirection('RIGHT', 'UP_RIGHT')).toBe(false);
    expect(isOppositeDirection('RIGHT', 'UP')).toBe(false);
    expect(isOppositeDirection('UP_RIGHT', 'UP_LEFT')).toBe(false);
    expect(isOppositeDirection('UP', 'UP')).toBe(false);
  });
});

describe('wrapPoint, pointsEqual, isWithinBounds', () => {
  it('wraps negative and overflow coordinates modulo board size', () => {
    expect(wrapPoint({ x: -1, y: -2 }, 20, 15)).toEqual({ x: 19, y: 13 });
    expect(wrapPoint({ x: 20, y: 15 }, 20, 15)).toEqual({ x: 0, y: 0 });
    expect(wrapPoint({ x: 7, y: 9 }, 20, 15)).toEqual({ x: 7, y: 9 });
  });

  it('checks equality and bounds accurately', () => {
    expect(pointsEqual({ x: 4, y: 5 }, { x: 4, y: 5 })).toBe(true);
    expect(pointsEqual({ x: 4, y: 5 }, { x: 5, y: 4 })).toBe(false);

    expect(isWithinBounds({ x: 0, y: 0 }, 20, 20)).toBe(true);
    expect(isWithinBounds({ x: 19, y: 19 }, 20, 20)).toBe(true);
    expect(isWithinBounds({ x: -1, y: 5 }, 20, 20)).toBe(false);
    expect(isWithinBounds({ x: 20, y: 5 }, 20, 20)).toBe(false);
  });
});

describe('findSafeSpawnDirection', () => {
  it('avoids immediate walls and occupied obstacles', () => {
    const occupied = new Set([
      pointKey({ x: 1, y: 0 }),
      pointKey({ x: 1, y: 1 }),
    ]);
    const dir = findSafeSpawnDirection({ x: 0, y: 0 }, occupied, 10, 10);
    expect(dir).toBe('DOWN');
  });
});

describe('createInitialSkills & applyDragonBallXp', () => {
  it('initializes level 1 skills with zero inherited XP', () => {
    const skills = createInitialSkills();
    expect(skills).toEqual({
      level: 1,
      xp: 0,
      nextLevelXp: 6,
      scoreMultiplier: 1,
      magnetRadius: 0,
      shieldCharges: 0,
      maxShieldCharges: 0,
      dashEnergy: 0,
      maxDashEnergy: 100,
      dashUnlocked: false,
    });
  });

  it('scales skills faster when eating higher-star Dragon Balls', () => {
    const base = createInitialSkills();
    const afterOneStar = applyDragonBallXp(base, 1);
    expect(afterOneStar.leveledUp).toBe(false);
    expect(afterOneStar.skills.xp).toBe(1);

    const afterSevenStar = applyDragonBallXp(base, 7);
    expect(afterSevenStar.leveledUp).toBe(true);
    expect(afterSevenStar.skills.level).toBe(2);
    expect(afterSevenStar.skills.scoreMultiplier).toBe(1.25);
    expect(afterSevenStar.skills.magnetRadius).toBe(1);
  });

  it('unlocks Spirit Shield at Lv3, Ki Dash at Lv4, and recharges shield on 5-7 star balls', () => {
    let skills = createInitialSkills(15); // Lv2, nextLevelXp = 16
    const lv3 = applyDragonBallXp(skills, 1);
    expect(lv3.skills.level).toBe(3);
    expect(lv3.skills.maxShieldCharges).toBe(1);
    expect(lv3.skills.shieldCharges).toBe(1);

    // Spend shield, then eat 5-star ball to recharge and push toward Lv4
    skills = { ...lv3.skills, shieldCharges: 0 };
    const afterFiveStar = applyDragonBallXp(skills, 5);
    expect(afterFiveStar.skills.shieldCharges).toBe(1);

    // Push past 30 XP to unlock Lv4 Ki Dash
    const lv4 = applyDragonBallXp(createInitialSkills(28), 3);
    expect(lv4.skills.level).toBe(4);
    expect(lv4.skills.dashUnlocked).toBe(true);
    expect(lv4.skills.dashEnergy).toBe(100);
  });
});

describe('getSlotSpawnSetup & bodyDropStarLevel', () => {
  it('places multiplayer snakes in distinct non-overlapping positions', () => {
    const p1 = getSlotSpawnSetup(0, 4, 20, 20, 3);
    const p2 = getSlotSpawnSetup(1, 4, 20, 20, 3);
    const p3 = getSlotSpawnSetup(2, 4, 20, 20, 3);
    const p4 = getSlotSpawnSetup(3, 4, 20, 20, 3);

    const heads = new Set([
      pointKey(p1.head),
      pointKey(p2.head),
      pointKey(p3.head),
      pointKey(p4.head),
    ]);
    expect(heads.size).toBe(4);
  });

  it('scales dropped Dragon Ball stars by skill level and head/body segment', () => {
    expect(bodyDropStarLevel(1, false)).toBe(1);
    expect(bodyDropStarLevel(1, true)).toBe(5);
    expect(bodyDropStarLevel(5, false)).toBe(3);
    expect(bodyDropStarLevel(6, true)).toBe(7);
  });
});
