import { describe, expect, test } from 'vitest';
import { AI, ENEMIES, PLAYER } from '../src/game/content';
import { Game, rollWindow, windUp, windUpTime } from '../src/game/game';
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
/** Where the test goblin's perfect block window starts, as a share of her bar. */
const WIN = 0.6;

/** A game with the goblin right in front of the player, already charging. */
function duel(feedback = {}) {
  const g = new Game(level, feedback);
  const v = g.s.entities.find((e) => e.kind === 'goblin')!;
  g.s.actors.set(v.id, { morale: G.morale, cd: 0, charge: 0, stun: 0, win: WIN, alert: 0 });
  return { g, actor: g.s.actors.get(v.id)!, goblin: v };
}
/** Run the clock in small steps. */
const run = (g: Game, seconds: number) => {
  for (let t = 0; t < seconds - 1e-9; t += 0.01) g.tick(0.01);
};
/** Seconds into the attack at which the bar is this full (it winds up, so not a straight line). */
const at = (fill: number) => G.attackTime * windUpTime(fill);
const beforeWindow = at(WIN) - 0.05;
const insideWindow = at(WIN + G.blockWindow / 2);
const afterWindow = at(WIN + G.blockWindow) + 0.03;
const perfectHit = Math.round(G.damage * (1 - PLAYER.perfectShield));
const guardedHit = Math.round(G.damage * (1 - PLAYER.guardShield));

describe('combat', () => {
  test('an unblocked attack lands when the bar fills', () => {
    const { g } = duel();
    run(g, G.attackTime - 0.05);
    expect(g.s.morale).toBe(PLAYER.morale);
    run(g, 0.1);
    expect(g.s.morale).toBe(PLAYER.morale - G.damage);
  });

  test('the bar winds up: slow at first, faster at the end, full on time', () => {
    expect(windUp(0)).toBe(0);
    expect(windUp(1)).toBe(1);
    expect(windUp(0.5)).toBeLessThan(0.5);
    expect(windUp(0.1) - windUp(0)).toBeLessThan(windUp(1) - windUp(0.9));
    for (const f of [0.1, 0.3, 0.6, 0.9]) expect(windUp(windUpTime(f))).toBeCloseTo(f);
  });

  test('the window moves around, but never into the first 30% of the bar', () => {
    for (const def of Object.values(ENEMIES)) {
      for (let i = 0; i < 500; i++) {
        const w = rollWindow(def.blockWindow);
        expect(w).toBeGreaterThanOrEqual(AI.windowEarliest);
        expect(w + def.blockWindow).toBeLessThanOrEqual(1);
      }
    }
  });

  test('a tap in the window is a perfect block: the blow lands at once, stopped, and opens a counter', () => {
    const { g, actor } = duel();
    run(g, insideWindow);
    g.block();
    expect(actor.charge).toBeNull(); // no waiting for the bar to fill
    expect(g.s.morale).toBe(PLAYER.morale - perfectHit);
    expect(g.s.counter).toBeGreaterThan(0);
    g.release();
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
    expect(g.s.counter).toBeGreaterThan(0);
    run(g, PLAYER.counterTime + 0.02);
    expect(g.s.counter).toBe(0);
  });

  test('holding Space softens the blow, but opens no counter', () => {
    const { g, actor } = duel();
    g.block(); // raised early and held
    run(g, G.attackTime + 0.05);
    expect(actor.charge).toBeNull();
    expect(g.s.morale).toBe(PLAYER.morale - guardedHit);
    expect(g.s.counter).toBe(0);
  });

  test("the sword can't swing while the shield is held", () => {
    const { g, actor } = duel();
    actor.charge = null;
    actor.cd = 99; // keep her still
    g.block();
    g.attack();
    expect(actor.morale).toBe(G.morale);
    g.release();
    g.attack();
    expect(actor.morale).toBe(G.morale - PLAYER.glancingDamage);
  });

  test('mashing Space does not get a perfect block', () => {
    const { g, actor } = duel();
    run(g, beforeWindow);
    g.block();
    g.release();
    run(g, insideWindow - beforeWindow);
    g.block(); // in the window, but too soon after the last press
    expect(actor.charge).not.toBeNull();
    run(g, G.attackTime);
    expect(g.s.morale).toBe(PLAYER.morale - guardedHit); // still held, so a plain block
  });

  test('a tap after the window is no perfect block', () => {
    const { g, actor } = duel();
    run(g, afterWindow);
    g.block();
    g.release();
    expect(actor.charge).not.toBeNull();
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

  /** Perfect-block the goblin's blow and let go of Space, so the kick chance is open. */
  const perfectBlock = (g: Game) => {
    run(g, insideWindow);
    g.block();
    g.release();
  };

  test('a tap right after a perfect block kicks her back a tile', () => {
    const { g, actor, goblin } = duel();
    perfectBlock(g);
    g.block();
    expect(goblin.x).toBe(4);
    expect(actor.stun).toBe(0);
    expect(actor.morale).toBe(G.morale);
    expect(g.s.counter).toBe(0); // the kick uses up the counter
  });

  test('a kick into a wall hurts and stuns her for 1.5 s', () => {
    const { g, actor, goblin } = duel();
    g.player.x = 3;
    goblin.x = 4; // tile 5 behind her is wall
    perfectBlock(g);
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

  test('after the 2 s window Space is a plain block again', () => {
    const { g, goblin } = duel();
    perfectBlock(g);
    run(g, PLAYER.counterTime + 0.05);
    g.block();
    expect(goblin.x).toBe(3);
    expect(g.s.guard).toBe(true);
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
    perfectBlock(g);
    g.block(); // kick into the wall: stunned
    g.release();
    run(g, PLAYER.attackCooldown);
    const before = actor.morale;
    g.attack();
    const dealt = before - actor.morale;
    expect(dealt).toBeGreaterThanOrEqual(PLAYER.damage[0]);
    expect(dealt).toBeLessThanOrEqual(PLAYER.damage[1]);
  });

  test('a defeated enemy is gone at once: her attack never lands', () => {
    const { g, actor, goblin } = duel();
    actor.morale = 1;
    run(g, insideWindow); // her bar is well on its way
    g.attack();
    expect(g.s.entities).not.toContain(goblin);
    run(g, G.attackTime * 2);
    expect(g.s.morale).toBe(PLAYER.morale);
  });

  test('when one flees, another right behind her falters before stepping in', () => {
    const l = parseLevel(`name: Queue\nfacing: E\nmap:\n########\n#.@GG..#\n#>######`);
    const g = new Game(l);
    const [front, back] = g.s.entities.filter((e) => e.kind === 'goblin');
    g.s.actors.set(front.id, { morale: 1, cd: 99, charge: null, stun: 0, win: WIN, alert: 3 });
    g.s.actors.get(back.id)!.cd = 0;
    g.attack();
    run(g, AI.falter - 0.1);
    expect(back.x).toBe(4); // still hanging back
    run(g, 1);
    expect(back.x).toBe(3); // then she comes on
  });

  test('morale at zero ends the run', () => {
    const { g } = duel();
    g.s.morale = 1;
    run(g, G.attackTime + 0.05);
    expect(g.s.over).toBe('lose');
  });
});
