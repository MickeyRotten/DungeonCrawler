import { describe, expect, test } from 'vitest';
import { E, N, S, W } from '../src/puzzle/blocks';
import { type BoardState, allPushes, applyPush, isFloor } from '../src/puzzle/board';

const X = N | E | S | W;
const H = E | W;

/** A 3 × 3 board of crossroads with a straight in the middle row's west end. */
function board(): BoardState {
  const blocks = [X, X, X, H, X, X, X, X, X];
  return {
    size: 3,
    blocks,
    spare: N | S,
    pushesLeft: 2,
    entities: [
      { id: 0, kind: 'player', x: 4, z: 4 }, // centre of block (1,1)
      { id: 1, kind: 'goblin', x: 8, z: 4 }, // east edge of block (2,1)
      { id: 2, kind: 'stairs', x: 1, z: 1 },
    ],
  };
}

describe('pushing', () => {
  test('a 3 × 3 board has 4 push slots', () => {
    expect(allPushes(3)).toHaveLength(4);
    expect(allPushes(7)).toHaveLength(12);
  });

  test('pushing a row from the west shifts it east and the far block becomes the spare', () => {
    const s = board();
    const next = applyPush(s, { axis: 'row', index: 1, fromStart: true })!;
    expect(next.blocks.slice(3, 6)).toEqual([N | S, H, X]);
    expect(next.spare).toBe(X);
    expect(next.pushesLeft).toBe(1);
    expect(s.blocks[3]).toBe(H); // original untouched
  });

  test('entities on the line ride along', () => {
    const next = applyPush(board(), { axis: 'row', index: 1, fromStart: true })!;
    const player = next.entities.find((e) => e.kind === 'player')!;
    expect([player.x, player.z]).toEqual([7, 4]);
  });

  test('an entity pushed off the edge wraps to the new block, centred if its spot is wall', () => {
    const next = applyPush(board(), { axis: 'row', index: 1, fromStart: true })!;
    const goblin = next.entities.find((e) => e.kind === 'goblin')!;
    // The goblin stood on the east edge; the incoming N|S block has a wall there.
    expect([goblin.x, goblin.z]).toEqual([1, 4]);
    expect(isFloor(next, goblin.x, goblin.z)).toBe(true);
  });

  test('entities off the line stay put', () => {
    const next = applyPush(board(), { axis: 'col', index: 1, fromStart: true })!;
    const stairs = next.entities.find((e) => e.kind === 'stairs')!;
    expect([stairs.x, stairs.z]).toEqual([1, 1]);
  });

  test('no push without pushes left, and fixed lines never slide', () => {
    expect(applyPush({ ...board(), pushesLeft: 0 }, { axis: 'row', index: 1, fromStart: true })).toBeNull();
    expect(applyPush(board(), { axis: 'row', index: 0, fromStart: true })).toBeNull();
  });

  test('tiles off the board are wall', () => {
    expect(isFloor(board(), -1, 4)).toBe(false);
    expect(isFloor(board(), 9, 4)).toBe(false);
  });
});
