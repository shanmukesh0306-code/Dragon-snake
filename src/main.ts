import './style.css';
import { SoundEngine } from './audio.ts';
import { SnakeGame } from './game.ts';
import { resolveDirectionFromKeys, resolveSwipeDirection } from './input.ts';
import { SnakeRenderer } from './renderer.ts';
import { loadPreferences, savePreferences } from './storage.ts';
import type { Direction8, GameState } from './types.ts';

function requireEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element #${id}`);
  }
  return el as T;
}

const canvas = requireEl<HTMLCanvasElement>('game-canvas');
const canvasFrame = requireEl<HTMLDivElement>('canvas-frame');
const hudScore = requireEl<HTMLElement>('hud-score');
const hudBest = requireEl<HTMLElement>('hud-best');
const cardBest = requireEl<HTMLElement>('card-best');
const hudGen = requireEl<HTMLElement>('hud-gen');
const hudSkillLv = requireEl<HTMLElement>('hud-skill-lv');
const hudSkillXp = requireEl<HTMLElement>('hud-skill-xp');
const barSkillXp = requireEl<HTMLElement>('bar-skill-xp');
const hudEggCount = requireEl<HTMLElement>('hud-egg-count');
const barEgg = requireEl<HTMLElement>('bar-egg');

const valMult = requireEl<HTMLElement>('val-mult');
const chipMagnet = requireEl<HTMLElement>('chip-magnet');
const valMagnet = requireEl<HTMLElement>('val-magnet');
const chipShield = requireEl<HTMLElement>('chip-shield');
const valShield = requireEl<HTMLElement>('val-shield');
const chipDash = requireEl<HTMLElement>('chip-dash');
const valDash = requireEl<HTMLElement>('val-dash');

const btnHatchMode = requireEl<HTMLButtonElement>('btn-hatch-mode');
const labelHatchMode = requireEl<HTMLElement>('label-hatch-mode');
const btnWallMode = requireEl<HTMLButtonElement>('btn-wall-mode');
const labelWallMode = requireEl<HTMLElement>('label-wall-mode');
const btnSound = requireEl<HTMLButtonElement>('btn-sound');
const labelSound = requireEl<HTMLElement>('label-sound');
const btnPause = requireEl<HTMLButtonElement>('btn-pause');
const btnRestart = requireEl<HTMLButtonElement>('btn-restart');

const overlay = requireEl<HTMLElement>('overlay');
const overlayBadge = requireEl<HTMLElement>('overlay-badge');
const overlayTitle = requireEl<HTMLElement>('overlay-title');
const overlayDesc = requireEl<HTMLElement>('overlay-desc');
const overlayStats = requireEl<HTMLElement>('overlay-stats');
const finalScore = requireEl<HTMLElement>('final-score');
const finalBest = requireEl<HTMLElement>('final-best');
const finalGen = requireEl<HTMLElement>('final-gen');
const finalSkill = requireEl<HTMLElement>('final-skill');
const btnOverlayAction = requireEl<HTMLButtonElement>('btn-overlay-action');
const btnTouchDash = requireEl<HTMLButtonElement>('btn-touch-dash');

const initialPrefs = loadPreferences();
const game = new SnakeGame();
const renderer = new SnakeRenderer(canvas, game.config.cols, game.config.rows);
const audio = new SoundEngine({ muted: initialPrefs.muted });

function computeBoardCssSize(): number {
  const containerWidth = canvasFrame.parentElement?.clientWidth ?? window.innerWidth;
  const maxWidth = Math.min(containerWidth - 28, window.innerWidth - 36, 520);
  const maxHeight = Math.max(240, window.innerHeight - 310);
  const maxAllowed = Math.min(maxWidth, maxHeight);
  return Math.max(220, Math.floor(maxAllowed / 20) * 20);
}

renderer.resize(computeBoardCssSize());
window.addEventListener('resize', () => {
  renderer.resize(computeBoardCssSize());
});

const pressedKeys = new Set<string>();
let tickAccumulatorMs = 0;
let lastFrameMs = performance.now();
let prevHighScore = game.getState().highScore;

function syncHud(state: GameState): void {
  hudScore.textContent = String(state.score);
  hudBest.textContent = String(state.highScore);
  cardBest.classList.toggle('new-record', state.score > 0 && state.score >= state.highScore && state.score > prevHighScore);

  hudGen.textContent = `Gen ${state.generation}`;

  const { skills } = state.snake;
  hudSkillLv.textContent = String(skills.level);
  hudSkillXp.textContent = `${skills.xp} / ${skills.nextLevelXp} XP`;
  const xpPct = Math.min(100, Math.round((skills.xp / Math.max(1, skills.nextLevelXp)) * 100));
  barSkillXp.style.width = `${xpPct}%`;

  const eggProgress = state.egg ? game.config.eggEatThreshold : state.snake.eatCount;
  hudEggCount.textContent = state.egg
    ? `Hatching (${state.egg.ticksRemaining})`
    : `${eggProgress} / ${game.config.eggEatThreshold} ★`;
  barEgg.style.width = `${Math.min(100, Math.round((eggProgress / game.config.eggEatThreshold) * 100))}%`;

  valMult.textContent = `${skills.scoreMultiplier.toFixed(2)}x`;
  chipMagnet.classList.toggle('active', skills.magnetRadius > 0);
  valMagnet.textContent = skills.magnetRadius > 0 ? `R=${skills.magnetRadius}` : 'Lv 2';

  chipShield.classList.toggle('active', skills.maxShieldCharges > 0);
  valShield.textContent =
    skills.maxShieldCharges > 0
      ? `${skills.shieldCharges}/${skills.maxShieldCharges}`
      : 'Lv 3';

  chipDash.classList.toggle('active', skills.dashUnlocked);
  chipDash.classList.toggle('dashing', state.dashing);
  canvasFrame.classList.toggle('dashing', state.dashing);
  valDash.textContent = skills.dashUnlocked ? `${skills.dashEnergy}%` : 'Lv 4';

  labelHatchMode.textContent =
    state.hatchMode === 'legacy_feast' ? 'Eat Old Snake' : 'Fresh Journey';
  labelWallMode.textContent = state.wrapWalls ? 'Wrap' : 'Solid';
  labelSound.textContent = audio.isMuted() ? '🔇 Muted' : '🔊 Sound';
  btnPause.textContent = state.status === 'PAUSED' ? 'Resume' : 'Pause';

  syncOverlay(state);
}

function syncOverlay(state: GameState): void {
  if (state.status === 'RUNNING') {
    overlay.classList.remove('visible');
    return;
  }

  overlay.classList.add('visible');
  overlayBadge.classList.toggle('gameover', state.status === 'GAME_OVER');

  if (state.status === 'READY') {
    overlayBadge.textContent = 'READY';
    overlayTitle.textContent = 'Collect Dragon Balls. Evolve. Rebirth.';
    overlayDesc.innerHTML =
      'Eat <strong>1★–7★ Dragon Balls</strong> to level up skills. Every <strong>10 eats</strong> lays an egg—when it hatches, the old snake dies and your new generation continues!';
    overlayStats.classList.add('hidden');
    btnOverlayAction.textContent = 'Start Game';
  } else if (state.status === 'PAUSED') {
    overlayBadge.textContent = 'PAUSED';
    overlayTitle.textContent = 'Training Paused';
    overlayDesc.textContent = 'Press Space, P, or click Resume to continue your generational run.';
    overlayStats.classList.add('hidden');
    btnOverlayAction.textContent = 'Resume';
  } else {
    overlayBadge.textContent = state.status === 'WON' ? 'VICTORY' : 'GAME OVER';
    overlayTitle.textContent =
      state.status === 'WON' ? 'Dragon Mastered the Board!' : 'Journey Ended';
    overlayDesc.textContent =
      state.score > prevHighScore
        ? 'New High Score achieved! Ready to hatch another lineage?'
        : 'Press R, Enter, or click Play Again to start a fresh Generation 1.';
    finalScore.textContent = String(state.score);
    finalBest.textContent = String(state.highScore);
    finalGen.textContent = `Gen ${state.generation}`;
    finalSkill.textContent = `Lv ${state.snake.skills.level}`;
    overlayStats.classList.remove('hidden');
    btnOverlayAction.textContent = 'Play Again';
  }
}

function restartGame(): void {
  prevHighScore = game.getState().highScore;
  game.reset();
  renderer.clearEffects();
  tickAccumulatorMs = 0;
  syncHud(game.getState());
}

function toggleHatchMode(): void {
  const next = game.getState().hatchMode === 'legacy_feast' ? 'fresh_journey' : 'legacy_feast';
  game.setHatchMode(next);
  savePreferences({ hatchMode: next });
  syncHud(game.getState());
}

function toggleWallMode(): void {
  const next = !game.getState().wrapWalls;
  game.setWrapWalls(next);
  savePreferences({ wrapWalls: next });
  syncHud(game.getState());
}

function toggleSound(): void {
  const nextMuted = !audio.isMuted();
  audio.setMuted(nextMuted);
  savePreferences({ muted: nextMuted });
  syncHud(game.getState());
}

btnHatchMode.addEventListener('click', toggleHatchMode);
btnWallMode.addEventListener('click', toggleWallMode);
btnSound.addEventListener('click', toggleSound);
btnPause.addEventListener('click', () => {
  if (game.getState().status === 'READY') {
    game.start();
  } else {
    game.togglePause();
  }
  syncHud(game.getState());
});
btnRestart.addEventListener('click', restartGame);

btnOverlayAction.addEventListener('click', () => {
  const status = game.getState().status;
  if (status === 'READY') {
    game.start();
  } else if (status === 'PAUSED') {
    game.togglePause();
  } else {
    restartGame();
    game.start();
  }
  syncHud(game.getState());
});

window.addEventListener('keydown', (ev) => {
  if (
    ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(ev.code)
  ) {
    ev.preventDefault();
  }

  if (ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
    game.setDashing(true);
    return;
  }

  if (ev.code === 'Space' || ev.code === 'KeyP') {
    const status = game.getState().status;
    if (status === 'READY') {
      game.start();
    } else if (status === 'RUNNING' || status === 'PAUSED') {
      game.togglePause();
    }
    syncHud(game.getState());
    return;
  }

  if (ev.code === 'KeyR' || (ev.code === 'Enter' && game.getState().status !== 'RUNNING')) {
    restartGame();
    game.start();
    syncHud(game.getState());
    return;
  }

  if (ev.code === 'KeyM') {
    toggleWallMode();
    return;
  }

  pressedKeys.add(ev.code);
  const dir = resolveDirectionFromKeys(pressedKeys, ev.code);
  if (dir) {
    game.queueDirection(dir);
    syncHud(game.getState());
  }
});

window.addEventListener('keyup', (ev) => {
  pressedKeys.delete(ev.code);
  if (ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
    game.setDashing(false);
  }
});

// Touch swipe gestures on the canvas.
let touchStart: { x: number; y: number } | null = null;
canvas.addEventListener(
  'touchstart',
  (ev) => {
    const touch = ev.touches[0];
    if (touch) {
      touchStart = { x: touch.clientX, y: touch.clientY };
    }
  },
  { passive: true },
);

canvas.addEventListener(
  'touchend',
  (ev) => {
    if (!touchStart) return;
    const touch = ev.changedTouches[0];
    if (touch) {
      const dir = resolveSwipeDirection(
        touch.clientX - touchStart.x,
        touch.clientY - touchStart.y,
      );
      if (dir) {
        game.queueDirection(dir);
        syncHud(game.getState());
      }
    }
    touchStart = null;
  },
  { passive: true },
);

// On-screen 8-way D-pad buttons.
document.querySelectorAll<HTMLButtonElement>('.dpad-btn[data-dir]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dir = btn.dataset.dir as Direction8 | undefined;
    if (dir) {
      game.queueDirection(dir);
      syncHud(game.getState());
    }
  });
});

btnTouchDash.addEventListener('pointerdown', () => game.setDashing(true));
btnTouchDash.addEventListener('pointerup', () => game.setDashing(false));
btnTouchDash.addEventListener('pointercancel', () => game.setDashing(false));

function frameLoop(nowMs: number): void {
  const dtMs = Math.min(100, Math.max(0, nowMs - lastFrameMs));
  lastFrameMs = nowMs;

  const currentState = game.getState();
  let tickMs = game.getTickMs();

  if (currentState.status === 'RUNNING') {
    tickAccumulatorMs += dtMs;
    while (tickAccumulatorMs >= tickMs) {
      tickAccumulatorMs -= tickMs;
      const events = game.step();
      if (events.length > 0) {
        renderer.handleEvents(events);
        audio.handleEvents(events);
        syncHud(game.getState());
      } else if (game.getState().dashing) {
        syncHud(game.getState());
      }
      if (game.getState().status !== 'RUNNING') {
        tickAccumulatorMs = 0;
        break;
      }
      tickMs = game.getTickMs();
    }
  } else {
    tickAccumulatorMs = 0;
  }

  renderer.updateEffects(dtMs / 1000);
  const renderState = game.getState();
  const alpha = renderState.status === 'RUNNING' ? tickAccumulatorMs / Math.max(1, tickMs) : 1;
  renderer.render(renderState, alpha, nowMs);

  requestAnimationFrame(frameLoop);
}

syncHud(game.getState());
requestAnimationFrame(frameLoop);
