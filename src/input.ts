import type { Direction8 } from './types.ts';

const P1_DIAGONALS: Record<string, Direction8> = {
  KeyQ: 'UP_LEFT',
  KeyE: 'UP_RIGHT',
  KeyZ: 'DOWN_LEFT',
  KeyC: 'DOWN_RIGHT',
};

const P2_DIAGONALS: Record<string, Direction8> = {
  Numpad7: 'UP_LEFT',
  Numpad9: 'UP_RIGHT',
  Numpad1: 'DOWN_LEFT',
  Numpad3: 'DOWN_RIGHT',
};

const ALL_DIAGONALS: Record<string, Direction8> = {
  ...P1_DIAGONALS,
  ...P2_DIAGONALS,
};

function resolveFromAxis(
  up: boolean,
  down: boolean,
  left: boolean,
  right: boolean,
): Direction8 | null {
  const vx = (right ? 1 : 0) - (left ? 1 : 0);
  const vy = (down ? 1 : 0) - (up ? 1 : 0);

  if (vx === -1 && vy === -1) return 'UP_LEFT';
  if (vx === 1 && vy === -1) return 'UP_RIGHT';
  if (vx === -1 && vy === 1) return 'DOWN_LEFT';
  if (vx === 1 && vy === 1) return 'DOWN_RIGHT';
  if (vx === 0 && vy === -1) return 'UP';
  if (vx === 0 && vy === 1) return 'DOWN';
  if (vx === -1 && vy === 0) return 'LEFT';
  if (vx === 1 && vy === 0) return 'RIGHT';
  return null;
}

/** Resolves an 8-way direction for single-player mode (all directional keys steer P1). */
export function resolveDirectionFromKeys(
  pressedKeys: ReadonlySet<string>,
  latestCode?: string,
): Direction8 | null {
  if (latestCode && ALL_DIAGONALS[latestCode]) {
    return ALL_DIAGONALS[latestCode];
  }

  const up =
    pressedKeys.has('ArrowUp') || pressedKeys.has('KeyW') || pressedKeys.has('Numpad8');
  const down =
    pressedKeys.has('ArrowDown') || pressedKeys.has('KeyS') || pressedKeys.has('Numpad2');
  const left =
    pressedKeys.has('ArrowLeft') || pressedKeys.has('KeyA') || pressedKeys.has('Numpad4');
  const right =
    pressedKeys.has('ArrowRight') || pressedKeys.has('KeyD') || pressedKeys.has('Numpad6');

  return resolveFromAxis(up, down, left, right);
}

/**
 * Resolves an independent 8-way direction in 2P Local mode:
 * - Player 1: WASD + Q/E/Z/C
 * - Player 2: Arrow keys (with chords) + Numpad 1-9
 */
export function resolvePlayerDirectionFromKeys(
  player: 1 | 2,
  pressedKeys: ReadonlySet<string>,
  latestCode?: string,
): Direction8 | null {
  if (player === 1) {
    if (latestCode && P1_DIAGONALS[latestCode]) {
      return P1_DIAGONALS[latestCode];
    }
    const isP1Key =
      !latestCode ||
      ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyZ', 'KeyC'].includes(latestCode);
    if (!isP1Key) {
      return null;
    }
    return resolveFromAxis(
      pressedKeys.has('KeyW'),
      pressedKeys.has('KeyS'),
      pressedKeys.has('KeyA'),
      pressedKeys.has('KeyD'),
    );
  }

  if (latestCode && P2_DIAGONALS[latestCode]) {
    return P2_DIAGONALS[latestCode];
  }
  const isP2Key =
    !latestCode ||
    [
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Numpad8',
      'Numpad2',
      'Numpad4',
      'Numpad6',
      'Numpad7',
      'Numpad9',
      'Numpad1',
      'Numpad3',
    ].includes(latestCode);
  if (!isP2Key) {
    return null;
  }
  return resolveFromAxis(
    pressedKeys.has('ArrowUp') || pressedKeys.has('Numpad8'),
    pressedKeys.has('ArrowDown') || pressedKeys.has('Numpad2'),
    pressedKeys.has('ArrowLeft') || pressedKeys.has('Numpad4'),
    pressedKeys.has('ArrowRight') || pressedKeys.has('Numpad6'),
  );
}

/** Quantizes a touch swipe delta (dx, dy) into one of the 8 directions. */
export function resolveSwipeDirection(
  dx: number,
  dy: number,
  minDistance = 24,
): Direction8 | null {
  if (Math.hypot(dx, dy) < minDistance) {
    return null;
  }

  const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const sector = Math.round(angleDeg / 45);
  switch (sector) {
    case 0:
      return 'RIGHT';
    case 1:
      return 'DOWN_RIGHT';
    case 2:
      return 'DOWN';
    case 3:
      return 'DOWN_LEFT';
    case 4:
    case -4:
      return 'LEFT';
    case -3:
      return 'UP_LEFT';
    case -2:
      return 'UP';
    case -1:
      return 'UP_RIGHT';
    default:
      return null;
  }
}
