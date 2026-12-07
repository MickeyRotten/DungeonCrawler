import { describe, expect, test } from 'vitest';
import { E, N, S, W, isFloorLocal, rotate, rotations, shapeOf } from '../src/puzzle/blocks';

describe('blocks', () => {
  test('rotating clockwise turns north into east', () => {
    expect(rotate(N)).toBe(E);
    expect(rotate(N | E)).toBe(E | S);
    expect(rotate(W)).toBe(N);
    expect(rotate(N | E, 4)).toBe(N | E);
  });

  test('distinct rotations per shape', () => {
    expect(rotations(N | S)).toHaveLength(2);
    expect(rotations(N | E)).toHaveLength(4);
    expect(rotations(N | E | S)).toHaveLength(4);
    expect(rotations(N | E | S | W)).toHaveLength(1);
  });

  test('shapes', () => {
    expect(shapeOf(E | W)).toBe('straight');
    expect(shapeOf(S | W)).toBe('turn');
    expect(shapeOf(N | S | W)).toBe('tee');
    expect(shapeOf(N | E | S | W)).toBe('cross');
    expect(shapeOf(N)).toBe('other');
  });

  test('floor tiles inside a block', () => {
    const turn = N | E;
    expect(isFloorLocal(turn, 1, 1)).toBe(true);
    expect(isFloorLocal(turn, 1, 0)).toBe(true);
    expect(isFloorLocal(turn, 2, 1)).toBe(true);
    expect(isFloorLocal(turn, 1, 2)).toBe(false);
    expect(isFloorLocal(turn, 0, 0)).toBe(false);
  });
});
