// The one list of what a level is built from: the 3 × 3 blocks and the things placed on
// them. The game reads levels with it and the level editor (editor.html) shows it as its
// palette, so a new piece or a new kind of thing is added here once and both pick it up.
//
// Enemies and people come from the data files in src/data/ (edited on the editor's Enemies
// and NPCs pages), so adding one there adds her here too.

import { ENEMY_DATA, NPC_DATA, type EnemyDef, type NpcDef } from '../data/data';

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

/**
 * A 3 × 3 block. `open` says which edge middles are floor in its first turn, one bit per
 * side: 1 north, 2 east, 4 south, 8 west. Turning it a quarter clockwise moves north to east.
 */
export interface BlockPiece {
  id: string;
  name: string;
  open: number;
  /** All nine tiles floor. Can't sit on the map's edge. */
  room?: boolean;
  /** All nine tiles wall. */
  solid?: boolean;
}

export const BLOCKS: BlockPiece[] = [
  { id: 'solid', name: 'Solid rock', open: 0, solid: true },
  { id: 'end', name: 'Dead end', open: 4 },
  { id: 'straight', name: 'Straight', open: 1 | 4 },
  { id: 'corner', name: 'Corner', open: 2 | 4 },
  { id: 'tee', name: 'T-junction', open: 2 | 4 | 8 },
  { id: 'cross', name: 'Crossroads', open: 15 },
  { id: 'room', name: 'Room', open: 15, room: true },
];

/** The open sides after turning a block clockwise this many quarter turns. */
export function turnOpen(open: number, turns: number): number {
  let o = open;
  for (let i = 0; i < ((turns % 4) + 4) % 4; i++) o = ((o << 1) | (o >> 3)) & 15;
  return o;
}

/** Turns that look different: a crossroads looks the same every way, a straight only two. */
export function distinctTurns(piece: BlockPiece): number {
  if (piece.room || piece.solid) return 1;
  for (const n of [1, 2]) if (turnOpen(piece.open, n) === piece.open) return n;
  return 4;
}

/** The block's nine tiles, row by row: true where it is floor. */
export function blockTiles(piece: BlockPiece, turns = 0): boolean[] {
  if (piece.room) return Array(9).fill(true);
  if (piece.solid) return Array(9).fill(false);
  const open = turnOpen(piece.open, turns);
  const t = Array(9).fill(false);
  t[4] = true;
  if (open & 1) t[1] = true;
  if (open & 2) t[5] = true;
  if (open & 4) t[7] = true;
  if (open & 8) t[3] = true;
  return t;
}

/** Which piece, turned which way, these nine tiles are (null if they aren't a proper block). */
export function readBlock(tiles: boolean[]): { piece: BlockPiece; turns: number } | null {
  for (const piece of BLOCKS) {
    for (let turns = 0; turns < distinctTurns(piece); turns++) {
      const t = blockTiles(piece, turns);
      if (t.every((v, i) => v === tiles[i])) return { piece, turns };
    }
  }
  return null;
}
