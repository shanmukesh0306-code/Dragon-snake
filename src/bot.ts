import {
  directionDelta,
  isOppositeDirection,
  isWithinBounds,
  pointKey,
  wrapPoint,
} from './helpers.ts';
import type { Direction8, GameState, Point, SnakeEntity } from './types.ts';

const ALL_DIRECTIONS: readonly Direction8[] = [
  'UP',
  'DOWN',
  'LEFT',
  'RIGHT',
  'UP_LEFT',
  'UP_RIGHT',
  'DOWN_LEFT',
  'DOWN_RIGHT',
];

export interface BotDecision {
  direction: Direction8;
  dash: boolean;
}

function buildDangerSet(
  bot: SnakeEntity,
  state: GameState,
): Set<string> {
  const danger = new Set<string>();
  for (const snake of state.snakes) {
    if (!snake.alive || snake.segments.length === 0) {
      continue;
    }
    // Tail cell vacates on this tick if not growing.
    const checkLen =
      snake.pendingGrowth > 0
        ? snake.segments.length
        : Math.max(0, snake.segments.length - 1);
    for (let i = 0; i < checkLen; i += 1) {
      danger.add(pointKey(snake.segments[i]));
    }
    // Avoid stepping right into another snake's likely next head cell.
    if (snake.slotIndex !== bot.slotIndex) {
      const delta = directionDelta(snake.direction);
      danger.add(
        pointKey({
          x: snake.segments[0].x + delta.x,
          y: snake.segments[0].y + delta.y,
        }),
      );
    }
  }
  return danger;
}

function toroidalDistance(
  a: Point,
  b: Point,
  cols: number,
  rows: number,
  wrap: boolean,
): number {
  let dx = Math.abs(a.x - b.x);
  let dy = Math.abs(a.y - b.y);
  if (wrap) {
    dx = Math.min(dx, cols - dx);
    dy = Math.min(dy, rows - dy);
  }
  return Math.max(dx, dy) + 0.1 * (dx + dy);
}

/**
 * Picks an intelligent 8-way direction for an AI Dragon Bot, balancing
 * high-star Dragon Ball pursuit with wall/snake-body collision avoidance.
 */
export function chooseBotDirection(
  bot: SnakeEntity,
  state: GameState,
  cols: number,
  rows: number,
): BotDecision {
  const head = bot.segments[0];
  const danger = buildDangerSet(bot, state);
  const targets: Array<{ pos: Point; weight: number }> = [
    ...state.dragonBalls.map((b) => ({
      pos: b.position,
      weight: 1 + b.starLevel * 0.12,
    })),
    ...state.remnants.map((r) => ({ pos: r.position, weight: 1.15 })),
  ];

  let bestTarget: Point | null = null;
  let bestTargetScore = Infinity;
  for (const t of targets) {
    const dist = toroidalDistance(head, t.pos, cols, rows, state.wrapWalls) / t.weight;
    if (dist < bestTargetScore) {
      bestTargetScore = dist;
      bestTarget = t.pos;
    }
  }

  let bestDir: Direction8 = bot.direction;
  let bestScore = -Infinity;

  for (const dir of ALL_DIRECTIONS) {
    if (isOppositeDirection(bot.direction, dir)) {
      continue;
    }

    const delta = directionDelta(dir);
    let next: Point = { x: head.x + delta.x, y: head.y + delta.y };
    if (state.wrapWalls) {
      next = wrapPoint(next, cols, rows);
    } else if (!isWithinBounds(next, cols, rows)) {
      continue;
    }

    if (danger.has(pointKey(next))) {
      continue;
    }

    // Score lookahead clearance (number of safe 2nd-step exits) so bot avoids dead-ends.
    let exits = 0;
    for (const nextDir of ALL_DIRECTIONS) {
      if (isOppositeDirection(dir, nextDir)) continue;
      const d2 = directionDelta(nextDir);
      let p2: Point = { x: next.x + d2.x, y: next.y + d2.y };
      if (state.wrapWalls) {
        p2 = wrapPoint(p2, cols, rows);
      } else if (!isWithinBounds(p2, cols, rows)) {
        continue;
      }
      if (!danger.has(pointKey(p2))) {
        exits += 1;
      }
    }

    let score = exits * 2.5;
    if (bestTarget) {
      const dist = toroidalDistance(next, bestTarget, cols, rows, state.wrapWalls);
      score -= dist * 4;
    }
    if (dir === bot.direction) {
      score += 0.35;
    }

    if (score > bestScore) {
      bestScore = score;
      bestDir = dir;
    }
  }

  const dash =
    bot.skills.dashUnlocked &&
    bot.skills.dashEnergy >= 55 &&
    bestTarget !== null &&
    toroidalDistance(head, bestTarget, cols, rows, state.wrapWalls) <= 5;

  return { direction: bestDir, dash };
}
