import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { ENEMIES, PLAYER } from '../src/game/content';
import { Game } from '../src/game/game';
import { parseLevel } from '../src/puzzle/level';

const level = parseLevel(readFileSync(join(import.meta.dirname, '../src/levels/01-first-descent.txt'), 'utf8'));
const G = ENEMIES.goblin;

/** A game with a goblin standing where Varena was: right in front of the player, already charging. */
function duel(feedback = {}) {
  const g = new Game(level, feedback);
  const v = g.s.board.entities.find((e) => e.kind === 'varena')!;
  v.kind = 'goblin';
  g.s.actors.set(v.id, { morale: G.morale, cd: 0, charge: 0, blocked: false });
  return { g, actor: g.s.actors.get(v.id)! };
}
/** Run the clock in small steps. */
const run = (g: Game, seconds: number) => {
  for (let t = 0; t < seconds - 1e-9; t += 0.01) g.tick(0.01);
};
const beforeWindow = G.attackTime * (1 - G.blockWindow) - 0.05;
const insideWindow = G.attackTime * (1 - G.blockWindow / 2);

describe('combat', () => {
  test('an unblocked attack lands when the bar fills', () => {
    const { g } = duel();
    run(g, G.attackTime - 0.05);
    expect(g.s.morale).toBe(PLAYER.morale);
    run(g, 0.1);
    expect(g.s.morale).toBe(PLAYER.morale - G.damage);
  });

  test('a block in the window softens the blow and opens a double-damage counter', () => {
    const { g, actor } = duel();
    run(g, insideWindow);
    g.block();
    expect(actor.blocked).toBe(true);
    run(g, G.attackTime);
    expect(g.s.morale).toBe(PLAYER.morale - Math.round(G.damage * (1 - PLAYER.shield)));
    expect(g.s.counter).toBeGreaterThan(0);
    const before = actor.morale;
    g.attack();
    const dealt = before - actor.morale;
    expect(dealt % 2).toBe(0);
    expect(dealt).toBeGreaterThanOrEqual(PLAYER.damage[0] * 2);
    expect(g.s.counter).toBe(0);
  });

  test('the counter chance runs out after two seconds', () => {
    const { g } = duel();
    run(g, insideWindow);
    g.block();
    run(g, G.attackTime - insideWindow + 0.02);
    expect(g.s.counter).toBeGreaterThan(0);
    run(g, PLAYER.counterTime);
    expect(g.s.counter).toBe(0);
  });

  test('blocking too early fumbles: the shield sticks and the hit lands in full', () => {
    const { g, actor } = duel();
    run(g, beforeWindow);
    g.block();
    expect(actor.blocked).toBe(false);
    expect(g.s.blockLock).toBeGreaterThan(0);
    g.block(); // mashing does nothing while the shield is stuck
    expect(actor.blocked).toBe(false);
    run(g, G.attackTime);
    expect(g.s.morale).toBe(PLAYER.morale - G.damage);
  });

  test('stepping away dodges; inside the window it is perfect and restores morale', () => {
    const early = duel();
    early.g.s.morale = 10;
    run(early.g, beforeWindow);
    early.g.step(2); // step back
    expect(early.actor.charge).toBeNull();
    expect(early.g.s.morale).toBe(10);

    let perfect = false;
    const d = duel({ dodged: (p: boolean) => (perfect = p) });
    d.g.s.morale = 10;
    run(d.g, insideWindow);
    d.g.step(2);
    expect(perfect).toBe(true);
    expect(d.g.s.morale).toBe(10 + PLAYER.perfectDodge);
    expect(d.actor.charge).toBeNull();
  });

  test('morale at zero ends the run', () => {
    const { g } = duel();
    g.s.morale = 1;
    run(g, G.attackTime + 0.05);
    expect(g.s.over).toBe('lose');
  });
});
