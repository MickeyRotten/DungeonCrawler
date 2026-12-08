// The one list of what a level is built from: the 3 × 3 blocks and the things placed on
// them. The game reads levels with it and the level editor (editor.html) shows it as its
// palette, so a new piece or a new kind of thing is added here once and both pick it up.
//
// Blocks, enemies and people come from the data files in src/data/ (edited on the editor's
// Blocks, Enemies and NPCs pages), so adding one there adds it here too.

import { BLOCK_DATA, ENEMY_DATA, NPC_DATA, type BlockDef, type EnemyDef, type NpcDef } from '../data/data';

export interface Thing {
  kind: string;
  /** Its letter in a level file. */
  char: string;
  label: string;
  /** Only one on a level: placing it again moves it. */
  once: boolean;
}

/** The things every level can have that aren't enemies or people. */
const FIXED: Thing[] = [
  { kind: 'player', char: '@', label: 'Player start', once: true },
  { kind: 'stairs', char: '>', label: 'Stairs down', once: false },
  { kind: 'upstairs', char: '<', label: 'Stairs up', once: false },
  { kind: 'chest', char: 'C', label: 'Chest', once: false },
];

/** The full list: the fixed things, then each person (once per level), then each enemy. */
export function makeThings(enemies: Record<string, EnemyDef>, npcs: Record<string, NpcDef>): Thing[] {
  return [
    ...FIXED,
    ...Object.entries(npcs).map(([kind, n]) => ({ kind, char: n.char, label: n.name, once: true })),
    ...Object.entries(enemies).map(([kind, e]) => ({ kind, char: e.char, label: e.name, once: false })),
  ];
}

/** Everything that can stand on a level's map, with its letter in the level file. */
export const THINGS: Thing[] = makeThings(ENEMY_DATA, NPC_DATA);

export type EntityKind = string;

/** The thing a level file letter stands for, if any. */
export const thingByChar = (ch: string, things: Thing[] = THINGS): Thing | undefined => things.find((t) => t.char === ch);

/** A 3 × 3 block, ready to place: its nine tiles row by row, true where it is floor. */
export interface BlockPiece {
  id: string;
  name: string;
  tiles: boolean[];
}

/** Three rows of # and . as nine floor flags. */
export const rowsToTiles = (rows: string[]): boolean[] => [...rows.join('')].map((c) => c !== '#');
/** Nine floor flags as three rows of # and . */
export const tilesToRows = (tiles: boolean[]): string[] =>
  [0, 1, 2].map((r) => tiles.slice(r * 3, r * 3 + 3).map((f) => (f ? '.' : '#')).join(''));

/** The blocks from blocks.json, in their order. */
export const makeBlocks = (data: Record<string, BlockDef>): BlockPiece[] =>
  Object.entries(data).map(([id, b]) => ({ id, name: b.name, tiles: rowsToTiles(b.rows) }));

/** Every block levels can be drawn with (edited on the editor's Blocks page). */
export const BLOCKS: BlockPiece[] = makeBlocks(BLOCK_DATA);

/** Nine tiles turned clockwise this many quarter turns: the top row becomes the right column. */
export function turnTiles(tiles: boolean[], turns: number): boolean[] {
  let t = tiles;
  for (let i = 0; i < ((turns % 4) + 4) % 4; i++) t = t.map((_, k) => t[(2 - (k % 3)) * 3 + Math.floor(k / 3)]);
  return t;
}

const same = (a: boolean[], b: boolean[]) => a.every((v, i) => v === b[i]);

/** Turns that look different: a crossroads looks the same every way, a straight only two. */
export function distinctTurns(piece: Pick<BlockPiece, 'tiles'>): number {
  for (const n of [1, 2]) if (same(turnTiles(piece.tiles, n), piece.tiles)) return n;
  return 4;
}

/** The block's nine tiles, turned clockwise `turns` quarter turns. */
export const blockTiles = (piece: Pick<BlockPiece, 'tiles'>, turns = 0): boolean[] => turnTiles(piece.tiles, turns);

/** Which block, turned which way, these nine tiles are (null if they aren't one of them). */
export function readBlock(tiles: boolean[], blocks: BlockPiece[] = BLOCKS): { piece: BlockPiece; turns: number } | null {
  for (const piece of blocks) {
    for (let turns = 0; turns < distinctTurns(piece); turns++) if (same(blockTiles(piece, turns), tiles)) return { piece, turns };
  }
  return null;
}

/** Everything wrong with one block in blocks.json (empty if it is fine). */
export function blockDefProblems(id: string, all: Record<string, BlockDef>): string[] {
  const b = all[id];
  const out: string[] = [];
  if (!b.name.trim()) out.push('It needs a name.');
  if (b.rows.length !== 3 || b.rows.some((r) => !/^[#.]{3}$/.test(r))) return [...out, 'It must be three rows of three tiles.'];
  const tiles = rowsToTiles(b.rows);
  for (const [other, o] of Object.entries(all)) {
    if (other === id || o.rows.length !== 3) continue;
    const t = rowsToTiles(o.rows);
    const turn = [0, 1, 2, 3].find((n) => same(turnTiles(t, n), tiles));
    if (turn !== undefined) out.push(`It is the same shape as ${o.name.trim() || 'another block'}${turn ? ', turned' : ''}. Each block needs its own shape.`);
  }
  return out;
}
