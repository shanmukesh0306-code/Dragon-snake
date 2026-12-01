import {
  DIR_VECTORS,
  type Direction8,
  type DragonBallStar,
  type Point,
  type SnakeSkills,
} from './types.ts';

const ALL_DIRECTIONS: readonly Direction8[] = [
  'RIGHT',
  'LEFT',
  'UP',
  'DOWN',
  'UP_RIGHT',
  'UP_LEFT',
  'DOWN_RIGHT',
  'DOWN_LEFT',
];

export interface SlotSpawnSetup {
  head: Point;
  direction: Direction8;
}

/** Returns the unit (dx, dy) step vector for an 8-way direction. */
export function directionDelta(dir: Direction8): Point {
  const vec = DIR_VECTORS[dir];
  return { x: vec.x, y: vec.y };
}

/** Returns true when direction b is the exact 180-degree opposite of direction a. */
export function isOppositeDirection(a: Direction8, b: Direction8): boolean {
  const va = DIR_VECTORS[a];
  const vb = DIR_VECTORS[b];
  return va.x === -vb.x && va.y === -vb.y;
}

/** Wraps a point cleanly across grid boundaries [0, cols) x [0, rows). */
export function wrapPoint(point: Point, cols: number, rows: number): Point {
  return {
    x: ((point.x % cols) + cols) % cols,
    y: ((point.y % rows) + rows) % rows,
  };
}

/** Returns true if two integer coordinates refer to the same cell. */
export function pointsEqual(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

/** Returns true if point lies within [0, cols) x [0, rows). */
export function isWithinBounds(point: Point, cols: number, rows: number): boolean {
  return point.x >= 0 && point.x < cols && point.y >= 0 && point.y < rows;
}

/** Canonical string key for coordinate lookup sets. */
export function pointKey(point: Point): string {
  return `${point.x},${point.y}`;
}

/**
 * Chooses the 8-way direction with the longest clear runway from `origin`,
 * preventing newly hatched or shielded snakes from turning directly into obstacles.
 */
export function findSafeSpawnDirection(
  origin: Point,
  occupied: ReadonlySet<string>,
  cols: number,
  rows: number,
): Direction8 {
  let bestDir: Direction8 = 'RIGHT';
  let bestClearance = -1;
  const maxLookahead = 5;

  for (const dir of ALL_DIRECTIONS) {
    const delta = DIR_VECTORS[dir];
    let clearance = 0;

    for (let step = 1; step <= maxLookahead; step += 1) {
      const candidate: Point = {
        x: origin.x + delta.x * step,
        y: origin.y + delta.y * step,
      };
      if (!isWithinBounds(candidate, cols, rows) || occupied.has(pointKey(candidate))) {
        break;
      }
      clearance += 1;
    }

    if (clearance > bestClearance) {
      bestClearance = clearance;
      bestDir = dir;
    }
  }

  return bestDir;
}

/** Computes balanced corner/lane spawn coordinates for up to 4 snakes. */
export function getSlotSpawnSetup(
  slotIndex: number,
  totalSnakes: number,
  cols: number,
  rows: number,
  initialLength: number,
): SlotSpawnSetup {
  if (totalSnakes <= 1) {
    return {
      head: {
        x: Math.max(initialLength, Math.floor(cols / 3)),
        y: Math.floor(rows / 2),
      },
      direction: 'RIGHT',
    };
  }

  const leftX = Math.max(initialLength, Math.floor(cols * 0.22));
  const rightX = Math.min(cols - 1 - initialLength, Math.floor(cols * 0.78));
  const topY = Math.max(2, Math.floor(rows * 0.25));
  const bottomY = Math.min(rows - 3, Math.floor(rows * 0.75));
  const midY = Math.floor(rows / 2);

  if (totalSnakes === 2) {
    return slotIndex === 0
      ? { head: { x: leftX, y: midY }, direction: 'RIGHT' }
      : { head: { x: rightX, y: midY }, direction: 'LEFT' };
  }

  const setups: SlotSpawnSetup[] = [
    { head: { x: leftX, y: topY }, direction: 'RIGHT' },
    { head: { x: rightX, y: bottomY }, direction: 'LEFT' },
    { head: { x: rightX, y: topY }, direction: 'LEFT' },
    { head: { x: leftX, y: bottomY }, direction: 'RIGHT' },
  ];
  return setups[slotIndex % setups.length];
}

/** Determines the Dragon Ball star tier dropped along a fallen snake's body. */
export function bodyDropStarLevel(skillLevel: number, isHead: boolean): DragonBallStar {
  if (isHead) {
    const tier = Math.min(7, Math.max(5, 4 + Math.floor(skillLevel / 2)));
    return tier as DragonBallStar;
  }
  const tier = Math.min(4, Math.max(1, 1 + Math.floor((skillLevel - 1) / 2)));
  return tier as DragonBallStar;
}

function computeProgressForXp(totalXp: number): {
  level: number;
  nextLevelXp: number;
} {
  let level = 1;
  let threshold = 6;
  let span = 6;

  while (totalXp >= threshold) {
    level += 1;
    span += 4;
    threshold += span;
  }

  return { level, nextLevelXp: threshold };
}

function buildSkillsFromLevel(
  xp: number,
  level: number,
  nextLevelXp: number,
  shieldCharges: number,
  dashEnergy: number,
): SnakeSkills {
  const maxShieldCharges = level >= 6 ? 2 : level >= 3 ? 1 : 0;
  const dashUnlocked = level >= 4;

  return {
    level,
    xp,
    nextLevelXp,
    scoreMultiplier: Number((1 + (level - 1) * 0.25).toFixed(2)),
    magnetRadius: level >= 5 ? 2 : level >= 2 ? 1 : 0,
    shieldCharges: Math.min(shieldCharges, maxShieldCharges),
    maxShieldCharges,
    dashEnergy: dashUnlocked ? Math.min(100, dashEnergy) : 0,
    maxDashEnergy: 100,
    dashUnlocked,
  };
}

/** Creates initial skill state for a new snake, optionally carrying inherited XP. */
export function createInitialSkills(inheritedXp = 0): SnakeSkills {
  const safeXp = Math.max(0, Math.floor(inheritedXp));
  const { level, nextLevelXp } = computeProgressForXp(safeXp);
  const initialShields = level >= 3 ? 1 : 0;
  const initialDash = level >= 4 ? 100 : 0;

  return buildSkillsFromLevel(safeXp, level, nextLevelXp, initialShields, initialDash);
}

/**
 * Applies XP and skill recharges from eating a k-star Dragon Ball (1..7).
 * Returns the updated skill state and whether a level-up occurred.
 */
export function applyDragonBallXp(
  skills: SnakeSkills,
  starLevel: DragonBallStar,
): { skills: SnakeSkills; leveledUp: boolean } {
  const nextXp = skills.xp + starLevel;
  const { level: nextLevel, nextLevelXp } = computeProgressForXp(nextXp);
  const leveledUp = nextLevel > skills.level;

  let nextShields = skills.shieldCharges;
  const nextMaxShields = nextLevel >= 6 ? 2 : nextLevel >= 3 ? 1 : 0;
  if (nextMaxShields > 0) {
    if (skills.maxShieldCharges === 0 || starLevel >= 5) {
      nextShields = Math.min(nextMaxShields, nextShields + 1);
    }
  }

  let nextDashEnergy = skills.dashEnergy;
  if (nextLevel >= 4) {
    if (!skills.dashUnlocked) {
      nextDashEnergy = 100;
    } else if (starLevel >= 4) {
      nextDashEnergy = Math.min(100, nextDashEnergy + starLevel * 12);
    }
  }

  return {
    skills: buildSkillsFromLevel(nextXp, nextLevel, nextLevelXp, nextShields, nextDashEnergy),
    leveledUp,
  };
}
