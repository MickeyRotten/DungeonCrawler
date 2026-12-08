// The editor's working copy of the data files, shared by its pages. Each page changes it
// and calls changed(); the others redraw (the Levels palette picks up a new enemy at once).

import { BLOCK_DATA, ENEMY_DATA, NPC_DATA, TILESET_DATA, makeBlocks, makeThings, type BlockDef, type BlockPiece, type EnemyDef, type NpcDef, type Thing, type TilesetDef } from './game-data';

export const live: {
  enemies: Record<string, EnemyDef>;
  npcs: Record<string, NpcDef>;
  blocks: Record<string, BlockDef>;
  tilesets: Record<string, TilesetDef>;
} = {
  enemies: structuredClone(ENEMY_DATA),
  npcs: structuredClone(NPC_DATA),
  blocks: structuredClone(BLOCK_DATA),
  tilesets: structuredClone(TILESET_DATA),
};

/** The blocks levels are drawn with, from the working copy. */
export const blocks = (): BlockPiece[] => makeBlocks(live.blocks);

/** Everything that can go on a map, from the working copy. */
export const things = (): Thing[] => makeThings(live.enemies, live.npcs);

/** The picture and size a thing is drawn with (none for the player start and stairs). */
export function spriteOf(kind: string): { img: string; height: number } | undefined {
  if (kind === 'chest') return { img: 'img/chest.png', height: 0.46 };
  return live.enemies[kind] ?? live.npcs[kind];
}

const listeners = new Set<() => void>();
export const onChange = (f: () => void) => listeners.add(f);
export const changed = () => listeners.forEach((f) => f());

export type DataFile = 'enemies.json' | 'npcs.json' | 'blocks.json' | 'tilesets.json';

/** Writes a data file into src/data through the dev server. Throws with the reason if it can't. */
export async function saveData(file: DataFile, value: unknown) {
  const res = await fetch(`/__editor/data?file=${file}`, { method: 'POST', body: JSON.stringify(value, null, 2) + '\n' });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
}

/** A short, safe id for a data file entry, from its name, not one of `taken`. */
export function slug(name: string, taken: string[], fallback: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || fallback;
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** A short message line at the bottom of the window. */
let timer = 0;
export function say(text: string) {
  const el = document.getElementById('status')!;
  el.textContent = text;
  clearTimeout(timer);
  timer = window.setTimeout(() => (el.textContent = ''), 5000);
}

/** The data pages, so the Levels page can save them before a play test. */
const pages: { label: string; unsaved: () => boolean; save: () => Promise<boolean> }[] = [];
export const registerDataPage = (p: (typeof pages)[number]) => pages.push(p);
/** Names of the data pages with unsaved changes ("enemies", "NPCs", ...). */
export const unsavedData = () => pages.filter((p) => p.unsaved()).map((p) => p.label);
/** Saves every data page with changes. False if one couldn't be saved. */
export async function saveAllData(): Promise<boolean> {
  for (const p of pages) if (p.unsaved() && !(await p.save())) return false;
  return true;
}
