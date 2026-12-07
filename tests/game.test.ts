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

  test('pushing uses a push and is refused outside the map view', () => {
    const g = new Game(level);
    expect(g.push()).toBe(false);
    g.toggleMap();
    expect(g.push()).toBe(true);
    expect(g.s.board.pushesLeft).toBe(level.pushes - 1);
  });

  test('reset restores the level', () => {
    const g = new Game(level);
    g.toggleMap();
    g.push();
    g.reset();
    expect(g.s.board.blocks).toEqual(level.start.blocks);
    expect(g.s.board.pushesLeft).toBe(level.pushes);
    expect(g.s.mode).toBe('walk');
  });

  test('explored blocks move with a push', () => {
    const g = new Game(level);
    g.toggleMap();
    // Mark only the block at column 6, row 1 (far from the player) as explored, then
    // push column 6 down: the explored flag moves one block down with it.
    g.s.seen = g.s.seen.map((_, i) => i === 5);
    g.s.slot = allPushes(7).findIndex((p) => p.axis === 'col' && p.index === 5 && p.fromStart);
    g.push();
    expect(g.s.seen[5]).toBe(false);
    expect(g.s.seen[5 + 7]).toBe(true);
  });
});
