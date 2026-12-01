import { chooseBotDirection } from './bot.ts';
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
} from './helpers.ts';
import { loadPreferences, loadStats, recordScore } from './storage.ts';
import type {
  Direction8,
  DragonBall,
  DragonBallStar,
  EggEntity,
  GameConfig,
  GameEvent,
  GameMode,
  GameState,
  GameStatus,
  HatchMode,
  Point,
  RemnantSegment,
  SnakeController,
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
  mode: 'solo',
  botCount: 2,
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
 * Core multiplayer & generational Dragon Snake engine supporting 8-way movement,
 * Local 2P + AI Dragon Bots, Spirit Shield protection, body-drop Dragon Balls,
 * and 10-eat generational egg rebirth.
 */
export class SnakeGame {
  readonly config: GameConfig;
  private readonly rng: () => number;
  private readonly storage?: Storage;

  private status: GameStatus = 'READY';
  private snakes: SnakeEntity[] = [];
  private eggs: EggEntity[] = [];
  private remnants: RemnantSegment[] = [];
  private dragonBalls: DragonBall[] = [];
  private score = 0;
  private highScore = 0;
  private generation = 1;
  private totalHatched = 0;
  private winnerSlot: number | null = null;
  private nextEntityId = 1;

  constructor(options: SnakeGameOptions = {}) {
    const prefs = loadPreferences(options.storage);
    this.config = {
      ...DEFAULT_CONFIG,
      wrapWalls: prefs.wrapWalls,
      hatchMode: prefs.hatchMode,
      mode: prefs.mode,
      ...options.config,
    };
    this.rng = options.rng ?? Math.random;
    this.storage = options.storage;
    this.highScore = loadStats(this.storage).highScore;
    this.reset();
  }

  /** Returns an immutable snapshot of the current game state. */
  getState(): GameState {
    const anyHumanDashing = this.snakes.some(
      (s) =>
        s.alive &&
        s.controller !== 'bot' &&
        s.dashing &&
        s.skills.dashUnlocked &&
        s.skills.dashEnergy > 0,
    );

    return {
      mode: this.config.mode,
      status: this.status,
      snakes: this.snakes.map((s) => ({
        ...s,
        segments: s.segments.map((p) => ({ ...p })),
        prevSegments: s.prevSegments.map((p) => ({ ...p })),
        turnQueue: [...s.turnQueue],
        skills: { ...s.skills },
      })),
      eggs: this.eggs.map((egg) => ({ ...egg, position: { ...egg.position } })),
      remnants: this.remnants.map((r) => ({ ...r, position: { ...r.position } })),
      dragonBalls: this.dragonBalls.map((b) => ({ ...b, position: { ...b.position } })),
      score: this.score,
      highScore: this.highScore,
      generation: this.generation,
      totalHatched: this.totalHatched,
      winnerSlot: this.winnerSlot,
      wrapWalls: this.config.wrapWalls,
      hatchMode: this.config.hatchMode,
      dashing: anyHumanDashing,
    };
  }

  /** Current tick duration in milliseconds based on fastest active human or top snake. */
  getTickMs(): number {
    const alive = this.snakes.filter((s) => s.alive);
    if (alive.length === 0) {
      return this.config.baseTickMs;
    }
    return alive.reduce(
      (minMs, s) => Math.min(minMs, computeTickMs(s.score, s.skills, s.dashing, this.config)),
      this.config.baseTickMs,
    );
  }

  /** Resets the arena for the active mode (Solo, Local 2P, or Arena vs Bots). */
  reset(): void {
    this.status = 'READY';
    this.score = 0;
    this.generation = 1;
    this.totalHatched = 0;
    this.winnerSlot = null;
    this.eggs = [];
    this.remnants = [];
    this.dragonBalls = [];
    this.snakes = [];
    this.highScore = loadStats(this.storage).highScore;

    const slots: Array<{ label: string; controller: SnakeController }> = [
      { label: 'P1', controller: 'human_p1' },
    ];

    if (this.config.mode === 'local_2p') {
      slots.push({ label: 'P2', controller: 'human_p2' });
    } else if (this.config.mode === 'arena_bots') {
      const bots = Math.min(3, Math.max(1, this.config.botCount));
      for (let b = 1; b <= bots; b += 1) {
        slots.push({ label: `BOT ${b}`, controller: 'bot' });
      }
    }

    const total = slots.length;
    slots.forEach((slot, slotIndex) => {
      const setup = getSlotSpawnSetup(
        slotIndex,
        total,
        this.config.cols,
        this.config.rows,
        this.config.initialLength,
      );
      const delta = directionDelta(setup.direction);
      const segments: Point[] = [];
      for (let i = 0; i < this.config.initialLength; i += 1) {
        segments.push({
          x: setup.head.x - delta.x * i,
          y: setup.head.y - delta.y * i,
        });
      }

      this.snakes.push({
        id: this.nextEntityId++,
        slotIndex,
        label: slot.label,
        controller: slot.controller,
        generation: 1,
        paletteIndex: slotIndex,
        segments,
        prevSegments: segments.map((p) => ({ ...p })),
        direction: setup.direction,
        turnQueue: [],
        eatCount: 0,
        pendingGrowth: 0,
        score: 0,
        dashing: false,
        alive: true,
        skills: createInitialSkills(0),
      });
    });

    const targetBalls = this.getTargetPrimaryBallCount();
    for (let i = 0; i < targetBalls; i += 1) {
      this.spawnDragonBall();
    }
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

  /** Switches active play mode and resets the arena. */
  setMode(mode: GameMode, botCount?: number): void {
    this.config.mode = mode;
    if (botCount !== undefined) {
      this.config.botCount = Math.min(3, Math.max(1, botCount));
    }
    this.reset();
  }

  /** Enables or disables Ki Dash for a player slot when unlocked and energy remains. */
  setDashing(active: boolean, slotIndex = 0): void {
    const snake = this.snakes.find((s) => s.slotIndex === slotIndex && s.alive);
    if (!snake) {
      return;
    }
    snake.dashing = active && snake.skills.dashUnlocked && snake.skills.dashEnergy > 0;
  }

  /**
   * Queues an 8-way direction input for `slotIndex` using a 2-step turn buffer.
   * Rejects 180-degree reversals and auto-starts if the game is READY.
   */
  queueDirection(dir: Direction8, slotIndex = 0): boolean {
    if (this.status === 'READY') {
      this.status = 'RUNNING';
    }
    const snake = this.snakes.find((s) => s.slotIndex === slotIndex && s.alive);
    if (this.status !== 'RUNNING' || !snake) {
      return false;
    }

    const queue = snake.turnQueue;
    if (queue.length >= 2) {
      return false;
    }

    const referenceDir = queue.length > 0 ? queue[queue.length - 1] : snake.direction;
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
      if (this.config.mode === 'solo') {
        this.status = 'WON';
      }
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
   * Advances all living snakes by one discrete grid tick and returns domain events
   * for visual effects, body-drop spawns, and procedural audio cues.
   */
  step(): GameEvent[] {
    const events: GameEvent[] = [];
    if (this.status !== 'RUNNING') {
      return events;
    }

    const aliveSnakes = this.snakes.filter((s) => s.alive);
    if (aliveSnakes.length === 0) {
      return events;
    }

    // 1. Run AI steering for bot slots before turn dequeue.
    const snapshotForBots = this.getState();
    for (const snake of aliveSnakes) {
      if (snake.controller === 'bot') {
        const decision = chooseBotDirection(
          snake,
          snapshotForBots,
          this.config.cols,
          this.config.rows,
        );
        snake.turnQueue = [];
        if (!isOppositeDirection(snake.direction, decision.direction)) {
          snake.direction = decision.direction;
        }
        snake.dashing =
          decision.dash && snake.skills.dashUnlocked && snake.skills.dashEnergy > 0;
      }
    }

    // 2. Snapshot previous positions, dequeue turns, update dash energy, and apply magnet.
    for (const snake of aliveSnakes) {
      snake.prevSegments = snake.segments.map((p) => ({ ...p }));
      const nextTurn = snake.turnQueue.shift();
      if (nextTurn && !isOppositeDirection(snake.direction, nextTurn)) {
        snake.direction = nextTurn;
      }

      if (snake.dashing && snake.skills.dashUnlocked && snake.skills.dashEnergy > 0) {
        snake.skills.dashEnergy = Math.max(0, snake.skills.dashEnergy - 8);
        if (snake.skills.dashEnergy === 0) {
          snake.dashing = false;
        }
      } else if (snake.skills.dashUnlocked) {
        snake.skills.dashEnergy = Math.min(
          snake.skills.maxDashEnergy,
          snake.skills.dashEnergy + 2,
        );
      }
    }

    for (const snake of aliveSnakes) {
      this.applyMagnetPull(snake);
    }

    // 3. Compute simultaneous next heads for all living snakes.
    const nextHeadById = new Map<number, Point>();
    for (const snake of aliveSnakes) {
      const head = snake.segments[0];
      const delta = directionDelta(snake.direction);
      let nextHead: Point = { x: head.x + delta.x, y: head.y + delta.y };
      if (this.config.wrapWalls) {
        nextHead = wrapPoint(nextHead, this.config.cols, this.config.rows);
      }
      nextHeadById.set(snake.id, nextHead);
    }

    // 4. Check simultaneous wall, self-body, enemy-body, and head-on collisions.
    const fatalIds = new Set<number>();
    const recoveredHeadById = new Map<number, Point | null>();

    for (const snake of aliveSnakes) {
      const nextHead = nextHeadById.get(snake.id)!;
      const hitWall =
        !this.config.wrapWalls && !isWithinBounds(nextHead, this.config.cols, this.config.rows);
      const hitSelf = this.wouldCollideWithOwnBody(snake, nextHead);
      const hitOtherBody = this.wouldCollideWithOtherSnake(snake, nextHead, aliveSnakes);
      const hitHeadOn = this.wouldCollideHeadOn(snake, nextHead, aliveSnakes, nextHeadById);

      if (hitWall || hitSelf || hitOtherBody || hitHeadOn) {
        if (snake.skills.shieldCharges > 0) {
          const recovered = this.recoverWithSpiritShield(snake, aliveSnakes);
          recoveredHeadById.set(snake.id, recovered);
          events.push({
            type: 'shield_break',
            slotIndex: snake.slotIndex,
            position: { ...snake.segments[0] },
            remainingCharges: snake.skills.shieldCharges,
          });
        } else {
          fatalIds.add(snake.id);
        }
      }
    }

    // Apply eliminations and drop Dragon Ball food along dead snakes' bodies.
    for (const snake of aliveSnakes) {
      if (!fatalIds.has(snake.id)) {
        continue;
      }
      snake.alive = false;
      snake.dashing = false;
      const droppedFoodCount = this.dropFoodAlongBody(snake);
      events.push({
        type: 'snake_eliminated',
        slotIndex: snake.slotIndex,
        label: snake.label,
        position: { ...snake.segments[0] },
        droppedFoodCount,
      });
    }

    // 5. Advance surviving snakes and resolve pickups & egg laying.
    const survivors = aliveSnakes.filter((s) => s.alive);
    const previousTailById = new Map<number, Point>();

    for (const snake of survivors) {
      let targetHead = nextHeadById.get(snake.id)!;
      if (recoveredHeadById.has(snake.id)) {
        const recovered = recoveredHeadById.get(snake.id);
        if (!recovered) {
          continue;
        }
        targetHead = recovered;
      }

      snake.segments.unshift(targetHead);
      const tail = snake.segments[snake.segments.length - 1];
      previousTailById.set(snake.id, { ...tail });

      if (snake.pendingGrowth > 0) {
        snake.pendingGrowth -= 1;
      } else {
        snake.segments.pop();
      }
    }

    for (const snake of survivors) {
      const head = snake.segments[0];
      const activeDash =
        snake.dashing && snake.skills.dashUnlocked && snake.skills.dashEnergy > 0;

      // Dragon Ball consumption.
      const ballIndex = this.dragonBalls.findIndex((b) => pointsEqual(b.position, head));
      if (ballIndex !== -1) {
        const [eaten] = this.dragonBalls.splice(ballIndex, 1);
        const dashMultiplier = activeDash ? 2 : 1;
        const points = Math.round(
          10 * eaten.starLevel * snake.skills.scoreMultiplier * dashMultiplier,
        );
        snake.score += points;
        snake.pendingGrowth += 1;
        snake.eatCount += 1;

        const xpResult = applyDragonBallXp(snake.skills, eaten.starLevel);
        snake.skills = xpResult.skills;

        events.push({
          type: 'eat_dragon_ball',
          slotIndex: snake.slotIndex,
          position: { ...head },
          starLevel: eaten.starLevel,
          points,
        });

        if (xpResult.leveledUp) {
          events.push({
            type: 'skill_up',
            slotIndex: snake.slotIndex,
            position: { ...head },
            newLevel: snake.skills.level,
          });
        }

        if (!eaten.isBonus && this.rng() < this.config.bonusSpawnChance) {
          this.spawnBonusDragonBall();
        }
      }

      // Dead-parent remnant consumption (legacy_feast mode).
      const remnantIndex = this.remnants.findIndex((r) => pointsEqual(r.position, head));
      if (remnantIndex !== -1) {
        const [remnant] = this.remnants.splice(remnantIndex, 1);
        const dashMultiplier = activeDash ? 2 : 1;
        const points = Math.round(
          remnant.points * snake.skills.scoreMultiplier * dashMultiplier,
        );
        snake.score += points;
        snake.pendingGrowth += 1;
        events.push({
          type: 'eat_remnant',
          slotIndex: snake.slotIndex,
          position: { ...head },
          points,
        });
      }

      // Lay generational egg after eating 10 Dragon Balls.
      const hasOwnEgg = this.eggs.some((e) => e.ownerSlotIndex === snake.slotIndex);
      if (snake.eatCount >= this.config.eggEatThreshold && !hasOwnEgg) {
        snake.eatCount = 0;
        const preferred =
          previousTailById.get(snake.id) ??
          snake.segments[snake.segments.length - 1];
        const eggPos = this.findEggPlacement(preferred);
        if (eggPos) {
          this.eggs.push({
            id: this.nextEntityId++,
            ownerSlotIndex: snake.slotIndex,
            paletteIndex: snake.paletteIndex,
            position: eggPos,
            parentGeneration: snake.generation,
            inheritedXp: Math.floor(snake.skills.xp * 0.5),
            inheritedScore: snake.score,
            ticksRemaining: this.config.eggIncubationTicks,
            totalTicks: this.config.eggIncubationTicks,
          });
          events.push({
            type: 'egg_laid',
            slotIndex: snake.slotIndex,
            position: { ...eggPos },
            parentGeneration: snake.generation,
          });
        }
      }
    }

    // 6. Tick down bonus Dragon Balls and maintain target primary Dragon Ball count.
    this.dragonBalls = this.dragonBalls.filter((ball) => {
      if (!ball.isBonus || ball.ticksRemaining === undefined) {
        return true;
      }
      ball.ticksRemaining -= 1;
      return ball.ticksRemaining > 0;
    });

    const primaryCount = this.dragonBalls.filter((b) => !b.isBonus).length;
    const neededBalls = this.getTargetPrimaryBallCount() - primaryCount;
    for (let i = 0; i < neededBalls; i += 1) {
      const spawned = this.spawnDragonBall();
      if (!spawned && this.config.mode === 'solo') {
        this.status = 'WON';
        this.syncSummaryStats();
        const recorded = recordScore(
          this.score,
          this.generation,
          this.getHighestSkillLevel(),
          this.storage,
        );
        this.highScore = recorded.highScore;
        events.push({ type: 'won', score: this.score, winnerSlot: 0 });
        return events;
      }
    }

    // 7. Incubate eggs (removing orphaned eggs if their parent died in combat).
    this.eggs = this.eggs.filter((egg) =>
      this.snakes.some((s) => s.alive && s.slotIndex === egg.ownerSlotIndex),
    );
    const hatchedEggs: EggEntity[] = [];
    for (const egg of this.eggs) {
      egg.ticksRemaining -= 1;
      if (egg.ticksRemaining <= 0) {
        hatchedEggs.push(egg);
      }
    }
    for (const egg of hatchedEggs) {
      this.hatchEgg(egg, events);
    }

    this.syncSummaryStats();

    // 8. Check Solo / Multiplayer end state.
    const remainingAlive = this.snakes.filter((s) => s.alive);
    if (this.config.mode === 'solo') {
      if (remainingAlive.length === 0) {
        this.status = 'GAME_OVER';
        const recorded = recordScore(
          this.score,
          this.generation,
          this.getHighestSkillLevel(),
          this.storage,
        );
        this.highScore = recorded.highScore;
        events.push({ type: 'game_over', score: this.score, winnerSlot: null });
      }
    } else if (remainingAlive.length <= 1) {
      if (remainingAlive.length === 1) {
        this.winnerSlot = remainingAlive[0].slotIndex;
        this.status = 'WON';
      } else {
        const sorted = [...this.snakes].sort((a, b) => b.score - a.score);
        this.winnerSlot = sorted[0]?.slotIndex ?? null;
        this.status = 'GAME_OVER';
      }
      const humanScore = this.getBestHumanScore();
      const recorded = recordScore(
        humanScore,
        this.generation,
        this.getHighestSkillLevel(),
        this.storage,
      );
      this.highScore = recorded.highScore;
      events.push({
        type: this.status === 'WON' ? 'won' : 'game_over',
        score: humanScore,
        winnerSlot: this.winnerSlot,
      });
    }

    return events;
  }

  private getTargetPrimaryBallCount(): number {
    if (this.config.mode === 'solo') {
      return 1;
    }
    return Math.max(2, this.snakes.filter((s) => s.alive).length);
  }

  private getBestHumanScore(): number {
    const humans = this.snakes.filter((s) => s.controller !== 'bot');
    if (humans.length === 0) {
      return this.score;
    }
    return Math.max(...humans.map((h) => h.score));
  }

  private getHighestSkillLevel(): number {
    return this.snakes.reduce((maxLv, s) => Math.max(maxLv, s.skills.level), 1);
  }

  private syncSummaryStats(): void {
    const p1 = this.snakes.find((s) => s.slotIndex === 0);
    if (this.config.mode === 'solo') {
      this.score = p1?.score ?? this.score;
    } else {
      this.score = this.getBestHumanScore();
    }
    if (this.score > this.highScore) {
      this.highScore = this.score;
    }
    this.generation = this.snakes.reduce(
      (maxGen, s) => Math.max(maxGen, s.generation),
      this.generation,
    );
  }

  private wouldCollideWithOwnBody(snake: SnakeEntity, target: Point): boolean {
    const checkLength =
      snake.pendingGrowth > 0
        ? snake.segments.length
        : Math.max(0, snake.segments.length - 1);

    for (let i = 0; i < checkLength; i += 1) {
      if (pointsEqual(snake.segments[i], target)) {
        return true;
      }
    }
    return false;
  }

  private wouldCollideWithOtherSnake(
    snake: SnakeEntity,
    target: Point,
    aliveSnakes: readonly SnakeEntity[],
  ): boolean {
    for (const other of aliveSnakes) {
      if (other.id === snake.id) {
        continue;
      }
      const checkLength =
        other.pendingGrowth > 0
          ? other.segments.length
          : Math.max(0, other.segments.length - 1);
      for (let i = 0; i < checkLength; i += 1) {
        if (pointsEqual(other.segments[i], target)) {
          return true;
        }
      }
    }
    return false;
  }

  private wouldCollideHeadOn(
    snake: SnakeEntity,
    nextHead: Point,
    aliveSnakes: readonly SnakeEntity[],
    nextHeadById: ReadonlyMap<number, Point>,
  ): boolean {
    const ownHead = snake.segments[0];
    for (const other of aliveSnakes) {
      if (other.id === snake.id) {
        continue;
      }
      const otherNext = nextHeadById.get(other.id)!;
      const otherHead = other.segments[0];
      if (pointsEqual(nextHead, otherNext)) {
        return true;
      }
      if (pointsEqual(nextHead, otherHead) && pointsEqual(otherNext, ownHead)) {
        return true;
      }
    }
    return false;
  }

  private recoverWithSpiritShield(
    snake: SnakeEntity,
    aliveSnakes: readonly SnakeEntity[],
  ): Point | null {
    const head = snake.segments[0];
    snake.skills.shieldCharges = Math.max(0, snake.skills.shieldCharges - 1);
    snake.turnQueue = [];

    const occupied = new Set<string>();
    for (const s of aliveSnakes) {
      for (const seg of s.segments) {
        occupied.add(pointKey(seg));
      }
    }

    const safeDir = findSafeSpawnDirection(head, occupied, this.config.cols, this.config.rows);
    const delta = directionDelta(safeDir);
    const candidate: Point = this.config.wrapWalls
      ? wrapPoint({ x: head.x + delta.x, y: head.y + delta.y }, this.config.cols, this.config.rows)
      : { x: head.x + delta.x, y: head.y + delta.y };

    if (
      (this.config.wrapWalls || isWithinBounds(candidate, this.config.cols, this.config.rows)) &&
      !this.wouldCollideWithOwnBody(snake, candidate) &&
      !this.wouldCollideWithOtherSnake(snake, candidate, aliveSnakes)
    ) {
      snake.direction = safeDir;
      return candidate;
    }

    return null;
  }

  private dropFoodAlongBody(deadSnake: SnakeEntity): number {
    const blocked = new Set<string>();
    for (const s of this.snakes) {
      if (!s.alive) continue;
      for (const seg of s.segments) {
        blocked.add(pointKey(seg));
      }
    }
    for (const egg of this.eggs) {
      blocked.add(pointKey(egg.position));
    }
    for (const ball of this.dragonBalls) {
      blocked.add(pointKey(ball.position));
    }

    let dropped = 0;
    deadSnake.segments.forEach((seg, index) => {
      if (!isWithinBounds(seg, this.config.cols, this.config.rows)) {
        return;
      }
      const key = pointKey(seg);
      if (blocked.has(key)) {
        return;
      }
      blocked.add(key);
      this.dragonBalls.push({
        id: this.nextEntityId++,
        position: { ...seg },
        starLevel: bodyDropStarLevel(deadSnake.skills.level, index === 0),
        isBonus: false,
      });
      dropped += 1;
    });

    return dropped;
  }

  private applyMagnetPull(snake: SnakeEntity): void {
    const radius = snake.skills.magnetRadius;
    if (radius <= 0) {
      return;
    }

    const head = snake.segments[0];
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

  private hatchEgg(egg: EggEntity, events: GameEvent[]): void {
    const parentIndex = this.snakes.findIndex(
      (s) => s.alive && s.slotIndex === egg.ownerSlotIndex,
    );
    if (parentIndex === -1) {
      return;
    }

    const parent = this.snakes[parentIndex];
    const deadSegments = parent.segments.map((p) => ({ ...p }));
    const deadPalette = parent.paletteIndex;
    const deadGeneration = parent.generation;
    parent.alive = false;

    events.push({
      type: 'parent_died',
      slotIndex: parent.slotIndex,
      segments: deadSegments,
      generation: deadGeneration,
      mode: this.config.hatchMode,
    });

    if (this.config.hatchMode === 'legacy_feast') {
      const occupied = this.buildOccupiedSet();
      for (const seg of deadSegments) {
        const key = pointKey(seg);
        if (!pointsEqual(seg, egg.position) && !occupied.has(key)) {
          occupied.add(key);
          this.remnants.push({
            position: { ...seg },
            paletteIndex: deadPalette,
            points: 15,
          });
        }
      }
    } else if (this.config.mode === 'solo') {
      this.remnants = [];
    }

    const spawnOccupied = this.buildOccupiedSet();
    const safeDirection = findSafeSpawnDirection(
      egg.position,
      spawnOccupied,
      this.config.cols,
      this.config.rows,
    );

    const nextGeneration = egg.parentGeneration + 1;
    this.totalHatched += 1;

    this.snakes[parentIndex] = {
      id: this.nextEntityId++,
      slotIndex: parent.slotIndex,
      label: parent.label,
      controller: parent.controller,
      generation: nextGeneration,
      paletteIndex: this.config.mode === 'solo' ? nextGeneration - 1 : parent.slotIndex,
      segments: [{ ...egg.position }],
      prevSegments: [{ ...egg.position }],
      direction: safeDirection,
      turnQueue: [],
      eatCount: 0,
      pendingGrowth: Math.max(0, this.config.initialLength - 1),
      score: Math.max(parent.score, egg.inheritedScore),
      dashing: false,
      alive: true,
      skills: createInitialSkills(egg.inheritedXp),
    };

    this.eggs = this.eggs.filter((e) => e.id !== egg.id);
    events.push({
      type: 'hatched',
      slotIndex: parent.slotIndex,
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
    for (const snake of this.snakes) {
      if (!snake.alive) continue;
      for (const seg of snake.segments) {
        occupied.add(pointKey(seg));
      }
    }
    for (const egg of this.eggs) {
      occupied.add(pointKey(egg.position));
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
