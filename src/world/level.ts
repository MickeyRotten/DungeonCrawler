// The dungeon is a plain grid of tiles, written in text files so levels can be read and
// edited by eye:
//
//   name: The First Descent
//   facing: E            (optional: the way the player starts facing, N E S or W; default S)
//   tileset: stone       (optional: the look of the floor, from src/data/tilesets.json;
//                         default the first tileset there)
//   exit: 5,8 to 02-the-depths.txt 11,2
//                        (optional, any number: the stairs at 5 across, 8 down lead to the
//                         tile 11 across, 2 down on that floor. Counted from 1, top left.)
//   climb: 11,2 N        (optional, any number: the stairs up at 11 across, 2 down climb
//                         north. You climb them by walking into their foot, the tile on
//                         the other side. Without the line they climb away from an open side.)
//   ambient: 0.3         (optional: how bright the level is with no light on it, 0 black to
//                         1 full; default 1, which also means the player carries no torch)
//   visibility: 3        (optional, on a dark level: how many tiles away an unlit place fades
//                         to black. Lit places show further. Default 3.)
//   light: 7,4 #ffb060 4 (optional, any number: a light over the floor tile 7 across, 4 down,
//                         its colour and how many tiles it reaches. Colour and reach can be
//                         left out: a warm torch reaching 4 tiles.)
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

import { BLOCKS, THINGS, readBlock, thingByChar, type BlockPiece, type EntityKind, type Thing } from './catalog';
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

/** Which way the stairs up on a tile climb. */
export interface Climb {
  x: number;
  z: number;
  dir: Dir;
}

/** A light hanging over a floor tile. Walls block it. */
export interface Light {
  x: number;
  z: number;
  /** Its colour, like #ffb060. */
  color: string;
  /** How far it reaches, in tiles. */
  radius: number;
}

export const DEFAULT_LIGHT = { color: '#ffb060', radius: 4 };
/** How many tiles away an unlit place fades to black on a dark level, unless the level says. */
export const DEFAULT_VISIBILITY = 3;

/** Stairs, up or down. */
export const isExitKind = (kind: string) => kind === 'stairs' || kind === 'upstairs';

export interface Level {
  name: string;
  /** The way the player faces at the start. */
  facing: Dir;
  /** Its tileset's id in tilesets.json ('' when the file names none: the first is used). */
  tileset: string;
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
  /** Which way stairs up climb, where the file says. */
  climbs: Climb[];
  /** How bright it is with no light on it: 0 black to 1 full. */
  ambient: number;
  /** On a dark level: how many tiles away an unlit place fades to black. */
  visibility: number;
  lights: Light[];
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
  let tileset = '';
  let inMap = false;
  const rows: string[] = [];
  const notes: string[] = [];
  const exits: Exit[] = [];
  const climbs: Climb[] = [];
  const lights: Light[] = [];
  let ambient = 1;
  let visibility = DEFAULT_VISIBILITY;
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
      } else if (key === 'tileset') tileset = value.trim();
      else if (key === 'exit') exits.push(parseExit(value));
      else if (key === 'climb') climbs.push(parseClimb(value));
      else if (key === 'light') lights.push(parseLight(value));
      else if (key === 'visibility') {
        visibility = Number(value.trim());
        if (value.trim() === '' || !(visibility >= 1 && visibility <= 20)) throw new Error(`visibility must be a number of tiles from 1 to 20, not "${value}"`);
      } else if (key === 'ambient') {
        ambient = Number(value.trim());
        if (value.trim() === '' || !(ambient >= 0 && ambient <= 1)) throw new Error(`ambient must be a number from 0 to 1, not "${value}"`);
      }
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
  return { name, facing, tileset, width, height: rows.length, floor, entities, notes, exits, climbs, ambient, visibility, lights };
}

const EXIT_LINE = /^(\d+)\s*,\s*(\d+)\s+to\s+([\w-]+\.txt)\s+(\d+)\s*,\s*(\d+)$/;

/** Reads "5,8 to 02-the-depths.txt 11,2" (counted from 1). */
function parseExit(value: string): Exit {
  const m = EXIT_LINE.exec(value.trim());
  if (!m) throw new Error(`exit must look like "5,8 to 02-next.txt 11,2", not "${value}"`);
  const [x, z, to, tx, tz] = [Number(m[1]) - 1, Number(m[2]) - 1, m[3], Number(m[4]) - 1, Number(m[5]) - 1];
  return { x, z, to, tx, tz };
}

/** Reads "11,2 N" (counted from 1). */
function parseClimb(value: string): Climb {
  const m = /^(\d+)\s*,\s*(\d+)\s+([NESW])$/i.exec(value.trim());
  if (!m) throw new Error(`climb must look like "11,2 N", not "${value}"`);
  return { x: Number(m[1]) - 1, z: Number(m[2]) - 1, dir: DIR_LETTERS.indexOf(m[3].toUpperCase()) as Dir };
}

/** Reads "7,4 #ffb060 4" (counted from 1); the colour and reach may be left out. */
function parseLight(value: string): Light {
  const m = /^(\d+)\s*,\s*(\d+)(?:\s+(#[0-9a-f]{6}))?(?:\s+(\d+(?:\.\d+)?))?$/i.exec(value.trim());
  if (!m || (m[4] !== undefined && !(Number(m[4]) > 0))) throw new Error(`light must look like "7,4 #ffb060 4", not "${value}"`);
  return { x: Number(m[1]) - 1, z: Number(m[2]) - 1, color: (m[3] ?? DEFAULT_LIGHT.color).toLowerCase(), radius: m[4] ? Number(m[4]) : DEFAULT_LIGHT.radius };
}

/** Writes a light line's value (counted from 1). */
export const lightText = (l: Light) => `${l.x + 1},${l.z + 1} ${l.color} ${l.radius}`;

/** Writes a climb line's value (counted from 1). */
export const climbText = (c: Climb) => `${c.x + 1},${c.z + 1} ${DIR_LETTERS[c.dir]}`;

/**
 * The way stairs on a tile go. Stairs up climb the way their climb line says; without one,
 * and for stairs down, away from the first open side (so you face that way as you take them).
 */
export function stairsWay(level: Pick<Level, 'width' | 'height' | 'floor'> & { climbs?: Climb[] }, x: number, z: number): Dir {
  const set = level.climbs?.find((c) => c.x === x && c.z === z);
  if (set) return set.dir;
  for (let d = 0; d < 4; d++) if (isFloor(level, x + DX[d], z + DZ[d])) return ((d + 2) % 4) as Dir;
  return 0;
}

/** The foot of stairs up: the tile you climb them from, and arrive on coming up from below. */
export function stairsFoot(level: Parameters<typeof stairsWay>[0], x: number, z: number) {
  const back = (stairsWay(level, x, z) + 2) % 4;
  return { x: x + DX[back], z: z + DZ[back] };
}

/** Writes an exit line's value (counted from 1). */
export const exitText = (e: Exit) => `${e.x + 1},${e.z + 1} to ${e.to} ${e.tx + 1},${e.tz + 1}`;

/** Writes a level back as text, in the same form parseLevel reads. `rows` are the map lines. */
export function formatLevel(
  name: string, facing: Dir, rows: string[], notes: string[] = [], exits: Exit[] = [], tileset = '', climbs: Climb[] = [],
  lighting: { ambient?: number; visibility?: number; lights?: Light[] } = {},
): string {
  const ambient = lighting.ambient ?? 1;
  return [
    `name: ${name}`,
    `facing: ${DIR_LETTERS[facing]}`,
    ...(tileset ? [`tileset: ${tileset}`] : []),
    ...notes.map((n) => `; ${n}`),
    ...exits.map((e) => `exit: ${exitText(e)}`),
    ...climbs.map((c) => `climb: ${climbText(c)}`),
    ...(ambient < 1 ? [`ambient: ${ambient}`] : []),
    ...(lighting.visibility !== undefined && lighting.visibility !== DEFAULT_VISIBILITY ? [`visibility: ${lighting.visibility}`] : []),
    ...(lighting.lights ?? []).map((l) => `light: ${lightText(l)}`),
    'map:',
    ...rows,
  ].join('\n') + '\n';
}

/** The level the game starts on: the first file, in name order. */
export const firstFloor = (files: string[]) => [...files].sort()[0];

/**
 * Checks that a level is built of 3 × 3 blocks, and returns what is wrong (empty if all is
 * well). Every block must be one from blocks.json (turned any way), like
 *             #.#   ###   #.#   ...
 *             ...   #..   #.#   ...   (a crossroads, a corner, a straight, a room)
 *             #.#   #.#   #.#   ...
 * A doorway, a floor tile in the middle of a block's side with wall either side of it, must
 * meet floor in the block next to it, so no corridor runs into a wall. Floor can't touch the
 * edge of the map, so rooms can't sit there. Entities (@ > G S C V) count as floor.
 */
export function blockErrors(level: Pick<Level, 'width' | 'height' | 'floor'>, blocks: BlockPiece[] = BLOCKS): string[] {
  return blockProblems(level, blocks).map((p) => p.text);
}

/** A problem blockErrors reports, with the block it is about (bx -1 when it is the whole map). */
export interface BlockProblem {
  bx: number;
  bz: number;
  text: string;
}

/** The tiles along each side of a block, as (x, z) inside it, the middle one second. */
const SIDES = [
  [[0, 0], [1, 0], [2, 0]],
  [[2, 0], [2, 1], [2, 2]],
  [[0, 2], [1, 2], [2, 2]],
  [[0, 0], [0, 1], [0, 2]],
] as const;

export function blockProblems(level: Pick<Level, 'width' | 'height' | 'floor'>, blocks: BlockPiece[] = BLOCKS): BlockProblem[] {
  const problems: BlockProblem[] = [];
  if (level.width % BLOCK || level.height % BLOCK) {
    return [{ bx: -1, bz: -1, text: `the map must be a whole number of 3 × 3 blocks (it is ${level.width} × ${level.height} tiles)` }];
  }
  const bw = level.width / BLOCK;
  const bh = level.height / BLOCK;
  const at = (bx: number, bz: number, lx: number, lz: number) => isFloor(level, bx * BLOCK + lx, bz * BLOCK + lz);
  const where = (bx: number, bz: number) => `block ${bx + 1} across, ${bz + 1} down`;
  for (let bz = 0; bz < bh; bz++) {
    for (let bx = 0; bx < bw; bx++) {
      const here = (t: readonly [number, number]) => at(bx, bz, t[0], t[1]);
      const tiles: boolean[] = [];
      for (let lz = 0; lz < BLOCK; lz++) for (let lx = 0; lx < BLOCK; lx++) tiles.push(at(bx, bz, lx, lz));
      if (!readBlock(tiles, blocks)) {
        problems.push({ bx, bz, text: `${where(bx, bz)}: this shape isn't one of the blocks (was its block changed or deleted on the Blocks page?)` });
      }
      let edge = false;
      for (let d = 0; d < 4; d++) {
        const [a, mid, b] = SIDES[d];
        const nx = bx + DX[d];
        const nz = bz + DZ[d];
        const offMap = nx < 0 || nz < 0 || nx >= bw || nz >= bh;
        const doorway = here(mid) && !here(a) && !here(b);
        const side = ['north', 'east', 'south', 'west'][d];
        if (doorway && offMap) {
          problems.push({ bx, bz, text: `${where(bx, bz)}: its ${side} side opens off the map` });
        } else if (doorway && !isFloor(level, bx * BLOCK + mid[0] + DX[d], bz * BLOCK + mid[1] + DZ[d])) {
          problems.push({ bx, bz, text: `${where(bx, bz)}: its ${side} side runs into a wall (open the facing side of ${where(nx, nz)}, or close this one)` });
        } else if (offMap && SIDES[d].some(here)) edge = true;
      }
      if (edge) problems.push({ bx, bz, text: `${where(bx, bz)}: its floor touches the edge of the map (rooms can't be on the edge)` });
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
