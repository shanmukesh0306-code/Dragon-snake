/** Integer grid coordinate. */
export interface Point {
  x: number;
  y: number;
}

/** Eight-way movement directions (cardinal + diagonal). */
export type Direction8 =
  | 'UP'
  | 'DOWN'
  | 'LEFT'
  | 'RIGHT'
  | 'UP_LEFT'
  | 'UP_RIGHT'
  | 'DOWN_LEFT'
  | 'DOWN_RIGHT';

/** Unit grid step vectors for each of the 8 directions. */
export const DIR_VECTORS: Record<Direction8, Point> = {
  UP: { x: 0, y: -1 },
  DOWN: { x: 0, y: 1 },
  LEFT: { x: -1, y: 0 },
  RIGHT: { x: 1, y: 0 },
  UP_LEFT: { x: -1, y: -1 },
  UP_RIGHT: { x: 1, y: -1 },
  DOWN_LEFT: { x: -1, y: 1 },
  DOWN_RIGHT: { x: 1, y: 1 },
};

/** Supported local single-player and multiplayer arena modes. */
export type GameMode = 'solo' | 'local_2p' | 'arena_bots';

/** Input controller type for each snake slot. */
export type SnakeController = 'human_p1' | 'human_p2' | 'bot';

/** Dragon Ball star tier (1-star through 7-star). */
export type DragonBallStar = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Dragon Ball food item spawned on the playfield. */
export interface DragonBall {
  id: number;
  position: Point;
  starLevel: DragonBallStar;
  isBonus: boolean;
  ticksRemaining?: number;
  totalTicks?: number;
}

/** Progressive skill state unlocked and scaled by Dragon Ball levels. */
export interface SnakeSkills {
  level: number;
  xp: number;
  nextLevelXp: number;
  scoreMultiplier: number;
  magnetRadius: number;
  shieldCharges: number;
  maxShieldCharges: number;
  dashEnergy: number;
  maxDashEnergy: number;
  dashUnlocked: boolean;
}

/** Behavior when an incubated egg hatches and the parent snake dies. */
export type HatchMode = 'legacy_feast' | 'fresh_journey';

/** Overall lifecycle state of the game session. */
export type GameStatus = 'READY' | 'RUNNING' | 'PAUSED' | 'GAME_OVER' | 'WON';

/** Active or newly hatched snake entity. */
export interface SnakeEntity {
  id: number;
  slotIndex: number;
  label: string;
  controller: SnakeController;
  generation: number;
  paletteIndex: number;
  segments: Point[];
  prevSegments: Point[];
  direction: Direction8;
  turnQueue: Direction8[];
  eatCount: number;
  pendingGrowth: number;
  score: number;
  dashing: boolean;
  alive: boolean;
  skills: SnakeSkills;
}

/** Incubating egg laid after a snake eats 10 Dragon Balls. */
export interface EggEntity {
  id: number;
  ownerSlotIndex: number;
  paletteIndex: number;
  position: Point;
  parentGeneration: number;
  inheritedXp: number;
  inheritedScore: number;
  ticksRemaining: number;
  totalTicks: number;
}

/** Edible remnant left behind by a dead parent snake in legacy_feast mode. */
export interface RemnantSegment {
  position: Point;
  paletteIndex: number;
  points: number;
}

/** Visual particle emitted by renderer FX. */
export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

/** Floating canvas popup text for scores, skill-ups, and hatching. */
export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

/** Configurable game rules and tuning parameters. */
export interface GameConfig {
  cols: number;
  rows: number;
  initialLength: number;
  baseTickMs: number;
  minTickMs: number;
  speedStepMs: number;
  dashSpeedFactor: number;
  eggEatThreshold: number;
  eggIncubationTicks: number;
  bonusSpawnChance: number;
  bonusDurationTicks: number;
  wrapWalls: boolean;
  hatchMode: HatchMode;
  mode: GameMode;
  botCount: number;
}

/** Domain events emitted during a simulation tick for audio and VFX hooks. */
export type GameEvent =
  | {
      type: 'eat_dragon_ball';
      slotIndex: number;
      position: Point;
      starLevel: DragonBallStar;
      points: number;
    }
  | {
      type: 'eat_remnant';
      slotIndex: number;
      position: Point;
      points: number;
    }
  | {
      type: 'skill_up';
      slotIndex: number;
      position: Point;
      newLevel: number;
    }
  | {
      type: 'shield_break';
      slotIndex: number;
      position: Point;
      remainingCharges: number;
    }
  | {
      type: 'egg_laid';
      slotIndex: number;
      position: Point;
      parentGeneration: number;
    }
  | {
      type: 'parent_died';
      slotIndex: number;
      segments: Point[];
      generation: number;
      mode: HatchMode;
    }
  | {
      type: 'hatched';
      slotIndex: number;
      position: Point;
      generation: number;
    }
  | {
      type: 'snake_eliminated';
      slotIndex: number;
      label: string;
      position: Point;
      droppedFoodCount: number;
    }
  | {
      type: 'game_over';
      score: number;
      winnerSlot: number | null;
    }
  | {
      type: 'won';
      score: number;
      winnerSlot: number | null;
    };

/** Complete observable snapshot of the game state. */
export interface GameState {
  mode: GameMode;
  status: GameStatus;
  snakes: SnakeEntity[];
  eggs: EggEntity[];
  remnants: RemnantSegment[];
  dragonBalls: DragonBall[];
  score: number;
  highScore: number;
  generation: number;
  totalHatched: number;
  winnerSlot: number | null;
  wrapWalls: boolean;
  hatchMode: HatchMode;
  dashing: boolean;
}
