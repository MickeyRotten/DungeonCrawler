import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ENEMY_DATA, NPC_DATA, TILE_ART, charProblem, enemyProblems, npcProblems } from '../src/data/data';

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
    for (const img of Object.values(TILE_ART)) expect(inPublic(img), img).toBe(true);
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
    odd.goblin.blockWindow = 0.9;
    expect(enemyProblems('goblin', odd).join(' ')).toContain('The perfect block window must be from 5 to 70 %.');
  });
});
