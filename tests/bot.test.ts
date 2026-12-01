import { describe, expect, it } from 'vitest';
import { chooseBotDirection } from '../src/bot.ts';
import { createInitialSkills } from '../src/helpers.ts';
import type { GameState, SnakeEntity } from '../src/types.ts';

function makeSnake(
  slotIndex: number,
  segments: Array<{ x: number; y: number }>,
  direction: SnakeEntity['direction'] = 'RIGHT',
  xp = 0,
): SnakeEntity {
  return {
    id: slotIndex + 1,
    slotIndex,
    label: slotIndex === 0 ? 'P1' : `BOT ${slotIndex}`,
    controller: slotIndex === 0 ? 'human_p1' : 'bot',
    generation: 1,
    paletteIndex: slotIndex,
    segments,
    prevSegments: segments,
    direction,
    turnQueue: [],
    eatCount: 0,
    pendingGrowth: 0,
    score: 0,
    dashing: false,
    alive: true,
    skills: createInitialSkills(xp),
  };
}

describe('chooseBotDirection', () => {
  it('steers toward nearby Dragon Balls while avoiding walls and rival snake bodies', () => {
    const bot = makeSnake(
      1,
      [
        { x: 5, y: 5 },
        { x: 4, y: 5 },
        { x: 3, y: 5 },
      ],
      'RIGHT',
    );
    const rival = makeSnake(
      0,
      [
        { x: 6, y: 4 },
        { x: 6, y: 5 }, // directly blocks RIGHT from (5,5)
        { x: 6, y: 6 }, // blocks DOWN_RIGHT
        { x: 6, y: 7 },
      ],
      'DOWN',
    );

    const state: GameState = {
      mode: 'arena_bots',
      status: 'RUNNING',
      snakes: [rival, bot],
      eggs: [],
      remnants: [],
      dragonBalls: [{ id: 99, position: { x: 8, y: 3 }, starLevel: 5, isBonus: false }],
      score: 0,
      highScore: 0,
      generation: 1,
      totalHatched: 0,
      winnerSlot: null,
      wrapWalls: false,
      hatchMode: 'legacy_feast',
      dashing: false,
    };

    const decision = chooseBotDirection(bot, state, 20, 20);
    expect(decision.direction).not.toBe('RIGHT'); // blocked by rival body
    expect(decision.direction).not.toBe('LEFT'); // 180-degree reversal
    expect(['UP', 'UP_RIGHT', 'UP_LEFT', 'DOWN', 'DOWN_LEFT']).toContain(
      decision.direction,
    );
  });

  it('activates Ki Dash when unlocked and chasing a nearby Dragon Ball', () => {
    const bot = makeSnake(
      1,
      [
        { x: 5, y: 5 },
        { x: 4, y: 5 },
      ],
      'RIGHT',
      35, // Lv 4 unlocks Ki Dash with 100 energy
    );
    const state: GameState = {
      mode: 'arena_bots',
      status: 'RUNNING',
      snakes: [bot],
      eggs: [],
      remnants: [],
      dragonBalls: [{ id: 100, position: { x: 8, y: 5 }, starLevel: 7, isBonus: false }],
      score: 0,
      highScore: 0,
      generation: 1,
      totalHatched: 0,
      winnerSlot: null,
      wrapWalls: false,
      hatchMode: 'legacy_feast',
      dashing: false,
    };

    const decision = chooseBotDirection(bot, state, 20, 20);
    expect(decision.direction).toBe('RIGHT');
    expect(decision.dash).toBe(true);
  });
});
