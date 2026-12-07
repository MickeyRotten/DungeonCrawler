import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { Game, slotRing } from '../src/game/game';
import { allPushes } from '../src/puzzle/board';
import { parseLevel } from '../src/puzzle/level';

const level = parseLevel(readFileSync(join(import.meta.dirname, '../src/levels/01-first-descent.txt'), 'utf8'));

describe('game', () => {
  test('the slot ring visits every push slot once', () => {
    const ring = slotRing(7, allPushes(7));
    expect(new Set(ring).size).toBe(12);
    expect(ring).not.toContain(-1);
  });

  test('the world pauses in the map view', () => {
    const g = new Game(level);
    g.toggleMap();
    expect(g.paused).toBe(true);
    const before = JSON.stringify(g.s.board.entities);
    g.tick(5);
    expect(JSON.stringify(g.s.board.entities)).toBe(before);
  });

  test('pushing is counted, unlimited, and refused outside the map view', () => {
    const g = new Game(level);
    expect(g.push()).toBe(false);
    g.toggleMap();
    for (let i = 0; i < 25; i++) expect(g.push()).toBe(true);
    expect(g.s.pushCount).toBe(25);
  });

  test('reset restores the level', () => {
    const g = new Game(level);
    g.toggleMap();
    g.push();
    g.reset();
    expect(g.s.board.blocks).toEqual(level.start.blocks);
    expect(g.s.pushCount).toBe(0);
    expect(g.s.mode).toBe('walk');
  });

});

describe('Varena', () => {
  test('blocks the way, teaches, then vanishes and the way is open', () => {
    const g = new Game(level);
    let flashes = 0;
    // Swap in a listener to count the vanishing flash.
    (g as unknown as { fb: { vanished: () => void } }).fb = { vanished: () => flashes++ };
    expect(g.s.facing).toBe(1); // the level starts the player facing east, toward her
    const start = { ...g.player };
    g.step(0); // bump into her
    expect(g.player).toMatchObject({ x: start.x, z: start.z });
    expect(g.s.dialogue.length).toBeGreaterThan(3);
    while (g.s.dialogue.length) g.nextDialogue();
    expect(flashes).toBe(1);
    expect(g.s.board.entities.some((e) => e.kind === 'varena')).toBe(false);
    g.step(0);
    expect(g.player.x).toBe(start.x + 1);
  });
});
