import type {
  DragonBall,
  DragonBallStar,
  EggEntity,
  FloatingText,
  GameEvent,
  GameState,
  Particle,
  Point,
  RemnantSegment,
  SnakeEntity,
} from './types.ts';

export interface GenerationPalette {
  head: string;
  mid: string;
  tail: string;
  glow: string;
}

export const GENERATION_PALETTES: readonly GenerationPalette[] = [
  { head: '#34d399', mid: '#10b981', tail: '#06b6d4', glow: 'rgba(16, 185, 129, 0.55)' },
  { head: '#fb7185', mid: '#f43f5e', tail: '#e11d48', glow: 'rgba(244, 63, 94, 0.55)' },
  { head: '#e879f9', mid: '#a855f7', tail: '#6366f1', glow: 'rgba(168, 85, 247, 0.55)' },
  { head: '#38bdf8', mid: '#0ea5e9', tail: '#2563eb', glow: 'rgba(56, 189, 248, 0.55)' },
  { head: '#fbbf24', mid: '#f59e0b', tail: '#ea580c', glow: 'rgba(245, 158, 11, 0.55)' },
];

/** Returns the color palette for a given generation index (cycles cleanly). */
export function getGenerationPalette(paletteIndex: number): GenerationPalette {
  const safeIndex = ((paletteIndex % GENERATION_PALETTES.length) + GENERATION_PALETTES.length) %
    GENERATION_PALETTES.length;
  return GENERATION_PALETTES[safeIndex];
}

/** Computes square grid cell size in CSS pixels. */
export function computeCellSize(canvasCssWidth: number, cols: number): number {
  if (cols <= 0 || canvasCssWidth <= 0) {
    return 0;
  }
  return canvasCssWidth / cols;
}

/**
 * Linearly interpolates between two grid points for smooth 60fps rendering.
 * Snaps to `next` if a segment wrapped across opposite board edges.
 */
export function lerpPoint(prev: Point, next: Point, alpha: number): Point {
  const clamped = Math.min(1, Math.max(0, alpha));
  if (Math.abs(next.x - prev.x) > 1 || Math.abs(next.y - prev.y) > 1) {
    return { x: next.x, y: next.y };
  }
  return {
    x: prev.x + (next.x - prev.x) * clamped,
    y: prev.y + (next.y - prev.y) * clamped,
  };
}

/** Interpolates all snake segments between `prevSegments` and `segments`. */
export function interpolateSnake(snake: SnakeEntity, alpha: number): Point[] {
  return snake.segments.map((seg, index) => {
    const prev = snake.prevSegments[index] ?? seg;
    return lerpPoint(prev, seg, alpha);
  });
}

/**
 * Returns normalized [-1..1] coordinates for laying out 1 to 7 crimson stars
 * inside a Dragon Ball sphere.
 */
export function getDragonBallStarPositions(starLevel: DragonBallStar): Point[] {
  switch (starLevel) {
    case 1:
      return [{ x: 0, y: 0 }];
    case 2:
      return [
        { x: -0.28, y: -0.14 },
        { x: 0.28, y: 0.14 },
      ];
    case 3:
      return [
        { x: 0, y: -0.34 },
        { x: -0.3, y: 0.24 },
        { x: 0.3, y: 0.24 },
      ];
    case 4:
      return [
        { x: -0.28, y: -0.26 },
        { x: 0.28, y: -0.26 },
        { x: -0.28, y: 0.26 },
        { x: 0.28, y: 0.26 },
      ];
    case 5:
      return [
        { x: 0, y: -0.4 },
        { x: 0.38, y: -0.12 },
        { x: 0.24, y: 0.34 },
        { x: -0.24, y: 0.34 },
        { x: -0.38, y: -0.12 },
      ];
    case 6:
      return [
        { x: 0, y: 0 },
        { x: 0, y: -0.44 },
        { x: 0.4, y: -0.14 },
        { x: 0.25, y: 0.36 },
        { x: -0.25, y: 0.36 },
        { x: -0.4, y: -0.14 },
      ];
    case 7:
      return [
        { x: 0, y: 0 },
        { x: 0, y: -0.46 },
        { x: 0.4, y: -0.22 },
        { x: 0.4, y: 0.22 },
        { x: 0, y: 0.46 },
        { x: -0.4, y: 0.22 },
        { x: -0.4, y: -0.22 },
      ];
  }
}

/**
 * HiDPI Canvas 2D renderer for the Dragon Snake playfield, Dragon Balls,
 * generational eggs, remnant segments, particles, and floating popups.
 */
export class SnakeRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private cssSize = 560;
  private cols = 20;
  private rows = 20;

  constructor(canvas: HTMLCanvasElement, cols = 20, rows = 20) {
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.canvas = canvas;
    this.ctx = context;
    this.cols = cols;
    this.rows = rows;
    this.resize(this.cssSize);
  }

  /** Resizes the canvas cleanly for HiDPI (devicePixelRatio) displays. */
  resize(cssWidth: number): void {
    this.cssSize = cssWidth;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    this.canvas.style.width = `${cssWidth}px`;
    this.canvas.style.height = 'auto';
    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.height = Math.round(cssWidth * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Clears transient particles and floating texts (called on game reset). */
  clearEffects(): void {
    this.particles = [];
    this.floatingTexts = [];
  }

  /** Spawns particle bursts and floating popups for domain events emitted by SnakeGame. */
  handleEvents(events: readonly GameEvent[]): void {
    const cell = computeCellSize(this.cssSize, this.cols);

    for (const ev of events) {
      switch (ev.type) {
        case 'eat_dragon_ball': {
          const cx = (ev.position.x + 0.5) * cell;
          const cy = (ev.position.y + 0.5) * cell;
          const count = 10 + ev.starLevel * 3;
          this.emitBurst(cx, cy, count, ev.starLevel >= 5 ? '#fde047' : '#fb923c');
          this.addFloatingText(
            cx,
            cy - cell * 0.3,
            `+${ev.points} ★${ev.starLevel}`,
            ev.starLevel >= 5 ? '#fde047' : '#fdba74',
          );
          break;
        }
        case 'eat_remnant': {
          const cx = (ev.position.x + 0.5) * cell;
          const cy = (ev.position.y + 0.5) * cell;
          this.emitBurst(cx, cy, 12, '#fcd34d');
          this.addFloatingText(cx, cy - cell * 0.3, `+${ev.points} Legacy`, '#fde68a');
          break;
        }
        case 'skill_up': {
          const cx = (ev.position.x + 0.5) * cell;
          const cy = (ev.position.y + 0.5) * cell;
          this.emitBurst(cx, cy, 24, '#38bdf8');
          this.addFloatingText(cx, cy - cell * 0.7, `⚡ Skill Lv ${ev.newLevel}!`, '#7dd3fc');
          break;
        }
        case 'shield_break': {
          const cx = (ev.position.x + 0.5) * cell;
          const cy = (ev.position.y + 0.5) * cell;
          this.emitBurst(cx, cy, 22, '#22d3ee');
          this.addFloatingText(cx, cy - cell * 0.5, '🛡 Shield Saved!', '#67e8f9');
          break;
        }
        case 'egg_laid': {
          const cx = (ev.position.x + 0.5) * cell;
          const cy = (ev.position.y + 0.5) * cell;
          this.emitBurst(cx, cy, 18, '#f0abfc');
          this.addFloatingText(cx, cy - cell * 0.4, '🥚 Egg Laid!', '#f5d0fe');
          break;
        }
        case 'parent_died': {
          const color = ev.mode === 'fresh_journey' ? '#94a3b8' : '#fbbf24';
          for (const seg of ev.segments) {
            this.emitBurst((seg.x + 0.5) * cell, (seg.y + 0.5) * cell, 4, color);
          }
          break;
        }
        case 'hatched': {
          const cx = (ev.position.x + 0.5) * cell;
          const cy = (ev.position.y + 0.5) * cell;
          this.emitBurst(cx, cy, 30, '#34d399');
          this.addFloatingText(cx, cy - cell * 0.6, `🐍 Gen ${ev.generation}!`, '#6ee7b7');
          break;
        }
        case 'snake_eliminated': {
          const cx = (ev.position.x + 0.5) * cell;
          const cy = (ev.position.y + 0.5) * cell;
          this.emitBurst(cx, cy, 24, '#fb7185');
          this.addFloatingText(
            cx,
            cy - cell * 0.5,
            `${ev.label} Fell! +${ev.droppedFoodCount}★`,
            '#fda4af',
          );
          break;
        }
        case 'game_over': {
          break;
        }
        case 'won': {
          this.emitBurst(this.cssSize / 2, this.cssSize / 2, 40, '#fde047');
          break;
        }
      }
    }
  }

  /** Advances particle & floating popup physics by `dtSeconds`. */
  updateEffects(dtSeconds: number): void {
    const dt = Math.min(0.05, Math.max(0, dtSeconds));

    this.particles = this.particles.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) {
        return false;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.alpha = p.life / p.maxLife;
      return true;
    });

    this.floatingTexts = this.floatingTexts.filter((ft) => {
      ft.life -= dt;
      if (ft.life <= 0) {
        return false;
      }
      ft.y -= 28 * dt;
      return true;
    });
  }

  /** Draws one complete frame of the game world at interpolation factor `alpha` (0..1). */
  render(state: GameState, alpha: number, timeMs: number): void {
    const ctx = this.ctx;
    const size = this.cssSize;
    const cell = computeCellSize(size, this.cols);

    this.drawBackgroundAndGrid(ctx, size, cell, state.wrapWalls);
    this.drawRemnants(ctx, state.remnants, cell, timeMs);

    for (const ball of state.dragonBalls) {
      this.drawDragonBall(ctx, ball, cell, timeMs);
    }

    for (const egg of state.eggs) {
      this.drawEgg(ctx, egg, cell, timeMs);
    }

    const showLabels = state.mode !== 'solo';
    for (const snake of state.snakes) {
      if (snake.alive) {
        this.drawSnake(ctx, snake, state.dragonBalls[0], showLabels, alpha, cell, timeMs);
      }
    }
    this.drawEffects(ctx);
  }

  private emitBurst(x: number, y: number, count: number, color: string): void {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const speed = 45 + Math.random() * 135;
      const maxLife = 0.45 + Math.random() * 0.35;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 1.8 + Math.random() * 2.5,
        color,
        alpha: 1,
        life: maxLife,
        maxLife,
      });
    }
  }

  private addFloatingText(x: number, y: number, text: string, color: string): void {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      life: 1.05,
      maxLife: 1.05,
    });
  }

  private drawBackgroundAndGrid(
    ctx: CanvasRenderingContext2D,
    size: number,
    cell: number,
    wrapWalls: boolean,
  ): void {
    const bgGrad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.45,
      size * 0.06,
      size * 0.5,
      size * 0.5,
      size * 0.78,
    );
    bgGrad.addColorStop(0, '#121b33');
    bgGrad.addColorStop(0.6, '#0a1020');
    bgGrad.addColorStop(1, '#050811');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle alternating stone tile contrast so diagonal alignment stays clear.
    ctx.fillStyle = 'rgba(148, 163, 184, 0.025)';
    for (let r = 0; r < this.rows; r += 1) {
      for (let c = 0; c < this.cols; c += 1) {
        if ((r + c) % 2 === 0) {
          ctx.fillRect(c * cell, r * cell, cell, cell);
        }
      }
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.095)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 1; c < this.cols; c += 1) {
      const x = Math.round(c * cell) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
    }
    for (let r = 1; r < this.rows; r += 1) {
      const y = Math.round(r * cell) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
    }
    ctx.stroke();

    // Inner arena edge indicator: solid amber for Solid walls, dashed cyan for Wrap walls.
    ctx.save();
    ctx.lineWidth = 2;
    if (wrapWalls) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.setLineDash([6, 6]);
    } else {
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.32)';
    }
    ctx.strokeRect(1, 1, size - 2, size - 2);
    ctx.restore();
  }

  private drawRemnants(
    ctx: CanvasRenderingContext2D,
    remnants: readonly RemnantSegment[],
    cell: number,
    timeMs: number,
  ): void {
    if (remnants.length === 0) {
      return;
    }

    const pulse = 0.8 + Math.sin(timeMs * 0.005) * 0.16;
    for (const rem of remnants) {
      const cx = (rem.position.x + 0.5) * cell;
      const cy = (rem.position.y + 0.5) * cell;
      const radius = cell * 0.34;

      ctx.save();
      ctx.globalAlpha = pulse;
      ctx.shadowColor = 'rgba(251, 191, 36, 0.72)';
      ctx.shadowBlur = 12;

      const grad = ctx.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, radius);
      grad.addColorStop(0, '#fef9c3');
      grad.addColorStop(0.5, '#f59e0b');
      grad.addColorStop(1, 'rgba(180, 83, 9, 0.45)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.65)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawDragonBall(
    ctx: CanvasRenderingContext2D,
    ball: DragonBall,
    cell: number,
    timeMs: number,
  ): void {
    const cx = (ball.position.x + 0.5) * cell;
    const cy = (ball.position.y + 0.5) * cell;
    const pulse = 1 + Math.sin(timeMs * 0.006 + ball.id) * 0.04;
    const radius = cell * (ball.isBonus ? 0.35 : 0.32) * pulse;
    const haloRadius = radius + Math.max(1.2, cell * 0.05);
    const countdownRadius = radius + Math.max(2, cell * 0.09);

    ctx.save();

    // Soft halo ring beneath the Dragon Ball kept strictly inside the grid cell.
    ctx.strokeStyle =
      ball.starLevel >= 5 ? 'rgba(253, 224, 71, 0.36)' : 'rgba(251, 146, 60, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Outer crystal glow scaling with star level.
    ctx.shadowColor = ball.starLevel >= 5 ? 'rgba(253, 224, 71, 0.9)' : 'rgba(249, 115, 22, 0.82)';
    ctx.shadowBlur = Math.min(14, 6 + ball.starLevel * 1.4);

    // Translucent golden-orange Dragon Ball sphere.
    const sphereGrad = ctx.createRadialGradient(
      cx - radius * 0.28,
      cy - radius * 0.28,
      radius * 0.08,
      cx,
      cy,
      radius,
    );
    sphereGrad.addColorStop(0, '#fef9c3');
    sphereGrad.addColorStop(0.45, '#fbbf24');
    sphereGrad.addColorStop(0.84, '#ea580c');
    sphereGrad.addColorStop(1, '#9a3412');
    ctx.fillStyle = sphereGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    // Crisp rim highlight for clear silhouette.
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.78)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Glossy specular highlight.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.beginPath();
    ctx.ellipse(
      cx - radius * 0.28,
      cy - radius * 0.34,
      radius * 0.26,
      radius * 0.14,
      -0.6,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // Crimson Dragon Ball stars inside the sphere.
    const starPositions = getDragonBallStarPositions(ball.starLevel);
    const starRadius = ball.starLevel >= 5 ? radius * 0.17 : radius * 0.22;
    ctx.fillStyle = '#b91c1c';
    ctx.strokeStyle = 'rgba(254, 226, 226, 0.45)';
    ctx.lineWidth = 0.6;
    for (const rel of starPositions) {
      this.drawFivePointStar(
        ctx,
        cx + rel.x * radius,
        cy + rel.y * radius,
        starRadius,
        starRadius * 0.45,
      );
    }

    // Countdown ring for timed 7-star bonus Dragon Ball.
    if (ball.isBonus && ball.ticksRemaining !== undefined && ball.totalTicks) {
      const ratio = Math.max(0, ball.ticksRemaining / ball.totalTicks);
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(
        cx,
        cy,
        countdownRadius,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * ratio,
      );
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawFivePointStar(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    innerR: number,
  ): void {
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = -Math.PI / 2 + (i * Math.PI) / 5;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.closePath();
    ctx.fill();
  }

  private drawEgg(
    ctx: CanvasRenderingContext2D,
    egg: EggEntity,
    cell: number,
    timeMs: number,
  ): void {
    const cx = (egg.position.x + 0.5) * cell;
    const cy = (egg.position.y + 0.5) * cell;
    const progress = 1 - egg.ticksRemaining / Math.max(1, egg.totalTicks);
    const wobble = Math.sin(timeMs * 0.015) * (0.06 + progress * 0.14);
    const palette = getGenerationPalette(egg.paletteIndex);

    ctx.save();
    ctx.translate(cx, cy);

    // Mystic ritual circle under the egg.
    ctx.strokeStyle = palette.glow;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.43, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(wobble);
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = 14;

    const rx = cell * 0.28;
    const ry = cell * 0.35;
    const grad = ctx.createRadialGradient(-rx * 0.25, -ry * 0.3, 2, 0, 0, ry);
    grad.addColorStop(0, '#fdf4ff');
    grad.addColorStop(0.5, palette.head);
    grad.addColorStop(1, palette.tail);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(253, 244, 255, 0.72)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Subtle glowing fracture line as hatching nears completion.
    if (progress > 0.55) {
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.85)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(-rx * 0.35, -ry * 0.05);
      ctx.lineTo(0, ry * 0.12);
      ctx.lineTo(rx * 0.38, -ry * 0.08);
      ctx.stroke();
    }

    // Hatch progress ring.
    ctx.rotate(-wobble);
    ctx.strokeStyle = palette.head;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, cell * 0.43, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();

    ctx.restore();
  }

  private drawSnake(
    ctx: CanvasRenderingContext2D,
    snake: SnakeEntity,
    targetBall: DragonBall | undefined,
    showLabel: boolean,
    alpha: number,
    cell: number,
    timeMs: number,
  ): void {
    const points = interpolateSnake(snake, alpha);
    if (points.length === 0) {
      return;
    }

    const palette = getGenerationPalette(snake.paletteIndex);
    const head = points[0];
    const headCx = (head.x + 0.5) * cell;
    const headCy = (head.y + 0.5) * cell;

    // Draw skill auras (Magnet + Spirit Shield + Ki Dash) around snake head.
    ctx.save();
    if (snake.skills.magnetRadius > 0) {
      const magnetR = cell * (snake.skills.magnetRadius + 0.55);
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.18 + Math.sin(timeMs * 0.006) * 0.08})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(headCx, headCy, magnetR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (snake.skills.shieldCharges > 0) {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.78)';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = 'rgba(34, 211, 238, 0.65)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(headCx, headCy, cell * 0.56, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Draw body from tail to head so the head renders cleanly on top.
    for (let i = points.length - 1; i >= 0; i -= 1) {
      const pt = points[i];
      const cx = (pt.x + 0.5) * cell;
      const cy = (pt.y + 0.5) * cell;
      const t = points.length > 1 ? i / (points.length - 1) : 0;
      const radius = cell * (0.43 - t * 0.14);

      ctx.save();
      ctx.shadowColor = snake.dashing ? 'rgba(56, 189, 248, 0.85)' : palette.glow;
      ctx.shadowBlur = i === 0 ? (snake.dashing ? 18 : 13) : 6;
      ctx.fillStyle = i === 0 ? palette.head : t < 0.5 ? palette.mid : palette.tail;

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Bridge gap to previous segment when adjacent (skip across wrap jumps).
      if (i > 0) {
        const nextPt = points[i - 1];
        if (Math.abs(nextPt.x - pt.x) <= 1.2 && Math.abs(nextPt.y - pt.y) <= 1.2) {
          const nx = (nextPt.x + 0.5) * cell;
          const ny = (nextPt.y + 0.5) * cell;
          ctx.strokeStyle = t < 0.5 ? palette.mid : palette.tail;
          ctx.lineWidth = radius * 1.84;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(nx, ny);
          ctx.stroke();
        }
      }

      // Subtle dorsal scale gleam for dark-fantasy depth and crisp silhouette.
      ctx.shadowBlur = 0;
      if (i === 0) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.beginPath();
        ctx.arc(cx, cy, radius * 0.32, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw dragon horns & directional eyes on the head tracking nearest Dragon Ball.
    this.drawSnakeEyes(ctx, headCx, headCy, cell, snake, targetBall);

    // Draw player/bot tag above head in multiplayer modes.
    if (showLabel) {
      ctx.save();
      ctx.font = '700 10px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = palette.head;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = 3;
      ctx.fillText(snake.label, headCx, headCy - cell * 0.58);
      ctx.restore();
    }
  }

  private drawSnakeEyes(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    cell: number,
    snake: SnakeEntity,
    targetBall?: DragonBall,
  ): void {
    let angle = 0;
    if (targetBall) {
      const tx = (targetBall.position.x + 0.5) * cell;
      const ty = (targetBall.position.y + 0.5) * cell;
      angle = Math.atan2(ty - cy, tx - cx);
    } else {
      switch (snake.direction) {
        case 'RIGHT':
          angle = 0;
          break;
        case 'LEFT':
          angle = Math.PI;
          break;
        case 'UP':
          angle = -Math.PI / 2;
          break;
        case 'DOWN':
          angle = Math.PI / 2;
          break;
        case 'UP_RIGHT':
          angle = -Math.PI / 4;
          break;
        case 'UP_LEFT':
          angle = (-3 * Math.PI) / 4;
          break;
        case 'DOWN_RIGHT':
          angle = Math.PI / 4;
          break;
        case 'DOWN_LEFT':
          angle = (3 * Math.PI) / 4;
          break;
      }
    }

    // Swept golden dragon horns behind the head.
    ctx.save();
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = Math.max(1.6, cell * 0.08);
    ctx.lineCap = 'round';
    for (const sign of [-1, 1]) {
      const baseAngle = angle + Math.PI + sign * 0.55;
      const tipAngle = angle + Math.PI + sign * 0.35;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(baseAngle) * cell * 0.28, cy + Math.sin(baseAngle) * cell * 0.28);
      ctx.lineTo(cx + Math.cos(tipAngle) * cell * 0.52, cy + Math.sin(tipAngle) * cell * 0.52);
      ctx.stroke();
    }
    ctx.restore();

    const eyeSpread = Math.PI / 4;
    const eyeDist = cell * 0.18;
    const eyeRadius = cell * 0.1;
    const pupilRadius = cell * 0.052;

    for (const sign of [-1, 1]) {
      const ex = cx + Math.cos(angle + sign * eyeSpread) * eyeDist;
      const ey = cy + Math.sin(angle + sign * eyeSpread) * eyeDist;

      ctx.fillStyle = '#fef9c3';
      ctx.beginPath();
      ctx.arc(ex, ey, eyeRadius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(
        ex + Math.cos(angle) * (eyeRadius * 0.35),
        ey + Math.sin(angle) * (eyeRadius * 0.35),
        pupilRadius,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }

  private drawEffects(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const ft of this.floatingTexts) {
      const alpha = Math.min(1, ft.life / ft.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = ft.color;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = 4;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }
}
