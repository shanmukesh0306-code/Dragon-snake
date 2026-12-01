import type { Direction8 } from './types.ts';

const DIRECT_DIAGONAL_KEYS: Record<string, Direction8> = {
  KeyQ: 'UP_LEFT',
  Numpad7: 'UP_LEFT',
  KeyE: 'UP_RIGHT',
  Numpad9: 'UP_RIGHT',
  KeyZ: 'DOWN_LEFT',
  Numpad1: 'DOWN_LEFT',
  KeyC: 'DOWN_RIGHT',
  Numpad3: 'DOWN_RIGHT',
};

const DIRECT_CARDINAL_KEYS: Record<string, Direction8> = {
  ArrowUp: 'UP',
  KeyW: 'UP',
  Numpad8: 'UP',
  ArrowDown: 'DOWN',
  KeyS: 'DOWN',
  Numpad2: 'DOWN',
  ArrowLeft: 'LEFT',
  KeyA: 'LEFT',
  Numpad4: 'LEFT',
  ArrowRight: 'RIGHT',
  KeyD: 'RIGHT',
  Numpad6: 'RIGHT',
};

/** Resolves an 8-way direction from currently held keyboard codes (supporting chords). */
export function resolveDirectionFromKeys(
  pressedKeys: ReadonlySet<string>,
  latestCode?: string,
): Direction8 | null {
  if (latestCode && DIRECT_DIAGONAL_KEYS[latestCode]) {
    return DIRECT_DIAGONAL_KEYS[latestCode];
  }

  const up =
    pressedKeys.has('ArrowUp') || pressedKeys.has('KeyW') || pressedKeys.has('Numpad8');
  const down =
    pressedKeys.has('ArrowDown') || pressedKeys.has('KeyS') || pressedKeys.has('Numpad2');
  const left =
    pressedKeys.has('ArrowLeft') || pressedKeys.has('KeyA') || pressedKeys.has('Numpad4');
  const right =
    pressedKeys.has('ArrowRight') || pressedKeys.has('KeyD') || pressedKeys.has('Numpad6');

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

  if (latestCode && DIRECT_CARDINAL_KEYS[latestCode]) {
    return DIRECT_CARDINAL_KEYS[latestCode];
  }

  return null;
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
