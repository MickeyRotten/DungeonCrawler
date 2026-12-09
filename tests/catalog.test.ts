import { describe, expect, test } from 'vitest';
import { ENEMIES, SPRITES } from '../src/game/content';
import { BLOCK_DATA } from '../src/data/data';
import { BLOCKS, THINGS, blockDefProblems, blockTiles, distinctTurns, readBlock, rowsToTiles, tilesToRows, turnTiles } from '../src/world/catalog';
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
    for (const piece of BLOCKS) expect(turnTiles(piece.tiles, 4)).toEqual(piece.tiles);
    expect(tilesToRows(turnTiles(rowsToTiles(['#.#', '#..', '###']), 1))).toEqual(['###', '#..', '#.#']);
    expect(distinctTurns(BLOCKS.find((b) => b.id === 'straight')!)).toBe(2);
    expect(distinctTurns(BLOCKS.find((b) => b.id === 'room')!)).toBe(1);
  });

  test('every block in blocks.json is fine, and two blocks of one shape are caught', () => {
    for (const id of Object.keys(BLOCK_DATA)) expect(blockDefProblems(id, BLOCK_DATA), id).toEqual([]);
    const twin = { ...BLOCK_DATA, twin: { name: 'Twin', rows: ['#.#', '#..', '###'] } };
    expect(blockDefProblems('twin', twin).join(' ')).toMatch(/same shape as Corner, turned/);
    expect(blockDefProblems('twin', { twin: { name: '', rows: ['##', '###', '###'] } })).toEqual(['It needs a name.', 'It must be three rows of three tiles.']);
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
    const b = parseLevel(formatLevel(a.name, a.facing, rows, a.notes, a.exits, a.tileset, a.climbs, { ambient: a.ambient, visibility: a.visibility, lights: a.lights }));
    expect(b).toEqual(a);
  });
});
