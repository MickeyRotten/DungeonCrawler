import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { AI } from '../src/game/content';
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
    // Down the start corridor to the corner, where a new corridor opens up.
    g.step(0);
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
    const a = g.s.actors.get(s.id)!;
    // She hasn't seen the player (a wall is in the way), so she stays put.
    for (let t = 0; t < 5; t += 0.05) g.tick(0.05);
    expect(s).toMatchObject({ x: 3, z: 1 });
    // Once she has, she follows around the bend, keeping the player in mind for a while.
    a.alert = AI.giveUp;
    for (let t = 0; t < AI.giveUp - 0.1; t += 0.05) g.tick(0.05);
    expect(s).not.toMatchObject({ x: 3, z: 1 });
  });

  test('an enemy who loses sight of the player gives up the chase after a few seconds', () => {
    const l = parseLevel(`name: Bend\nmap:\n#####\n#@#S#\n#.#.#\n#...#\n##>##`);
    const g = new Game(l);
    const s = g.s.entities.find((e) => e.kind === 'slime')!;
    const a = g.s.actors.get(s.id)!;
    a.alert = AI.giveUp;
    for (let t = 0; t < AI.giveUp + 0.1; t += 0.05) g.tick(0.05);
    expect(a.alert).toBe(0);
    const spot = { x: s.x, z: s.z };
    for (let t = 0; t < 5; t += 0.05) g.tick(0.05);
    expect(s).toMatchObject(spot); // she has given up and stays where she is
  });

  test('an enemy just round a corner (in the 3 x 3 block around the player) sees her', () => {
    // The slime is diagonal to the player, with walls on both sides of the corner.
    const l = parseLevel(`name: Corner\nmap:\n#####\n#@..#\n##S##\n#>###`);
    const g = new Game(l);
    const s = g.s.entities.find((e) => e.kind === 'slime')!;
    g.tick(0.05);
    expect(g.s.actors.get(s.id)!.alert).toBe(AI.giveUp);
  });

  test('an enemy who sees the player down a corridor comes for her', () => {
    const l = parseLevel(`name: Line\nmap:\n#######\n#@...S#\n#>#####`);
    const g = new Game(l);
    const s = g.s.entities.find((e) => e.kind === 'slime')!;
    for (let t = 0; t < 10 && s.x > 2; t += 0.05) g.tick(0.05);
    expect(s.x).toBe(2);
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
