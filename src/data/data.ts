// The game's editable content, kept as plain data files next to this one:
//   enemies.json  every enemy: name, level letter, picture, size, fighting numbers and lines
//   npcs.json     the people you meet (just Varena for now): name, letter, picture, size
//   blocks.json   the 3 × 3 blocks levels are drawn with: a name and three rows of # and .
//   tilesets.json each tileset's pictures (wall, floor, ceiling) and the atlas made of them
// The level editor (editor.html) edits these files; the game reads them as they are.
// The rules a value must follow are here too, so the editor and the tests agree.

import enemies from './enemies.json';
import npcs from './npcs.json';
import blocks from './blocks.json';
import tilesets from './tilesets.json';

export interface EnemyDef {
  name: string;
  /** Her letter on a level map. */
  char: string;
  /** Picture, a path under public/ (img/goblin.png). */
  img: string;
  /** How tall she stands, in tiles (1 = as tall as the corridor). */
  height: number;
  /** The enemy's health: at 0 she loses her nerve and runs. */
  morale: number;
  /** Morale the player loses when an attack lands unblocked. */
  damage: number;
  /** Seconds her wind-up takes: the attack bar fills in this time, then the blow lands. */
  attackTime: number;
  /**
   * The parry window: the last this many seconds of her wind-up, drawn as the marked end of
   * her bar. A swing that starts in it parries; a step away in it dodges cleanly.
   */
  parryWindow: number;
  /** Her pause after an attack before the next wind-up: a random time from pauseMin to pauseMax seconds. */
  pauseMin: number;
  pauseMax: number;
  /** Parries it takes to stagger her (shown as pips under her bar). */
  stagger: number;
  /** Whether a kick shoves her back a tile when she isn't staggered. If not, she doesn't budge. */
  kickable: boolean;
  /** Seconds between steps while chasing. */
  moveEvery: number;
  /** What she says or does when you walk into her before a fight. */
  bump: string[];
  /** The line when she runs away. */
  death: string;
}

export interface NpcDef {
  name: string;
  char: string;
  img: string;
  height: number;
}

/** A 3 × 3 block: three rows of three tiles, # wall and . floor, as it looks unturned. */
export interface BlockDef {
  name: string;
  rows: string[];
}

/**
 * The pictures a tileset has, in the order they sit in its atlas. A new kind of tile (a
 * door, say) is added here, and every tileset gets a slot for it.
 */
export const TILE_SLOTS = [
  { key: 'wall', label: 'Wall', help: 'Covers one side of a wall tile. Shown once per tile.', repeat: false },
  { key: 'floor', label: 'Floor', help: 'Stretches over 3 × 3 floor tiles, then repeats. The preview shows it twice each way.', repeat: true },
  { key: 'ceiling', label: 'Ceiling', help: 'Stretches over 3 × 3 tiles, then repeats. The preview shows it twice each way.', repeat: true },
  { key: 'stairsDown', label: 'Stairs down', help: 'Drawn on the floor tile of stairs down, seen from above. The top of the picture is the far end: it is turned so you walk in from the bottom.', repeat: false },
  { key: 'steps', label: 'Steps', help: 'Covers the steps of stairs up: their tops, fronts and sides. The steps rise into a dark hole in the ceiling.', repeat: false },
] as const;
export type TileSlot = (typeof TILE_SLOTS)[number]['key'];

/**
 * A tileset: the look of a floor. Each level picks one. `atlas` is all its pictures in one
 * image (under public/, made by the editor when the tileset is saved), which lets the game
 * draw a whole floor in one go.
 */
export type TilesetDef = { name: string; atlas: string } & Record<TileSlot, string>;

export const ENEMY_DATA: Record<string, EnemyDef> = enemies;
export const NPC_DATA: Record<string, NpcDef> = npcs;
export const BLOCK_DATA: Record<string, BlockDef> = blocks;
export const TILESET_DATA: Record<string, TilesetDef> = tilesets;
/** The tileset a level without a `tileset:` line uses: the first one. */
export const defaultTileset = (all: Record<string, TilesetDef> = TILESET_DATA) => Object.keys(all)[0];

/** Letters that mean something else on a map: wall, floor, player start, stairs down and up, chest. */
export const RESERVED_CHARS = ['#', '.', '@', '>', '<', 'C'];

/** The range each enemy number must be in, and whether it must be whole. */
export const ENEMY_LIMITS = {
  height: { min: 0.2, max: 1.2, whole: false, label: 'Size', scale: 1, unit: '' },
  morale: { min: 1, max: 99, whole: true, label: 'Morale', scale: 1, unit: '' },
  damage: { min: 0, max: 99, whole: true, label: 'Damage', scale: 1, unit: '' },
  attackTime: { min: 0.2, max: 10, whole: false, label: 'Wind-up', scale: 1, unit: ' seconds' },
  parryWindow: { min: 0.05, max: 0.5, whole: false, label: 'The parry window', scale: 1, unit: ' seconds' },
  pauseMin: { min: 0, max: 10, whole: false, label: 'Shortest pause', scale: 1, unit: ' seconds' },
  pauseMax: { min: 0, max: 10, whole: false, label: 'Longest pause', scale: 1, unit: ' seconds' },
  stagger: { min: 1, max: 9, whole: true, label: 'Stagger pips', scale: 1, unit: '' },
  moveEvery: { min: 0.2, max: 10, whole: false, label: 'Step time', scale: 1, unit: ' seconds' },
} as const;

/** What is wrong with a letter for a map (empty if it is fine). `others` are the letters taken. */
export function charProblem(char: string, others: string[]): string {
  if (!/^[A-Za-z0-9]$/.test(char)) return 'The map letter must be one letter or digit.';
  if (RESERVED_CHARS.includes(char)) return `"${char}" already means something on the map.`;
  if (others.includes(char)) return `"${char}" is already used by someone else.`;
  return '';
}

/** Everything wrong with one enemy, in plain words (empty if she is fine). */
export function enemyProblems(id: string, all: Record<string, EnemyDef>, npcList: Record<string, NpcDef> = NPC_DATA): string[] {
  const e = all[id];
  const out: string[] = [];
  if (!e.name.trim()) out.push('She needs a name.');
  const others = [...Object.entries(all).filter(([k]) => k !== id).map(([, o]) => o.char), ...Object.values(npcList).map((n) => n.char)];
  const c = charProblem(e.char, others);
  if (c) out.push(c);
  if (!e.img) out.push('She needs a picture.');
  for (const [key, lim] of Object.entries(ENEMY_LIMITS)) {
    const v = e[key as keyof typeof ENEMY_LIMITS];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lim.min || v > lim.max || (lim.whole && !Number.isInteger(v))) {
      out.push(`${lim.label} must be ${lim.whole ? 'a whole number ' : ''}from ${lim.min * lim.scale} to ${lim.max * lim.scale}${lim.unit}.`);
    }
  }
  if (e.pauseMax < e.pauseMin) out.push('Her longest pause can’t be shorter than her shortest.');
  if (e.parryWindow > e.attackTime) out.push('The parry window can’t be longer than her whole wind-up.');
  if (!e.bump.some((l) => l.trim())) out.push('She needs at least one line for when you walk into her.');
  if (!e.death.trim()) out.push('She needs a line for when she runs away.');
  return out;
}

/** Everything wrong with one NPC (empty if fine). */
export function npcProblems(id: string, all: Record<string, NpcDef>, enemyList: Record<string, EnemyDef> = ENEMY_DATA): string[] {
  const n = all[id];
  const out: string[] = [];
  if (!n.name.trim()) out.push('She needs a name.');
  const others = [...Object.entries(all).filter(([k]) => k !== id).map(([, o]) => o.char), ...Object.values(enemyList).map((e) => e.char)];
  const c = charProblem(n.char, others);
  if (c) out.push(c);
  if (!n.img) out.push('She needs a picture.');
  if (!(n.height >= ENEMY_LIMITS.height.min && n.height <= ENEMY_LIMITS.height.max)) {
    out.push(`Her size must be from ${ENEMY_LIMITS.height.min} to ${ENEMY_LIMITS.height.max}.`);
  }
  return out;
}

/** Everything wrong with one tileset (empty if fine). */
export function tilesetProblems(id: string, all: Record<string, TilesetDef>): string[] {
  const t = all[id];
  const out: string[] = [];
  if (!t.name.trim()) out.push('It needs a name.');
  for (const slot of TILE_SLOTS) if (!t[slot.key]) out.push(`It needs a ${slot.label.toLowerCase()} picture.`);
  return out;
}
