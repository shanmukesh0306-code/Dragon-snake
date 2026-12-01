import { describe, expect, it } from 'vitest';
import {
  resolveDirectionFromKeys,
  resolvePlayerDirectionFromKeys,
  resolveSwipeDirection,
} from '../src/input.ts';

describe('5.3 8-way input resolution helpers', () => {
  it('resolves direct cardinal, direct diagonal, and chorded keyboard inputs', () => {
    expect(resolveDirectionFromKeys(new Set(['KeyW']), 'KeyW')).toBe('UP');
    expect(resolveDirectionFromKeys(new Set(['KeyQ']), 'KeyQ')).toBe('UP_LEFT');
    expect(resolveDirectionFromKeys(new Set(['KeyE']), 'KeyE')).toBe('UP_RIGHT');
    expect(resolveDirectionFromKeys(new Set(['KeyZ']), 'KeyZ')).toBe('DOWN_LEFT');
    expect(resolveDirectionFromKeys(new Set(['KeyC']), 'KeyC')).toBe('DOWN_RIGHT');

    expect(resolveDirectionFromKeys(new Set(['ArrowUp', 'ArrowRight']), 'ArrowRight')).toBe(
      'UP_RIGHT',
    );
    expect(resolveDirectionFromKeys(new Set(['KeyS', 'KeyA']), 'KeyA')).toBe('DOWN_LEFT');
    expect(resolveDirectionFromKeys(new Set(['ArrowUp', 'ArrowDown']))).toBeNull();
  });

  it('splits P1 (WASD+QEZC) and P2 (Arrows+Numpad) cleanly without cross-talk in 2P mode', () => {
    expect(resolvePlayerDirectionFromKeys(1, new Set(['KeyW', 'KeyD']), 'KeyD')).toBe('UP_RIGHT');
    expect(resolvePlayerDirectionFromKeys(1, new Set(['ArrowUp']), 'ArrowUp')).toBeNull();

    expect(resolvePlayerDirectionFromKeys(2, new Set(['ArrowUp', 'ArrowLeft']), 'ArrowLeft')).toBe(
      'UP_LEFT',
    );
    expect(resolvePlayerDirectionFromKeys(2, new Set(['Numpad9']), 'Numpad9')).toBe('UP_RIGHT');
    expect(resolvePlayerDirectionFromKeys(2, new Set(['KeyW']), 'KeyW')).toBeNull();
  });

  it('quantizes touch swipe deltas into 8 sectors', () => {
    expect(resolveSwipeDirection(10, 5)).toBeNull();
    expect(resolveSwipeDirection(60, 0)).toBe('RIGHT');
    expect(resolveSwipeDirection(50, -50)).toBe('UP_RIGHT');
    expect(resolveSwipeDirection(0, -60)).toBe('UP');
    expect(resolveSwipeDirection(-50, -50)).toBe('UP_LEFT');
    expect(resolveSwipeDirection(-60, 0)).toBe('LEFT');
    expect(resolveSwipeDirection(-50, 50)).toBe('DOWN_LEFT');
    expect(resolveSwipeDirection(0, 60)).toBe('DOWN');
    expect(resolveSwipeDirection(50, 50)).toBe('DOWN_RIGHT');
  });
});
