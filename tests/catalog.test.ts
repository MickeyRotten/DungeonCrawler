import { describe, expect, test } from 'vitest';
import { ENEMIES, SPRITES } from '../src/game/content';
import { BLOCKS, THINGS, blockTiles, distinctTurns, readBlock, turnOpen } from '../src/world/catalog';
import { formatLevel, parseLevel } from '../src/world/level';
import firstLevel from '../src/levels/01-first-descent.txt?raw';

describe('the shared list of blocks and things', () => {
  test('every block, turned every way, is read back as itself', () => {
    for (const piece of BLOCKS) {
      for (let t = 0; t < distinctTurns(piece); t++) {
        expect(readBlock(blockTiles(piece, t))).toEqual({ piece, turns: t });
      }
    }
  });

  test('turning a quarter four times comes back round; a corner turns north-east to south-east', () => {
    for (const piece of BLOCKS) expect(turnOpen(piece.open, 4)).toBe(piece.open);
    expect(turnOpen(1 | 2, 1)).toBe(2 | 4);
  });

  test('tiles that are no proper block are not read as one', () => {
    expect(readBlock([true, false, false, false, true, false, false, false, false])).toBeNull();
  });

  test('things have different letters, and every enemy has stats and a picture', () => {
    expect(new Set(THINGS.map((t) => t.char)).size).toBe(THINGS.length);
    for (const kind of Object.keys(ENEMIES)) {
      expect(THINGS.some((t) => t.kind === kind)).toBe(true);
      expect(SPRITES[kind as keyof typeof SPRITES]).toBeDefined();
    }
  });

  test('a level written back out reads the same', () => {
    const a = parseLevel(firstLevel);
    const rows = Array.from({ length: a.height }, (_, z) =>
      Array.from({ length: a.width }, (_, x) => {
        const e = a.entities.find((q) => q.x === x && q.z === z);
        if (e) return THINGS.find((t) => t.kind === e.kind)!.char;
        return a.floor[z * a.width + x] ? '.' : '#';
      }).join(''),
    );
    const b = parseLevel(formatLevel(a.name, a.facing, rows, a.notes));
    expect(b).toEqual(a);
  });
});
