import { describe, expect, test } from 'vitest';
import { ENEMIES, PLAYER } from '../src/game/content';
import { Game } from '../src/game/game';
import { parseLevel } from '../src/world/level';

// A short corridor: floor behind the player, a goblin in front, one free tile behind her,
// then wall.
const level = parseLevel(`name: Arena
facing: E
map:
#######
#.@G.##
#>#####`);
const G = ENEMIES.goblin;

/** A game with the goblin right in front of the player, already charging. */
function duel(feedback = {}) {
  const g = new Game(level, feedback);
  const v = g.s.entities.find((e) => e.kind === 'goblin')!;
  g.s.actors.set(v.id, { morale: G.morale, cd: 0, charge: 0, blocked: false, stun: 0 });
  return { g, actor: g.s.actors.get(v.id)!, goblin: v };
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

  test('stepping away inside the window is a safe dodge', () => {
    let dodged = 0;
    const { g, actor } = duel({ dodged: () => dodged++ });
    run(g, insideWindow);
    g.step(2); // step back
    expect(dodged).toBe(1);
    expect(g.s.morale).toBe(PLAYER.morale);
    expect(actor.charge).toBeNull();
  });

  test('stepping away before the window gives her a free hit', () => {
    const { g, actor } = duel();
    run(g, beforeWindow);
    g.step(2);
    expect(g.s.morale).toBe(PLAYER.morale - G.damage);
    expect(actor.charge).toBeNull();
    expect(g.player.x).toBe(1); // the step still happens
  });

  /** Block the goblin's blow, then let it land, so the bash window is open. */
  const blockThenLand = (g: Game) => {
    run(g, insideWindow);
    g.block();
    run(g, G.attackTime - insideWindow + 0.02);
  };

  test('Space again after a good block shoves her back a tile', () => {
    const { g, actor, goblin } = duel();
    blockThenLand(g);
    g.block();
    expect(goblin.x).toBe(4);
    expect(actor.stun).toBe(0);
    expect(actor.morale).toBe(G.morale);
    expect(g.s.counter).toBe(0); // the bash uses up the counter
    expect(g.s.blockLock).toBe(0); // and is not a fumble
  });

  test('a bash into a wall hurts and stuns her for 1.5 s', () => {
    const { g, actor, goblin } = duel();
    g.player.x = 3;
    goblin.x = 4; // tile 5 behind her is wall
    blockThenLand(g);
    const morale = g.s.morale;
    g.block();
    expect(goblin.x).toBe(4);
    expect(actor.morale).toBe(G.morale - PLAYER.bashDamage);
    expect(actor.stun).toBe(PLAYER.stunTime);
    run(g, PLAYER.stunTime - 0.05);
    expect(actor.charge).toBeNull(); // no attacking while stunned
    expect(g.s.morale).toBe(morale);
    run(g, 0.1);
    expect(actor.stun).toBe(0);
  });

  test('after the 2 s window Space is a plain (fumbled) block again', () => {
    const { g, goblin } = duel();
    blockThenLand(g);
    run(g, PLAYER.counterTime + 0.05);
    g.block();
    expect(goblin.x).toBe(3);
    expect(g.s.blockLock).toBeGreaterThan(0);
  });

  test('hitting her guard only glances off for 1, and the sword needs a moment between swings', () => {
    const { g, actor } = duel();
    actor.charge = null;
    actor.cd = 99; // keep her still
    g.attack();
    expect(actor.morale).toBe(G.morale - PLAYER.glancingDamage);
    g.attack(); // still cooling down: nothing happens
    expect(actor.morale).toBe(G.morale - PLAYER.glancingDamage);
    run(g, PLAYER.attackCooldown);
    g.attack();
    expect(actor.morale).toBe(G.morale - 2 * PLAYER.glancingDamage);
  });

  test('a stunned enemy takes a clean hit', () => {
    const { g, actor, goblin } = duel();
    g.player.x = 3;
    goblin.x = 4;
    blockThenLand(g);
    g.block(); // bash into the wall: stunned
    run(g, PLAYER.attackCooldown);
    const before = actor.morale;
    g.attack();
    const dealt = before - actor.morale;
    expect(dealt).toBeGreaterThanOrEqual(PLAYER.damage[0]);
    expect(dealt).toBeLessThanOrEqual(PLAYER.damage[1]);
  });

    test('morale at zero ends the run', () => {
    const { g } = duel();
    g.s.morale = 1;
    run(g, G.attackTime + 0.05);
    expect(g.s.over).toBe('lose');
  });
});
