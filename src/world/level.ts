// The dungeon is a plain grid of tiles, written in text files so levels can be read and
// edited by eye:
//
//   name: The First Descent
//   facing: E            (optional: the way the player starts facing, N E S or W; default S)
//   exit: 5,8 to 02-the-depths.txt 11,2
//                        (optional, any number: the stairs at 5 across, 8 down lead to the
//                         tile 11 across, 2 down on that floor. Counted from 1, top left.)
//   map:
//   #########
//   #@V.....#
//   ...
//
// Characters: # wall, . floor, @ player start (only on the floor the game starts on),
// > stairs down, < stairs up, C chest, and a letter for each enemy
// and person in src/data/ (G goblin, S slime, V Varena, ...). See THINGS in src/world/catalog.ts.
// Every map line must be the same length. Anything outside the map counts as wall.
// Stairs with no exit line lead out of the dungeon: taking them ends the game.
//
// Real levels are drawn in 3 × 3 blocks (see blockErrors), which keeps them easy to build
// by hand. Small test maps in the tests don't need to be.

/** Tiles per block side. */
export const BLOCK = 3;

export type Dir = 0 | 1 | 2 | 3; // N E S W
export const DX = [0, 1, 0, -1] as const;
export const DZ = [-1, 0, 1, 0] as const;

import { THINGS, thingByChar, type EntityKind, type Thing } from './catalog';
export type { EntityKind } from './catalog';

export interface Entity {
  id: number;
  kind: EntityKind;
  x: number;
  z: number;
}

/** A staircase that leads to a tile on another floor (or another spot on this one). */
export interface Exit {
  /** The stairs on this floor (tiles counted from 0). */
  x: number;
  z: number;
  /** The level file it leads to, like 02-the-depths.txt. */
  to: string;
  /** Where on that floor the player arrives (from 0): the stairs leading back. */
  tx: number;
  tz: number;
}

/** Stairs, up or down. */
export const isExitKind = (kind: string) => kind === 'stairs' || kind === 'upstairs';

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
  /** The file's note lines (starting with ;), kept so the editor can write them back. */
  notes: string[];
  /** Where each linked staircase leads. Stairs without one end the game. */
  exits: Exit[];
}

const DIR_LETTERS = 'NESW';

/** True if the tile is floor. Anything outside the map is wall. */
export function isFloor(level: Pick<Level, 'width' | 'height' | 'floor'>, x: number, z: number): boolean {
  return x >= 0 && z >= 0 && x < level.width && z < level.height && level.floor[z * level.width + x];
}

/** Reads a level file. `things` is the list of letters to know (the editor passes its own). */
export function parseLevel(text: string, things: Thing[] = THINGS): Level {
  let name = 'Untitled';
  let facing: Dir = 2;
  let inMap = false;
  const rows: string[] = [];
  const notes: string[] = [];
  const exits: Exit[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    if (line.startsWith(';')) notes.push(line.slice(1).trim());
    if (line === '' || line.startsWith(';')) continue;
    const kv = inMap ? null : /^(\w+):\s*(.*)$/.exec(line);
    if (kv) {
      const [, key, value] = kv;
      if (key === 'name') name = value;
      else if (key === 'facing') {
        const d = DIR_LETTERS.indexOf(value.trim().toUpperCase());
        if (d < 0 || value.trim().length !== 1) throw new Error('facing must be N, E, S or W');
        facing = d as Dir;
      } else if (key === 'exit') exits.push(parseExit(value));
      else if (key === 'map') inMap = true;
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
      const thing = thingByChar(ch, things);
      if (ch !== '#' && ch !== '.' && !thing) {
        throw new Error(`map line ${z + 1}: unknown character "${ch}"`);
      }
      floor.push(ch !== '#');
      if (thing) entities.push({ id: entities.length, kind: thing.kind, x, z });
    });
  });
  if (entities.filter((e) => e.kind === 'player').length > 1) throw new Error('level can have only one player start');
  return { name, facing, width, height: rows.length, floor, entities, notes, exits };
}

const EXIT_LINE = /^(\d+)\s*,\s*(\d+)\s+to\s+([\w-]+\.txt)\s+(\d+)\s*,\s*(\d+)$/;

/** Reads "5,8 to 02-the-depths.txt 11,2" (counted from 1). */
function parseExit(value: string): Exit {
  const m = EXIT_LINE.exec(value.trim());
  if (!m) throw new Error(`exit must look like "5,8 to 02-next.txt 11,2", not "${value}"`);
  const [x, z, to, tx, tz] = [Number(m[1]) - 1, Number(m[2]) - 1, m[3], Number(m[4]) - 1, Number(m[5]) - 1];
  return { x, z, to, tx, tz };
}

/** Writes an exit line's value (counted from 1). */
export const exitText = (e: Exit) => `${e.x + 1},${e.z + 1} to ${e.to} ${e.tx + 1},${e.tz + 1}`;

/** Writes a level back as text, in the same form parseLevel reads. `rows` are the map lines. */
export function formatLevel(name: string, facing: Dir, rows: string[], notes: string[] = [], exits: Exit[] = []): string {
  return [
    `name: ${name}`,
    `facing: ${DIR_LETTERS[facing]}`,
    ...notes.map((n) => `; ${n}`),
    ...exits.map((e) => `exit: ${exitText(e)}`),
    'map:',
    ...rows,
  ].join('\n') + '\n';
}

/** The level the game starts on: the first file, in name order. */
export const firstFloor = (files: string[]) => [...files].sort()[0];

/**
 * Checks that a level is built of 3 × 3 blocks, and returns what is wrong (empty if all is
 * well). Each block is one of:
 *   corridor  wall corners, a floor centre, and each edge middle either open or closed:
 *             #.#   ###   #.#
 *             ...   #..   #.#   (a crossroads, a dead-end turn, a straight)
 *             #.#   ###   #.#
 *   room      all nine tiles floor
 *   solid     all nine tiles wall (filler)
 * A corridor's open edge must meet an open edge of the block next to it (or a room), so
 * no corridor runs into a wall. Rooms can't sit on the edge of the map.
 * Entities (@ > G S C V) count as floor.
 */
export function blockErrors(level: Pick<Level, 'width' | 'height' | 'floor'>): string[] {
  return blockProblems(level).map((p) => p.text);
}

/** A problem blockErrors reports, with the block it is about (bx -1 when it is the whole map). */
export interface BlockProblem {
  bx: number;
  bz: number;
  text: string;
}

export function blockProblems(level: Pick<Level, 'width' | 'height' | 'floor'>): BlockProblem[] {
  const problems: BlockProblem[] = [];
  if (level.width % BLOCK || level.height % BLOCK) {
    return [{ bx: -1, bz: -1, text: `the map must be a whole number of 3 × 3 blocks (it is ${level.width} × ${level.height} tiles)` }];
  }
  const bw = level.width / BLOCK;
  const bh = level.height / BLOCK;
  type Kind = 'corridor' | 'room' | 'solid' | 'bad';
  const kinds: Kind[][] = [];
  const at = (bx: number, bz: number, lx: number, lz: number) => isFloor(level, bx * BLOCK + lx, bz * BLOCK + lz);
  const where = (bx: number, bz: number) => `block ${bx + 1} across, ${bz + 1} down`;
  for (let bz = 0; bz < bh; bz++) {
    kinds.push([]);
    for (let bx = 0; bx < bw; bx++) {
      let open = 0;
      for (let lz = 0; lz < BLOCK; lz++) for (let lx = 0; lx < BLOCK; lx++) if (at(bx, bz, lx, lz)) open++;
      const corners = [at(bx, bz, 0, 0), at(bx, bz, 2, 0), at(bx, bz, 0, 2), at(bx, bz, 2, 2)];
      let kind: Kind;
      if (open === 9) kind = 'room';
      else if (open === 0) kind = 'solid';
      else if (corners.some(Boolean)) kind = 'bad';
      else if (!at(bx, bz, 1, 1)) kind = 'bad';
      else kind = 'corridor';
      if (kind === 'bad') {
        problems.push({ bx, bz, text: `${where(bx, bz)}: needs wall corners and a floor centre (or all floor for a room)` });
      }
      if (kind === 'room' && (bx === 0 || bz === 0 || bx === bw - 1 || bz === bh - 1)) {
        problems.push({ bx, bz, text: `${where(bx, bz)}: a room can't be on the edge of the map` });
      }
      kinds[bz].push(kind);
    }
  }
  for (let bz = 0; bz < bh; bz++) {
    for (let bx = 0; bx < bw; bx++) {
      if (kinds[bz][bx] !== 'corridor') continue;
      for (let d = 0; d < 4; d++) {
        if (!at(bx, bz, 1 + DX[d], 1 + DZ[d])) continue;
        const nx = bx + DX[d];
        const nz = bz + DZ[d];
        const side = ['north', 'east', 'south', 'west'][d];
        if (nx < 0 || nz < 0 || nx >= bw || nz >= bh) {
          problems.push({ bx, bz, text: `${where(bx, bz)}: its ${side} side opens off the map` });
          continue;
        }
        const k = kinds[nz][nx];
        if (k === 'room' || k === 'bad') continue;
        if (k === 'solid' || !at(nx, nz, 1 - DX[d], 1 - DZ[d])) {
          problems.push({ bx, bz, text: `${where(bx, bz)}: its ${side} side runs into a wall (open the facing side of ${where(nx, nz)}, or close this one)` });
        }
      }
    }
  }
  return problems;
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
