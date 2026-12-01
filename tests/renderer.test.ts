import { describe, expect, it } from 'vitest';
import { createInitialSkills } from '../src/helpers.ts';
import {
  computeCellSize,
  getDragonBallStarPositions,
  getGenerationPalette,
  interpolateSnake,
  lerpPoint,
} from '../src/renderer.ts';
import type { DragonBallStar, SnakeEntity } from '../src/types.ts';

describe('4.1 renderer geometry & interpolation helpers', () => {
  it('computes square cell size cleanly', () => {
    expect(computeCellSize(600, 20)).toBe(30);
    expect(computeCellSize(480, 16)).toBe(30);
    expect(computeCellSize(0, 20)).toBe(0);
    expect(computeCellSize(500, 0)).toBe(0);
  });

  it('interpolates adjacent points smoothly and snaps across wrap-around jumps', () => {
    expect(lerpPoint({ x: 3, y: 4 }, { x: 4, y: 5 }, 0.5)).toEqual({ x: 3.5, y: 4.5 });
    expect(lerpPoint({ x: 3, y: 4 }, { x: 4, y: 4 }, 0)).toEqual({ x: 3, y: 4 });
    expect(lerpPoint({ x: 3, y: 4 }, { x: 4, y: 4 }, 1)).toEqual({ x: 4, y: 4 });

    // Wrap-around from x=19 to x=0 should snap instead of streaking across the board.
    expect(lerpPoint({ x: 19, y: 5 }, { x: 0, y: 5 }, 0.5)).toEqual({ x: 0, y: 5 });
    expect(lerpPoint({ x: 5, y: 0 }, { x: 5, y: 19 }, 0.5)).toEqual({ x: 5, y: 19 });
  });

  it('interpolates all segments of a SnakeEntity', () => {
    const snake: SnakeEntity = {
      id: 1,
      slotIndex: 0,
      label: 'P1',
      controller: 'human_p1',
      generation: 1,
      paletteIndex: 0,
      segments: [
        { x: 5, y: 5 },
        { x: 4, y: 5 },
        { x: 3, y: 5 },
      ],
      prevSegments: [
        { x: 4, y: 5 },
        { x: 3, y: 5 },
        { x: 2, y: 5 },
      ],
      direction: 'RIGHT',
      turnQueue: [],
      eatCount: 0,
      pendingGrowth: 0,
      score: 0,
      dashing: false,
      alive: true,
      skills: createInitialSkills(0),
    };

    expect(interpolateSnake(snake, 0.5)).toEqual([
      { x: 4.5, y: 5 },
      { x: 3.5, y: 5 },
      { x: 2.5, y: 5 },
    ]);
  });

  it('lays out exact star counts (1..7) inside normalized sphere bounds', () => {
    const tiers: DragonBallStar[] = [1, 2, 3, 4, 5, 6, 7];
    for (const star of tiers) {
      const positions = getDragonBallStarPositions(star);
      expect(positions).toHaveLength(star);
      for (const pos of positions) {
        expect(Math.hypot(pos.x, pos.y)).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('cycles generation palettes safely for any index', () => {
    const p0 = getGenerationPalette(0);
    const p5 = getGenerationPalette(5);
    expect(p0).toEqual(p5);
    expect(getGenerationPalette(-1).head).toBeTruthy();
  });
});
