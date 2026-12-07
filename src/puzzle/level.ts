// Level files are plain text, drawn tile by tile so they can be read and edited by eye.
//
//   name: The First Descent
//   facing: E            (optional: the way the player starts facing, N E S or W; default S)
//   spare:
//   #.#
//   ...
//   ###
//   map:
//   (SIZE*3 lines of SIZE*3 characters)
//
// Characters: # wall, . floor, @ player start, > stairs, G goblin, S slime, C chest, V Varena.
// Every 3 × 3 block must have wall corners and a floor centre.

import { BLOCK, type Block, type Dir, edgeTile, shapeOf } from './blocks';

const DIR_LETTERS = 'NESW';
import { type BoardState, type Entity, type EntityKind, isFixedBlock } from './board';

export interface Level {
  name: string;
  /** The way the player faces at the start. */
  facing: Dir;
  start: BoardState;
}

const ENTITY_CHARS: Record<string, EntityKind> = {
  '@': 'player',
  '>': 'stairs',
  G: 'goblin',
  S: 'slime',
  C: 'chest',
  V: 'varena',
};

function isFloorChar(ch: string): boolean {
  return ch === '.' || ch in ENTITY_CHARS;
}

function readBlock(rows: string[], ox: number, oz: number, where: string): Block {
  const at = (lx: number, lz: number) => rows[oz + lz][ox + lx];
  for (const [lx, lz] of [[0, 0], [2, 0], [0, 2], [2, 2]]) {
    if (at(lx, lz) !== '#') throw new Error(`${where}: block corners must be wall (#)`);
  }
  if (!isFloorChar(at(1, 1))) throw new Error(`${where}: block centre must be floor`);
  let mask = 0;
  for (let d = 0; d < 4; d++) {
    const [lx, lz] = edgeTile(d as Dir);
    const ch = at(lx, lz);
    if (isFloorChar(ch)) mask |= 1 << d;
    else if (ch !== '#') throw new Error(`${where}: unknown character "${ch}"`);
  }
  if (shapeOf(mask) === 'other') {
    throw new Error(`${where}: must be a straight, turn, T-junction or crossroads`);
  }
  return mask;
}

export function parseLevel(text: string): Level {
  const lines = text.replace(/\r/g, '').split('\n');
  let name = 'Untitled';
  let facing: Dir = 2;
  let section: 'head' | 'spare' | 'map' = 'head';
  const spareRows: string[] = [];
  const mapRows: string[] = [];
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line === '' || line.startsWith(';')) continue;
    const kv = /^(\w+):\s*(.*)$/.exec(line);
    if (kv) {
      const [, key, value] = kv;
      if (key === 'name') name = value;
      else if (key === 'facing') {
        const d = DIR_LETTERS.indexOf(value.trim().toUpperCase());
        if (d < 0 || value.trim().length !== 1) throw new Error('facing must be N, E, S or W');
        facing = d as Dir;
      }
      else if (key === 'spare') section = 'spare';
      else if (key === 'map') section = 'map';
      else throw new Error(`Unknown level key "${key}"`);
      continue;
    }
    if (section === 'spare') spareRows.push(line);
    else if (section === 'map') mapRows.push(line);
    else throw new Error(`Unexpected line before spare/map: "${line}"`);
  }

  if (spareRows.length !== BLOCK || spareRows.some((r) => r.length !== BLOCK)) {
    throw new Error('spare must be 3 lines of 3 characters');
  }
  const n = mapRows.length;
  if (n === 0 || n % BLOCK !== 0) throw new Error('map height must be a multiple of 3');
  const size = n / BLOCK;
  if (size % 2 === 0) throw new Error('map must be an odd number of blocks wide');
  mapRows.forEach((r, i) => {
    if (r.length !== n) throw new Error(`map line ${i + 1} must be ${n} characters long`);
  });

  const spare = readBlock(spareRows, 0, 0, 'spare');
  if (/[^#.]/.test(spareRows.join(''))) throw new Error('spare block must be empty');

  const blocks: Block[] = [];
  for (let bz = 0; bz < size; bz++) {
    for (let bx = 0; bx < size; bx++) {
      blocks.push(readBlock(mapRows, bx * BLOCK, bz * BLOCK, `block (${bx + 1}, ${bz + 1})`));
    }
  }

  const entities: Entity[] = [];
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const kind = ENTITY_CHARS[mapRows[z][x]];
      if (kind) entities.push({ id: entities.length, kind, x, z });
    }
  }
  for (const kind of ['player', 'stairs'] as const) {
    const found = entities.filter((e) => e.kind === kind);
    if (found.length !== 1) throw new Error(`level needs exactly one ${kind}`);
    const [e] = found;
    if (!isFixedBlock(Math.floor(e.x / BLOCK), Math.floor(e.z / BLOCK))) {
      throw new Error(`the ${kind} must stand on a fixed block`);
    }
  }

  return { name, facing, start: { size, blocks, spare, entities } };
}
