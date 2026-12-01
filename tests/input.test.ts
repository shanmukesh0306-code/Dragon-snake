import { describe, expect, it } from 'vitest';
import { resolveDirectionFromKeys, resolveSwipeDirection } from '../src/input.ts';

describe('5.3 8-way input resolution helpers', () => {
  it('resolves direct cardinal, direct diagonal, and chorded keyboard inputs', () => {
    expect(resolveDirectionFromKeys(new Set(['KeyW']), 'KeyW')).toBe('UP');
    expect(resolveDirectionFromKeys(new Set(['KeyQ']), 'KeyQ')).toBe('UP_LEFT');
    expect(resolveDirectionFromKeys(new Set(['KeyE']), 'KeyE')).toBe('UP_RIGHT');
    expect(resolveDirectionFromKeys(new Set(['KeyZ']), 'KeyZ')).toBe('DOWN_LEFT');
    expect(resolveDirectionFromKeys(new Set(['KeyC']), 'KeyC')).toBe('DOWN_RIGHT');

    // Simultaneous chorded Arrow/WASD keys resolve to diagonals.
    expect(resolveDirectionFromKeys(new Set(['ArrowUp', 'ArrowRight']), 'ArrowRight')).toBe(
      'UP_RIGHT',
    );
    expect(resolveDirectionFromKeys(new Set(['KeyS', 'KeyA']), 'KeyA')).toBe('DOWN_LEFT');
    expect(resolveDirectionFromKeys(new Set(['ArrowUp', 'ArrowDown']))).toBeNull();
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
