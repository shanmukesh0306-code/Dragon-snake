import {
  applyDragonBallXp,
  createInitialSkills,
  directionDelta,
  findSafeSpawnDirection,
  isOppositeDirection,
  isWithinBounds,
  pointKey,
  pointsEqual,
  wrapPoint,
} from './helpers.ts';
import { loadPreferences, loadStats, recordScore } from './storage.ts';
import type {
  Direction8,
  DragonBall,
  DragonBallStar,
  EggEntity,
  GameConfig,
  GameEvent,
  GameState,
  GameStatus,
  HatchMode,
  Point,
  RemnantSegment,
  SnakeEntity,
  SnakeSkills,
} from './types.ts';

export const DEFAULT_CONFIG: GameConfig = {
  cols: 20,
  rows: 20,
  initialLength: 3,
  baseTickMs: 130,
  minTickMs: 62,
  speedStepMs: 3,
  dashSpeedFactor: 0.55,
  eggEatThreshold: 10,
  eggIncubationTicks: 24,
  bonusSpawnChance: 0.18,
  bonusDurationTicks: 42,
  wrapWalls: false,
  hatchMode: 'legacy_feast',
};

const STAR_WEIGHTS: ReadonlyArray<{ star: DragonBallStar; cumulative: number }> = [
  { star: 1, cumulative: 0.28 },
  { star: 2, cumulative: 0.50 },
  { star: 3, cumulative: 0.68 },
  { star: 4, cumulative: 0.82 },
  { star: 5, cumulative: 0.91 },
  { star: 6, cumulative: 0.96 },
  { star: 7, cumulative: 1.0 },
];

const ADJACENT_OFFSETS: readonly Point[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
  { x: 1, y: 1 },
  { x: 1, y: -1 },
  { x: -1, y: 1 },
  { x: -1, y: -1 },
];

/** Rolls a weighted Dragon Ball star level (1-star common through 7-star rare). */
export function rollDragonBallStar(rng: () => number = Math.random): DragonBallStar {
  const roll = Math.min(0.999999, Math.max(0, rng()));
  for (const entry of STAR_WEIGHTS) {
    if (roll < entry.cumulative) {
      return entry.star;
    }
  }
  return 7;
}

/** Computes the active tick duration (ms) from skill level, score, and Ki Dash state. */
export function computeTickMs(
  score: number,
  skills: SnakeSkills,
  dashing: boolean,
  config: Pick<GameConfig, 'baseTickMs' | 'minTickMs' | 'speedStepMs' | 'dashSpeedFactor'> = DEFAULT_CONFIG,
): number {
  const speedSteps = Math.floor(score / 35) + Math.max(0, skills.level - 1) * 2;
  const base = Math.max(config.minTickMs, config.baseTickMs - speedSteps * config.speedStepMs);
  if (dashing && skills.dashUnlocked && skills.dashEnergy > 0) {
    return Math.max(32, Math.round(base * config.dashSpeedFactor));
  }
  return base;
}

export interface SnakeGameOptions {
  config?: Partial<GameConfig>;
  rng?: () => number;
  storage?: Storage;
}

/**
 * Core generational Snake game engine supporting 8-directional movement,
 * 1★-7★ Dragon Ball food with skill progression, and 10-eat egg hatching.
 */
export class SnakeGame {
  readonly config: GameConfig;
  private readonly rng: () => number;
  private readonly storage?: Storage;

  private status: GameStatus = 'READY';
  private snake!: SnakeEntity;
  private egg: EggEntity | null = null;
  private remnants: RemnantSegment[] = [];
  private dragonBalls: DragonBall[] = [];
  private score = 0;
  private highScore = 0;
  private generation = 1;
  private totalHatched = 0;
  private dashing = false;
  private nextEntityId = 1;

  constructor(options: SnakeGameOptions = {}) {
    const prefs = loadPreferences(options.storage);
    this.config = {
      ...DEFAULT_CONFIG,
      wrapWalls: prefs.wrapWalls,
      hatchMode: prefs.hatchMode,
      ...options.config,
    };
    this.rng = options.rng ?? Math.random;
    this.storage = options.storage;
    this.highScore = loadStats(this.storage).highScore;
    this.reset();
  }

  /** Returns an immutable snapshot of the current game state. */
  getState(): GameState {
    return {
      status: this.status,
      snake: {
        ...this.snake,
        segments: this.snake.segments.map((p) => ({ ...p })),
        prevSegments: this.snake.prevSegments.map((p) => ({ ...p })),
        turnQueue: [...this.snake.turnQueue],
        skills: { ...this.snake.skills },
      },
      egg: this.egg ? { ...this.egg, position: { ...this.egg.position } } : null,
      remnants: this.remnants.map((r) => ({ ...r, position: { ...r.position } })),
      dragonBalls: this.dragonBalls.map((b) => ({ ...b, position: { ...b.position } })),
      score: this.score,
      highScore: this.highScore,
      generation: this.generation,
      totalHatched: this.totalHatched,
      wrapWalls: this.config.wrapWalls,
      hatchMode: this.config.hatchMode,
      dashing: this.dashing && this.snake.skills.dashUnlocked && this.snake.skills.dashEnergy > 0,
    };
  }

  /** Current tick duration in milliseconds. */
  getTickMs(): number {
    return computeTickMs(this.score, this.snake.skills, this.dashing, this.config);
  }

  /** Resets the board to generation 1 in READY state. */
  reset(): void {
    this.status = 'READY';
    this.score = 0;
    this.generation = 1;
    this.totalHatched = 0;
    this.dashing = false;
    this.egg = null;
    this.remnants = [];
    this.dragonBalls = [];
    this.highScore = loadStats(this.storage).highScore;

    const startY = Math.floor(this.config.rows / 2);
    const startX = Math.max(this.config.initialLength, Math.floor(this.config.cols / 3));
    const segments: Point[] = [];
    for (let i = 0; i < this.config.initialLength; i += 1) {
      segments.push({ x: startX - i, y: startY });
    }

    this.snake = {
      id: this.nextEntityId++,
      generation: 1,
      paletteIndex: 0,
      segments,
      prevSegments: segments.map((p) => ({ ...p })),
      direction: 'RIGHT',
      turnQueue: [],
      eatCount: 0,
      pendingGrowth: 0,
      alive: true,
      skills: createInitialSkills(0),
    };

    this.spawnDragonBall();
  }

  /** Starts gameplay if currently in READY state. */
  start(): void {
    if (this.status === 'READY') {
      this.status = 'RUNNING';
    }
  }

  /** Toggles between RUNNING and PAUSED states. */
  togglePause(): void {
    if (this.status === 'RUNNING') {
      this.status = 'PAUSED';
    } else if (this.status === 'PAUSED') {
      this.status = 'RUNNING';
    }
  }

  /** Updates solid vs. wrap-around wall behavior. */
  setWrapWalls(enabled: boolean): void {
    this.config.wrapWalls = enabled;
  }

  /** Updates hatch continuation mode (eat dead parent vs. fresh journey). */
  setHatchMode(mode: HatchMode): void {
    this.config.hatchMode = mode;
  }

  /** Enables or disables Ki Dash when unlocked and energy remains. */
  setDashing(active: boolean): void {
    this.dashing = active && this.snake.skills.dashUnlocked && this.snake.skills.dashEnergy > 0;
  }

  /**
   * Queues an 8-way direction input using a 2-step turn buffer.
   * Rejects 180-degree reversals and auto-starts if the game is READY.
   */
  queueDirection(dir: Direction8): boolean {
    if (this.status === 'READY') {
      this.status = 'RUNNING';
    }
    if (this.status !== 'RUNNING' || !this.snake.alive) {
      return false;
    }

    const queue = this.snake.turnQueue;
    if (queue.length >= 2) {
      return false;
    }

    const referenceDir = queue.length > 0 ? queue[queue.length - 1] : this.snake.direction;
    if (dir === referenceDir || isOppositeDirection(referenceDir, dir)) {
      return false;
    }

    queue.push(dir);
    return true;
  }

  /** Spawns a primary Dragon Ball on an unoccupied board cell. */
  spawnDragonBall(forcedStar?: DragonBallStar): DragonBall | null {
    const pos = this.findRandomFreeCell();
    if (!pos) {
      this.status = 'WON';
      return null;
    }

    const ball: DragonBall = {
      id: this.nextEntityId++,
      position: pos,
      starLevel: forcedStar ?? rollDragonBallStar(this.rng),
      isBonus: false,
    };
    this.dragonBalls.push(ball);
    return ball;
  }

  /** Spawns a timed 7-star bonus Dragon Ball if space is available and none is active. */
  spawnBonusDragonBall(): DragonBall | null {
    if (this.dragonBalls.some((b) => b.isBonus)) {
      return null;
    }
    const pos = this.findRandomFreeCell();
    if (!pos) {
      return null;
    }

    const bonus: DragonBall = {
      id: this.nextEntityId++,
      position: pos,
      starLevel: 7,
      isBonus: true,
      ticksRemaining: this.config.bonusDurationTicks,
      totalTicks: this.config.bonusDurationTicks,
    };
    this.dragonBalls.push(bonus);
    return bonus;
  }

  /**
   * Advances the simulation by one discrete grid tick and returns domain events
   * for visual particle bursts, floating labels, and procedural audio cues.
   */
  step(): GameEvent[] {
    const events: GameEvent[] = [];
    if (this.status !== 'RUNNING' || !this.snake.alive) {
      return events;
    }

    // Snapshot previous positions for smooth 60fps rendering interpolation.
    this.snake.prevSegments = this.snake.segments.map((p) => ({ ...p }));

    // Consume next buffered turn if available.
    const nextTurn = this.snake.turnQueue.shift();
    if (nextTurn && !isOppositeDirection(this.snake.direction, nextTurn)) {
      this.snake.direction = nextTurn;
    }

    // Update Ki Dash energy.
    const activeDash =
      this.dashing && this.snake.skills.dashUnlocked && this.snake.skills.dashEnergy > 0;
    if (activeDash) {
      this.snake.skills.dashEnergy = Math.max(0, this.snake.skills.dashEnergy - 8);
      if (this.snake.skills.dashEnergy === 0) {
        this.dashing = false;
      }
    } else if (this.snake.skills.dashUnlocked) {
      this.snake.skills.dashEnergy = Math.min(
        this.snake.skills.maxDashEnergy,
        this.snake.skills.dashEnergy + 2,
      );
    }

    // Apply Magnet Aura before movement so nearby orbs pull toward the snake.
    this.applyMagnetPull();

    // Compute candidate next head coordinate.
    const head = this.snake.segments[0];
    const delta = directionDelta(this.snake.direction);
    let nextHead: Point = { x: head.x + delta.x, y: head.y + delta.y };

    if (this.config.wrapWalls) {
      nextHead = wrapPoint(nextHead, this.config.cols, this.config.rows);
    }

    const hitWall =
      !this.config.wrapWalls && !isWithinBounds(nextHead, this.config.cols, this.config.rows);
    const hitSelf = this.wouldCollideWithBody(nextHead);

    if (hitWall || hitSelf) {
      if (this.snake.skills.shieldCharges > 0) {
        const recovered = this.recoverWithSpiritShield(head);
        events.push({
          type: 'shield_break',
          position: { ...head },
          remainingCharges: this.snake.skills.shieldCharges,
        });
        if (!recovered) {
          return events;
        }
        nextHead = recovered;
      } else {
        this.snake.alive = false;
        this.dashing = false;
        this.status = 'GAME_OVER';
        const recorded = recordScore(
          this.score,
          this.generation,
          this.snake.skills.level,
          this.storage,
        );
        this.highScore = recorded.highScore;
        events.push({ type: 'game_over', score: this.score });
        return events;
      }
    }

    // Advance segments (retaining tail when growing).
    this.snake.segments.unshift(nextHead);
    const previousTail = this.snake.segments[this.snake.segments.length - 1];
    if (this.snake.pendingGrowth > 0) {
      this.snake.pendingGrowth -= 1;
    } else {
      this.snake.segments.pop();
    }

    // Check Dragon Ball consumption.
    const ballIndex = this.dragonBalls.findIndex((b) => pointsEqual(b.position, nextHead));
    if (ballIndex !== -1) {
      const [eaten] = this.dragonBalls.splice(ballIndex, 1);
      const dashMultiplier = activeDash ? 2 : 1;
      const points = Math.round(
        10 * eaten.starLevel * this.snake.skills.scoreMultiplier * dashMultiplier,
      );
      this.score += points;
      if (this.score > this.highScore) {
        this.highScore = this.score;
      }
      this.snake.pendingGrowth += 1;
      this.snake.eatCount += 1;

      const xpResult = applyDragonBallXp(this.snake.skills, eaten.starLevel);
      this.snake.skills = xpResult.skills;

      events.push({
        type: 'eat_dragon_ball',
        position: { ...nextHead },
        starLevel: eaten.starLevel,
        points,
      });

      if (xpResult.leveledUp) {
        events.push({
          type: 'skill_up',
          position: { ...nextHead },
          newLevel: this.snake.skills.level,
        });
      }

      if (!eaten.isBonus) {
        const spawned = this.spawnDragonBall();
        if (!spawned) {
          const recorded = recordScore(
            this.score,
            this.generation,
            this.snake.skills.level,
            this.storage,
          );
          this.highScore = recorded.highScore;
          events.push({ type: 'won', score: this.score });
          return events;
        }
        if (this.rng() < this.config.bonusSpawnChance) {
          this.spawnBonusDragonBall();
        }
      }
    }

    // Check dead-parent remnant consumption (legacy_feast mode).
    const remnantIndex = this.remnants.findIndex((r) => pointsEqual(r.position, nextHead));
    if (remnantIndex !== -1) {
      const [remnant] = this.remnants.splice(remnantIndex, 1);
      const dashMultiplier = activeDash ? 2 : 1;
      const points = Math.round(
        remnant.points * this.snake.skills.scoreMultiplier * dashMultiplier,
      );
      this.score += points;
      if (this.score > this.highScore) {
        this.highScore = this.score;
      }
      this.snake.pendingGrowth += 1;
      events.push({
        type: 'eat_remnant',
        position: { ...nextHead },
        points,
      });
    }

    // Tick down any active bonus Dragon Ball.
    this.dragonBalls = this.dragonBalls.filter((ball) => {
      if (!ball.isBonus || ball.ticksRemaining === undefined) {
        return true;
      }
      ball.ticksRemaining -= 1;
      return ball.ticksRemaining > 0;
    });

    // Lay egg after eating 10 Dragon Balls (if no egg is already incubating).
    if (this.snake.eatCount >= this.config.eggEatThreshold && this.egg === null) {
      this.snake.eatCount = 0;
      const eggPos = this.findEggPlacement(previousTail);
      if (eggPos) {
        this.egg = {
          id: this.nextEntityId++,
          position: eggPos,
          parentGeneration: this.snake.generation,
          inheritedXp: Math.floor(this.snake.skills.xp * 0.5),
          ticksRemaining: this.config.eggIncubationTicks,
          totalTicks: this.config.eggIncubationTicks,
        };
        events.push({
          type: 'egg_laid',
          position: { ...eggPos },
          parentGeneration: this.snake.generation,
        });
      }
    }

    // Incubate and hatch egg if active.
    if (this.egg !== null) {
      this.egg.ticksRemaining -= 1;
      if (this.egg.ticksRemaining <= 0) {
        this.hatchEgg(events);
      }
    }

    return events;
  }

  private wouldCollideWithBody(target: Point): boolean {
    const checkLength =
      this.snake.pendingGrowth > 0
        ? this.snake.segments.length
        : Math.max(0, this.snake.segments.length - 1);

    for (let i = 0; i < checkLength; i += 1) {
      if (pointsEqual(this.snake.segments[i], target)) {
        return true;
      }
    }
    return false;
  }

  private recoverWithSpiritShield(head: Point): Point | null {
    this.snake.skills.shieldCharges = Math.max(0, this.snake.skills.shieldCharges - 1);
    this.snake.turnQueue = [];

    const occupied = new Set(this.snake.segments.map(pointKey));
    const safeDir = findSafeSpawnDirection(head, occupied, this.config.cols, this.config.rows);
    const delta = directionDelta(safeDir);
    const candidate: Point = this.config.wrapWalls
      ? wrapPoint({ x: head.x + delta.x, y: head.y + delta.y }, this.config.cols, this.config.rows)
      : { x: head.x + delta.x, y: head.y + delta.y };

    if (
      (this.config.wrapWalls || isWithinBounds(candidate, this.config.cols, this.config.rows)) &&
      !this.wouldCollideWithBody(candidate)
    ) {
      this.snake.direction = safeDir;
      return candidate;
    }

    return null;
  }

  private applyMagnetPull(): void {
    const radius = this.snake.skills.magnetRadius;
    if (radius <= 0) {
      return;
    }

    const head = this.snake.segments[0];
    const occupied = this.buildOccupiedSet();

    const pullTowardsHead = (pos: Point): Point | null => {
      const dx = head.x - pos.x;
      const dy = head.y - pos.y;
      const dist = Math.max(Math.abs(dx), Math.abs(dy));
      if (dist <= 1 || dist > radius + 1) {
        return null;
      }
      const next: Point = {
        x: pos.x + Math.sign(dx),
        y: pos.y + Math.sign(dy),
      };
      if (
        isWithinBounds(next, this.config.cols, this.config.rows) &&
        !occupied.has(pointKey(next))
      ) {
        occupied.delete(pointKey(pos));
        occupied.add(pointKey(next));
        return next;
      }
      return null;
    };

    for (const ball of this.dragonBalls) {
      const pulled = pullTowardsHead(ball.position);
      if (pulled) {
        ball.position = pulled;
      }
    }

    for (const remnant of this.remnants) {
      const pulled = pullTowardsHead(remnant.position);
      if (pulled) {
        remnant.position = pulled;
      }
    }
  }

  private hatchEgg(events: GameEvent[]): void {
    const egg = this.egg;
    if (!egg) {
      return;
    }

    const deadSegments = this.snake.segments.map((p) => ({ ...p }));
    const deadPalette = this.snake.paletteIndex;
    const deadGeneration = this.snake.generation;
    this.snake.alive = false;

    events.push({
      type: 'parent_died',
      segments: deadSegments,
      generation: deadGeneration,
      mode: this.config.hatchMode,
    });

    if (this.config.hatchMode === 'legacy_feast') {
      const existingRemnants = new Set(this.remnants.map((r) => pointKey(r.position)));
      const ballKeys = new Set(this.dragonBalls.map((b) => pointKey(b.position)));
      for (const seg of deadSegments) {
        const key = pointKey(seg);
        if (
          !pointsEqual(seg, egg.position) &&
          !existingRemnants.has(key) &&
          !ballKeys.has(key)
        ) {
          existingRemnants.add(key);
          this.remnants.push({
            position: { ...seg },
            paletteIndex: deadPalette,
            points: 15,
          });
        }
      }
    } else {
      this.remnants = [];
    }

    const spawnOccupied = new Set<string>([
      ...this.remnants.map((r) => pointKey(r.position)),
    ]);
    const safeDirection = findSafeSpawnDirection(
      egg.position,
      spawnOccupied,
      this.config.cols,
      this.config.rows,
    );

    const nextGeneration = egg.parentGeneration + 1;
    this.generation = nextGeneration;
    this.totalHatched += 1;
    this.dashing = false;

    this.snake = {
      id: this.nextEntityId++,
      generation: nextGeneration,
      paletteIndex: nextGeneration - 1,
      segments: [{ ...egg.position }],
      prevSegments: [{ ...egg.position }],
      direction: safeDirection,
      turnQueue: [],
      eatCount: 0,
      pendingGrowth: Math.max(0, this.config.initialLength - 1),
      alive: true,
      skills: createInitialSkills(egg.inheritedXp),
    };

    this.egg = null;
    events.push({
      type: 'hatched',
      position: { ...egg.position },
      generation: nextGeneration,
    });
  }

  private findEggPlacement(preferred: Point): Point | null {
    const occupied = this.buildOccupiedSet();
    if (
      isWithinBounds(preferred, this.config.cols, this.config.rows) &&
      !occupied.has(pointKey(preferred))
    ) {
      return { ...preferred };
    }

    for (const offset of ADJACENT_OFFSETS) {
      const candidate: Point = { x: preferred.x + offset.x, y: preferred.y + offset.y };
      if (
        isWithinBounds(candidate, this.config.cols, this.config.rows) &&
        !occupied.has(pointKey(candidate))
      ) {
        return candidate;
      }
    }

    return this.findRandomFreeCell();
  }

  private buildOccupiedSet(): Set<string> {
    const occupied = new Set<string>();
    for (const seg of this.snake.segments) {
      occupied.add(pointKey(seg));
    }
    if (this.egg) {
      occupied.add(pointKey(this.egg.position));
    }
    for (const remnant of this.remnants) {
      occupied.add(pointKey(remnant.position));
    }
    for (const ball of this.dragonBalls) {
      occupied.add(pointKey(ball.position));
    }
    return occupied;
  }

  private findRandomFreeCell(): Point | null {
    const occupied = this.buildOccupiedSet();
    const free: Point[] = [];

    for (let y = 0; y < this.config.rows; y += 1) {
      for (let x = 0; x < this.config.cols; x += 1) {
        const pt: Point = { x, y };
        if (!occupied.has(pointKey(pt))) {
          free.push(pt);
        }
      }
    }

    if (free.length === 0) {
      return null;
    }

    const index = Math.min(free.length - 1, Math.floor(this.rng() * free.length));
    return free[index];
  }
}
