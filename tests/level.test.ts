import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { makeBlocks } from '../src/world/catalog';
import { blockErrors, distances, formatLevel, isFloor, parseLevel, stairsFoot, stairsWay } from '../src/world/level';

const text = readFileSync(join(import.meta.dirname, '../src/levels/01-first-descent.txt'), 'utf8');
const level = parseLevel(text);

describe('the first level', () => {
  const p = level.entities.find((e) => e.kind === 'player')!;
  const dist = distances(level, p.x, p.z);

  test('is built of 3 x 3 blocks that join up', () => {
    expect(blockErrors(level)).toEqual([]);
  });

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

  test('is a maze: corridors one tile wide, a few 3 x 3 rooms, and dead ends', () => {
    /** Every tile of the w × h area at x, z is floor. */
    const allOpen = (x: number, z: number, w: number, h: number) => {
      for (let dz = 0; dz < h; dz++) for (let dx = 0; dx < w; dx++) if (!isFloor(level, x + dx, z + dz)) return false;
      return true;
    };
    const rooms: [number, number][] = [];
    for (let z = 0; z < level.height - 2; z++) for (let x = 0; x < level.width - 2; x++) if (allOpen(x, z, 3, 3)) rooms.push([x, z]);
    expect(rooms.length).toBeGreaterThanOrEqual(1);
    let deadEnds = 0;
    for (let z = 0; z < level.height - 1; z++) {
      for (let x = 0; x < level.width - 1; x++) {
        // Open 2 × 2 squares only inside the rooms: everywhere else it's one-tile corridors.
        if (allOpen(x, z, 2, 2)) {
          expect(rooms.some(([rx, rz]) => x >= rx && x + 1 <= rx + 2 && z >= rz && z + 1 <= rz + 2)).toBe(true);
        }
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
  test('checks the 3 x 3 block rules', () => {
    const blocks = (rows: string[]) => blockErrors(parseLevel(map(rows)));
    // Two corridor blocks joined east-west, then a room between two corridors.
    expect(blocks(['######', '#@..>#', '######'])).toEqual([]);
    expect(blocks(['#########', '#########', '#########', '###...###', '#@.....>#', '###...###', '#########', '#########', '#########'])).toEqual([]);
    expect(blocks(['#######', '#@..>#.', '#######'])[0]).toMatch(/whole number of 3 × 3 blocks/);
    expect(blocks(['######', '#@.#>#', '######'])[0]).toMatch(/east side runs into a wall/);
    expect(blocks(['.#####', '#@..>#', '######'])[0]).toMatch(/isn't one of the blocks/);
    expect(blocks(['#.####', '#@..>#', '######'])[0]).toMatch(/north side opens off the map/);
    expect(blocks(['...', '.@>', '...'])[0]).toMatch(/touches the edge of the map/);
  });

  test('a block made on the Blocks page can be used, and its doorways must meet floor', () => {
    // A wide room: floor all along the top. Its sides aren't doorways, so it may face wall.
    const blocks = makeBlocks({
      solid: { name: 'Solid', rows: ['###', '###', '###'] },
      end: { name: 'Dead end', rows: ['###', '#.#', '#.#'] },
      hall: { name: 'Hall', rows: ['###', '...', '#.#'] },
      wide: { name: 'Wide', rows: ['###', '...', '...'] },
    });
    const check = (rows: string[]) => blockErrors(parseLevel(map(rows)), blocks);
    const rock = Array(3).fill('#########');
    expect(check([...rock, '#########', '#@....###', '###...###', ...rock])).toEqual([]);
    expect(check(['###', '.@.', '#.#']).join(' ')).toMatch(/west side opens off the map/);
    expect(check(['######', '#@.###', '#.####'])[0]).toMatch(/isn't one of the blocks/);
  });

  test('reads and writes which way stairs up climb, and works it out when not said', () => {
    const l = parseLevel(`climb: 3,2 W\nmap:\n#####\n#..<#\n#####`);
    expect(l.climbs).toEqual([{ x: 2, z: 1, dir: 3 }]);
    expect(stairsWay(l, 2, 1)).toBe(3);
    expect(stairsFoot(l, 2, 1)).toEqual({ x: 3, z: 1 });
    // Without the line: away from the open side, so the foot is the open tile.
    const auto = parseLevel(map(['#####', '#..<#', '#####']));
    expect(stairsWay(auto, 3, 1)).toBe(1);
    expect(stairsFoot(auto, 3, 1)).toEqual({ x: 2, z: 1 });
    expect(formatLevel('T', 2, ['#..<#'], [], [], '', l.climbs)).toContain('climb: 3,2 W\n');
    expect(() => parseLevel(`climb: 3,2 up\nmap:\n#<#`)).toThrow(/climb must look like/);
  });

  test('reads and writes the tileset line', () => {
    const l = parseLevel(`name: T\ntileset: crypt\nmap:\n#@>#`);
    expect(l.tileset).toBe('crypt');
    expect(parseLevel(map(['#@>#'])).tileset).toBe('');
    expect(formatLevel('T', 2, ['#@>#'], [], [], 'crypt')).toContain('tileset: crypt\n');
    expect(formatLevel('T', 2, ['#@>#'])).not.toContain('tileset');
  });

  test('reads stairs up and down, and where linked stairs lead', () => {
    const l = parseLevel(`name: Two\nexit: 3,2 to 02-next.txt 5,6\nmap:\n#####\n#.><#\n#####`);
    expect(l.entities.map((e) => e.kind)).toEqual(['stairs', 'upstairs']); // no player start: fine on a lower floor
    expect(l.exits).toEqual([{ x: 2, z: 1, to: '02-next.txt', tx: 4, tz: 5 }]);
    expect(formatLevel(l.name, l.facing, ['#####', '#.><#', '#####'], [], l.exits)).toContain('exit: 3,2 to 02-next.txt 5,6');
  });

  test('rejects broken maps', () => {
    expect(() => parseLevel(map(['#####', '#@@>#', '#####']))).toThrow(/only one player/);
    expect(() => parseLevel(`exit: 3 to 02.txt 1,1\nmap:\n#@>#`)).toThrow(/exit must look like/);
    expect(() => parseLevel(map(['#####', '#@>#', '#####']))).toThrow(/characters long/);
    expect(() => parseLevel(map(['#####', '#@>x#', '#####']))).toThrow(/unknown character/);
    expect(() => parseLevel(`facing: Q\nmap:\n#@>#`)).toThrow(/facing/);
  });
});
