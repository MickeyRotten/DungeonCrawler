import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { Game } from '../src/game/game';
import { parseLevel } from '../src/world/level';

const level = parseLevel(readFileSync(join(import.meta.dirname, '../src/levels/01-first-descent.txt'), 'utf8'));
const at = (g: Game, x: number, z: number) => g.s.seen[z * level.width + x];

describe('game', () => {
  test('the world pauses while the map is open', () => {
    const g = new Game(level);
    g.toggleMap();
    expect(g.paused).toBe(true);
    const before = JSON.stringify(g.s.entities);
    g.tick(5);
    expect(JSON.stringify(g.s.entities)).toBe(before);
    g.toggleMap();
    expect(g.s.mode).toBe('walk');
  });

  test('the map starts with only what is around the player', () => {
    const g = new Game(level);
    const p = g.player;
    expect(at(g, p.x, p.z)).toBe(true);
    const st = level.entities.find((e) => e.kind === 'stairs')!;
    expect(at(g, st.x, st.z)).toBe(false);
    const seen = g.s.seen.filter(Boolean).length;
    expect(seen).toBeLessThan(level.width * level.height / 4);
  });

  test('walking reveals more of the map and it stays revealed', () => {
    const g = new Game(level);
    g.s.entities = g.s.entities.filter((e) => e.kind !== 'varena');
    const before = g.s.seen.filter(Boolean).length;
    g.step(0);
    g.step(0);
    const after = g.s.seen.filter(Boolean).length;
    expect(after).toBeGreaterThan(before);
    g.reset();
    expect(g.s.seen.filter(Boolean).length).toBe(before);
  });

  test('enemies find their way around corners to the player', () => {
    // A corridor that bends: the slime can only reach the player by going around.
    const l = parseLevel(`name: Bend\nmap:\n#####\n#@#S#\n#.#.#\n#...#\n##>##`);
    const g = new Game(l);
    const s = g.s.entities.find((e) => e.kind === 'slime')!;
    for (let t = 0; t < 20 && Math.abs(s.x - 1) + Math.abs(s.z - 1) > 1; t += 0.05) g.tick(0.05);
    expect(Math.abs(s.x - 1) + Math.abs(s.z - 1)).toBe(1);
  });
});

describe('Varena', () => {
  test('blocks the way, teaches, then vanishes and the way is open', () => {
    const g = new Game(level);
    let flashes = 0;
    // Swap in a listener to count the vanishing flash.
    (g as unknown as { fb: { vanished: () => void } }).fb = { vanished: () => flashes++ };
    const start = { ...g.player };
    g.step(0); // bump into her
    expect(g.player).toMatchObject({ x: start.x, z: start.z });
    expect(g.s.dialogue.length).toBeGreaterThan(3);
    while (g.s.dialogue.length) g.nextDialogue();
    expect(flashes).toBe(1);
    expect(g.s.entities.some((e) => e.kind === 'varena')).toBe(false);
    g.step(0);
    expect(g.player).not.toMatchObject({ x: start.x, z: start.z });
  });
});
