import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { ENEMY_DATA, NPC_DATA, TILESET_DATA, TILE_SLOTS, charProblem, enemyProblems, npcProblems, tilesetProblems } from '../src/data/data';
import { atlasLayout } from '../src/render/atlas';
import { parseLevel } from '../src/world/level';

const LEVELS = import.meta.glob<string>('../src/levels/*.txt', { query: '?raw', import: 'default', eager: true });

/** A JPEG's width and height, read from its header. */
function jpegSize(path: string): [number, number] {
  const d = readFileSync(path);
  for (let i = 2; i < d.length; ) {
    const marker = d[i + 1];
    if (marker === 0xc0 || marker === 0xc2) return [d.readUInt16BE(i + 7), d.readUInt16BE(i + 5)];
    i += 2 + d.readUInt16BE(i + 2);
  }
  throw new Error(`${path} is not a JPEG`);
}

const inPublic = (path: string) => existsSync(resolve(import.meta.dirname, '../public', path));

describe('the data files the editor writes', () => {
  test('every enemy is complete and her numbers are in range', () => {
    for (const id of Object.keys(ENEMY_DATA)) expect(enemyProblems(id, ENEMY_DATA), id).toEqual([]);
  });

  test('every person is complete', () => {
    for (const id of Object.keys(NPC_DATA)) expect(npcProblems(id, NPC_DATA), id).toEqual([]);
  });

  test('Varena is there: the game needs her for the start', () => {
    expect(NPC_DATA.varena).toBeDefined();
  });

  test('every picture exists', () => {
    for (const d of [...Object.values(ENEMY_DATA), ...Object.values(NPC_DATA)]) expect(inPublic(d.img), d.img).toBe(true);
  });

  test('every tileset is complete, its pictures exist, and its atlas is made and the right size', () => {
    const layout = atlasLayout(TILE_SLOTS.length);
    for (const [id, t] of Object.entries(TILESET_DATA)) {
      expect(tilesetProblems(id, TILESET_DATA), id).toEqual([]);
      for (const s of TILE_SLOTS) expect(inPublic(t[s.key]), t[s.key]).toBe(true);
      const atlas = t.atlas.split('?')[0];
      expect(inPublic(atlas), `${id}: its atlas ${atlas} (save the tileset in the editor to make it)`).toBe(true);
      expect(jpegSize(resolve(import.meta.dirname, '../public', atlas)), `${id}: atlas is old, save the tileset again`).toEqual([layout.width, layout.height]);
    }
  });

  test('every level’s tileset exists', () => {
    for (const [file, text] of Object.entries(LEVELS)) {
      const { tileset } = parseLevel(text);
      if (tileset) expect(TILESET_DATA[tileset], `${file}: tileset ${tileset}`).toBeDefined();
    }
  });

  test('map letters: one letter or digit, not one the map uses, not taken', () => {
    expect(charProblem('B', ['G', 'S'])).toBe('');
    expect(charProblem('G', ['G', 'S'])).not.toBe('');
    expect(charProblem('#', [])).not.toBe('');
    expect(charProblem('C', [])).not.toBe('');
    expect(charProblem(';', [])).not.toBe('');
    expect(charProblem('', [])).not.toBe('');
  });

  test('a number out of range is reported in plain words', () => {
    const odd = structuredClone(ENEMY_DATA);
    odd.goblin.parryWindow = 0.9;
    expect(enemyProblems('goblin', odd).join(' ')).toContain('The parry window must be from 0.05 to 0.5 seconds.');
  });

  test('pauses and the parry window must make sense together', () => {
    const odd = structuredClone(ENEMY_DATA);
    odd.goblin.pauseMin = 2;
    odd.goblin.pauseMax = 1;
    odd.goblin.parryWindow = 0.4;
    odd.goblin.attackTime = 0.3;
    const all = enemyProblems('goblin', odd).join(' ');
    expect(all).toContain('longest pause');
    expect(all).toContain('parry window can’t be longer');
  });
});
