// The dungeon is a plain grid of tiles, written in text files so levels can be read and
// edited by eye:
//
//   name: The First Descent
//   facing: E            (optional: the way the player starts facing, N E S or W; default S)
//   map:
//   #########
//   #@V.....#
//   ...
//
// Characters: # wall, . floor, @ player start, > stairs, G goblin, S slime, C chest, V Varena.
// Every map line must be the same length. Anything outside the map counts as wall.

export type Dir = 0 | 1 | 2 | 3; // N E S W
export const DX = [0, 1, 0, -1] as const;
export const DZ = [-1, 0, 1, 0] as const;

export type EntityKind = 'player' | 'stairs' | 'goblin' | 'slime' | 'chest' | 'varena';

export interface Entity {
  id: number;
  kind: EntityKind;
  x: number;
  z: number;
}

export interface Level {
  name: string;
  /** The way the player faces at the start. */
  facing: Dir;
  width: number;
  height: number;
  /** One flag per tile, row by row: true where it is floor. */
  floor: boolean[];
  /** Everything that starts on the map, the player and the stairs included. */
  entities: Entity[];
}

const ENTITY_CHARS: Record<string, EntityKind> = {
  '@': 'player',
  '>': 'stairs',
  G: 'goblin',
  S: 'slime',
  C: 'chest',
  V: 'varena',
};
const DIR_LETTERS = 'NESW';

/** True if the tile is floor. Anything outside the map is wall. */
export function isFloor(level: Pick<Level, 'width' | 'height' | 'floor'>, x: number, z: number): boolean {
  return x >= 0 && z >= 0 && x < level.width && z < level.height && level.floor[z * level.width + x];
}

export function parseLevel(text: string): Level {
  let name = 'Untitled';
  let facing: Dir = 2;
  let inMap = false;
  const rows: string[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    if (line === '' || line.startsWith(';')) continue;
    const kv = inMap ? null : /^(\w+):\s*(.*)$/.exec(line);
    if (kv) {
      const [, key, value] = kv;
      if (key === 'name') name = value;
      else if (key === 'facing') {
        const d = DIR_LETTERS.indexOf(value.trim().toUpperCase());
        if (d < 0 || value.trim().length !== 1) throw new Error('facing must be N, E, S or W');
        facing = d as Dir;
      } else if (key === 'map') inMap = true;
      else throw new Error(`Unknown level key "${key}"`);
      continue;
    }
    if (!inMap) throw new Error(`Unexpected line before map: "${line}"`);
    rows.push(line);
  }
  if (rows.length === 0) throw new Error('level has no map');
  const width = rows[0].length;
  rows.forEach((r, i) => {
    if (r.length !== width) throw new Error(`map line ${i + 1} must be ${width} characters long`);
  });

  const floor: boolean[] = [];
  const entities: Entity[] = [];
  rows.forEach((row, z) => {
    [...row].forEach((ch, x) => {
      if (ch !== '#' && ch !== '.' && !(ch in ENTITY_CHARS)) {
        throw new Error(`map line ${z + 1}: unknown character "${ch}"`);
      }
      floor.push(ch !== '#');
      const kind = ENTITY_CHARS[ch];
      if (kind) entities.push({ id: entities.length, kind, x, z });
    });
  });
  for (const kind of ['player', 'stairs'] as const) {
    if (entities.filter((e) => e.kind === kind).length !== 1) throw new Error(`level needs exactly one ${kind}`);
  }
  return { name, facing, width, height: rows.length, floor, entities };
}

/**
 * Walking distance from a tile to every floor tile, ignoring entities (-1 where it can't
 * be reached). Enemies use it to find their way to the player.
 */
export function distances(level: Pick<Level, 'width' | 'height' | 'floor'>, x: number, z: number): Int32Array {
  const dist = new Int32Array(level.width * level.height).fill(-1);
  if (!isFloor(level, x, z)) return dist;
  const queue = [z * level.width + x];
  dist[queue[0]] = 0;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const cx = i % level.width;
    const cz = Math.floor(i / level.width);
    for (let d = 0; d < 4; d++) {
      const nx = cx + DX[d];
      const nz = cz + DZ[d];
      const j = nz * level.width + nx;
      if (isFloor(level, nx, nz) && dist[j] < 0) {
        dist[j] = dist[i] + 1;
        queue.push(j);
      }
    }
  }
  return dist;
}
