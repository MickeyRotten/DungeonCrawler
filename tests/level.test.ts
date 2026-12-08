import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { distances, isFloor, parseLevel } from '../src/world/level';

const text = readFileSync(join(import.meta.dirname, '../src/levels/01-first-descent.txt'), 'utf8');
const level = parseLevel(text);

describe('the first level', () => {
  const p = level.entities.find((e) => e.kind === 'player')!;
  const dist = distances(level, p.x, p.z);

  test('is walled in all round', () => {
    for (let x = 0; x < level.width; x++) {
      expect(isFloor(level, x, 0)).toBe(false);
      expect(isFloor(level, x, level.height - 1)).toBe(false);
    }
    for (let z = 0; z < level.height; z++) {
      expect(isFloor(level, 0, z)).toBe(false);
      expect(isFloor(level, level.width - 1, z)).toBe(false);
    }
  });

  test('every floor tile, and so every chest, enemy and the stairs, can be reached', () => {
    level.floor.forEach((f, i) => {
      if (f) expect(dist[i]).toBeGreaterThanOrEqual(0);
    });
  });

  test('is a maze: corridors one tile wide, with dead ends', () => {
    let deadEnds = 0;
    for (let z = 0; z < level.height - 1; z++) {
      for (let x = 0; x < level.width - 1; x++) {
        // No 2 × 2 open squares: there are no rooms, only corridors.
        const open = [isFloor(level, x, z), isFloor(level, x + 1, z), isFloor(level, x, z + 1), isFloor(level, x + 1, z + 1)];
        expect(open.every(Boolean)).toBe(false);
        if (isFloor(level, x, z)) {
          const exits = [[0, -1], [1, 0], [0, 1], [-1, 0]].filter(([dx, dz]) => isFloor(level, x + dx, z + dz)).length;
          if (exits === 1) deadEnds++;
        }
      }
    }
    expect(deadEnds).toBeGreaterThan(4);
  });

  test('Varena blocks the only way out of the start, and the player faces her', () => {
    const v = level.entities.find((e) => e.kind === 'varena')!;
    const exits = [[0, -1], [1, 0], [0, 1], [-1, 0]].filter(([dx, dz]) => isFloor(level, p.x + dx, p.z + dz));
    expect(exits).toEqual([[v.x - p.x, v.z - p.z]]);
    const DX = [0, 1, 0, -1];
    const DZ = [-1, 0, 1, 0];
    expect([DX[level.facing], DZ[level.facing]]).toEqual([v.x - p.x, v.z - p.z]);
  });

  test('the stairs are a long walk away', () => {
    const st = level.entities.find((e) => e.kind === 'stairs')!;
    expect(dist[st.z * level.width + st.x]).toBeGreaterThan(30);
  });
});

describe('the level parser', () => {
  const map = (rows: string[]) => `name: T\nmap:\n${rows.join('\n')}`;
  test('reads a small map', () => {
    const l = parseLevel(`name: Tiny\nfacing: W\nmap:\n#####\n#@.>#\n#####`);
    expect(l).toMatchObject({ name: 'Tiny', facing: 3, width: 5, height: 3 });
    expect(l.entities.map((e) => e.kind)).toEqual(['player', 'stairs']);
    expect(isFloor(l, 2, 1)).toBe(true);
    expect(isFloor(l, 9, 9)).toBe(false); // outside the map is wall
  });
  test('rejects broken maps', () => {
    expect(() => parseLevel(map(['####', '#..#', '####']))).toThrow(/player/);
    expect(() => parseLevel(map(['#####', '#@>>#', '#####']))).toThrow(/stairs/);
    expect(() => parseLevel(map(['#####', '#@>#', '#####']))).toThrow(/characters long/);
    expect(() => parseLevel(map(['#####', '#@>x#', '#####']))).toThrow(/unknown character/);
    expect(() => parseLevel(`facing: Q\nmap:\n#@>#`)).toThrow(/facing/);
  });
});
