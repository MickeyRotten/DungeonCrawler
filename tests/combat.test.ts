import { describe, expect, test } from 'vitest';
import { AI, ENEMIES, PLAYER } from '../src/game/content';
import { Game, chargeOf, inWindow, newActor, type Actor } from '../src/game/game';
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
const S = ENEMIES.slime;

/** A game on `map` (the player facing east), with the first goblin already winding up. */
function duel(map = level) {
  const g = new Game(map);
  const goblin = g.s.entities.find((e) => e.kind === 'goblin')!;
  const p = g.player;
  g.s.actors.set(goblin.id, { ...newActor(G.morale), cd: 0, charge: 0, aimX: p.x, aimZ: p.z });
  return { g, actor: g.s.actors.get(goblin.id)!, goblin };
}
const corridor = (row: string) => parseLevel(`name: Hall\nfacing: E\nmap:\n${'#'.repeat(row.length)}\n${row}\n#>${'#'.repeat(row.length - 2)}`);

/** Run the clock in small steps. */
const run = (g: Game, seconds: number) => {
  for (let t = 0; t < seconds - 1e-9; t += 0.01) g.tick(0.01);
};
/** Run the clock until she is in her parry window (or give up after 5 s). */
const untilWindow = (g: Game, a: Actor) => {
  for (let t = 0; t < 5 && !inWindow(a, G.attackTime, G.parryWindow); t += 0.01) g.tick(0.01);
};
/** Parry her next blow. */
const parry = (g: Game, a: Actor) => {
  untilWindow(g, a);
  g.attack();
};
const inside = G.attackTime - G.parryWindow / 2;
const before = G.attackTime - G.parryWindow - 0.08;

describe('her attack', () => {
  test('a blow lands when the bar fills', () => {
    const { g } = duel();
    run(g, G.attackTime - 0.05);
    expect(g.s.morale).toBe(PLAYER.morale);
    run(g, 0.1);
    expect(g.s.morale).toBe(PLAYER.morale - G.damage);
  });

  test('the bar fills at a steady speed', () => {
    const a = { ...newActor(1), charge: G.attackTime / 2 };
    expect(chargeOf(a, G.attackTime)).toBeCloseTo(0.5);
  });

  test('the window is the end of the bar, the last parry-window seconds', () => {
    const a = newActor(1);
    a.charge = G.attackTime - G.parryWindow - 0.01;
    expect(inWindow(a, G.attackTime, G.parryWindow)).toBe(false);
    a.charge = G.attackTime - G.parryWindow + 0.01;
    expect(inWindow(a, G.attackTime, G.parryWindow)).toBe(true);
    a.charge = null;
    expect(inWindow(a, G.attackTime, G.parryWindow)).toBe(false);
  });

  test('the goblin and the slime wind up as set, with a 0.15 s window', () => {
    expect(G.attackTime).toBe(0.35);
    expect(S.attackTime).toBe(0.5);
    expect(G.parryWindow).toBe(0.15);
    expect(S.parryWindow).toBe(0.15);
  });

  test('her pause after a blow is between her shortest and longest', () => {
    for (let i = 0; i < 40; i++) {
      const { g, actor } = duel();
      run(g, G.attackTime + 0.01);
      expect(actor.charge).toBeNull();
      expect(actor.cd).toBeGreaterThan(G.pauseMin - 0.02);
      expect(actor.cd).toBeLessThanOrEqual(G.pauseMax);
    }
  });

  test('she starts almost at once after stepping up', () => {
    expect(AI.firstAttackDelay).toBeLessThanOrEqual(0.1);
  });
});

describe('attack and parry', () => {
  test('a swing that starts in the window parries: no damage either way, one pip filled', () => {
    const { g, actor } = duel();
    run(g, inside);
    g.attack();
    expect(actor.charge).toBeNull();
    expect(actor.stagger).toBe(1);
    expect(actor.morale).toBe(G.morale);
    run(g, 0.5);
    expect(g.s.morale).toBe(PLAYER.morale);
  });

  test('a swing before the window hits for 2–4, and her blow still lands', () => {
    const { g, actor } = duel();
    run(g, before);
    g.attack();
    const dealt = G.morale - actor.morale;
    expect(dealt).toBeGreaterThanOrEqual(PLAYER.damage[0]);
    expect(dealt).toBeLessThanOrEqual(PLAYER.damage[1]);
    expect(actor.stagger).toBe(0);
    run(g, G.attackTime);
    expect(g.s.morale).toBe(PLAYER.morale - G.damage);
  });

  test('a swing during her pause just hits', () => {
    const { g, actor } = duel();
    actor.charge = null;
    actor.cd = 99;
    g.attack();
    expect(actor.morale).toBeLessThan(G.morale);
    expect(actor.stagger).toBe(0);
  });

  test('the sword needs 0.7 s between swings', () => {
    const { g, actor } = duel();
    actor.charge = null;
    actor.cd = 99;
    g.attack();
    const after = actor.morale;
    g.attack();
    expect(actor.morale).toBe(after);
    run(g, PLAYER.attackCooldown);
    g.attack();
    expect(actor.morale).toBeLessThan(after);
  });
});

describe('stagger', () => {
  test('three parries stagger her for 2 s: no attacks, no moving', () => {
    const { g, actor, goblin } = duel();
    for (let i = 0; i < G.stagger; i++) parry(g, actor);
    expect(actor.staggered).toBe(PLAYER.staggerTime);
    g.player.x = 1; // even with the player out of reach, she stays put
    run(g, PLAYER.staggerTime - 0.05);
    expect(actor.charge).toBeNull();
    expect(goblin.x).toBe(3);
    expect(g.s.morale).toBe(PLAYER.morale);
    run(g, 0.1);
    expect(actor.staggered).toBe(0);
    expect(actor.stagger).toBe(0); // the pips empty
  });

  test('a staggered enemy takes triple damage', () => {
    const { g, actor } = duel();
    actor.charge = null;
    actor.cd = 99;
    actor.staggered = PLAYER.staggerTime;
    g.attack();
    const dealt = G.morale - actor.morale;
    expect(dealt).toBeGreaterThanOrEqual(PLAYER.damage[0] * PLAYER.staggerMultiplier);
    expect(dealt).toBeLessThanOrEqual(PLAYER.damage[1] * PLAYER.staggerMultiplier);
    expect(g.staggeredAhead).toBe(true);
  });

  test('pips come from each enemy: one with a single pip staggers on the first parry', () => {
    const old = G.stagger;
    G.stagger = 1;
    try {
      const { g, actor } = duel();
      parry(g, actor);
      expect(actor.staggered).toBe(PLAYER.staggerTime);
    } finally {
      G.stagger = old;
    }
  });
});

describe('kick', () => {
  test('a staggered enemy flies 3 tiles when nothing is in the way, and takes no damage', () => {
    const { g, actor, goblin } = duel(corridor('#.@G.....#'));
    actor.staggered = PLAYER.staggerTime;
    g.kick();
    expect(goblin.x).toBe(3 + PLAYER.flyTiles);
    expect(actor.morale).toBe(G.morale);
    expect(actor.staggered).toBe(0); // flying ends the stagger
  });

  test('flying into a wall deals 6', () => {
    const { g, actor, goblin } = duel();
    actor.staggered = PLAYER.staggerTime;
    g.kick();
    expect(goblin.x).toBe(4);
    expect(actor.morale).toBe(G.morale - PLAYER.flyWallDamage);
  });

  test('flying into another enemy hurts both for 4', () => {
    const { g, actor, goblin } = duel(corridor('#.@G.S..#'));
    const slime = g.s.entities.find((e) => e.kind === 'slime')!;
    actor.staggered = PLAYER.staggerTime;
    g.kick();
    expect(goblin.x).toBe(4);
    expect(actor.morale).toBe(G.morale - PLAYER.flyEnemyDamage);
    expect(g.s.actors.get(slime.id)!.morale).toBe(S.morale - PLAYER.flyEnemyDamage);
  });

  test('a kick shoves a kickable enemy back a tile, then needs 2 s before the next', () => {
    const { g, actor, goblin } = duel(corridor('#.@G...#'));
    g.kick();
    expect(goblin.x).toBe(4);
    expect(actor.charge).toBeNull();
    goblin.x = 3;
    g.kick();
    expect(goblin.x).toBe(3); // too soon
    run(g, PLAYER.kickCooldown);
    actor.cd = 99;
    g.kick();
    expect(goblin.x).toBe(4);
  });

  test('a shove into a wall hurts and stuns her for 1.5 s', () => {
    const { g, actor, goblin } = duel();
    goblin.x = 4;
    g.player.x = 3;
    g.kick();
    expect(goblin.x).toBe(4);
    expect(actor.morale).toBe(G.morale - PLAYER.bashDamage);
    expect(actor.stun).toBe(PLAYER.stunTime);
    run(g, PLAYER.stunTime - 0.05);
    expect(actor.charge).toBeNull();
    expect(g.s.morale).toBe(PLAYER.morale);
  });

  test("an enemy who isn't kickable doesn't budge, and the kick costs nothing", () => {
    G.kickable = false;
    try {
      const { g, goblin } = duel(corridor('#.@G...#'));
      g.kick();
      expect(goblin.x).toBe(3);
      expect(g.s.kickCd).toBe(0);
    } finally {
      G.kickable = true;
    }
  });

  test('but staggered, even she flies', () => {
    G.kickable = false;
    try {
      const { g, actor, goblin } = duel(corridor('#.@G.....#'));
      actor.staggered = PLAYER.staggerTime;
      g.kick();
      expect(goblin.x).toBe(6);
    } finally {
      G.kickable = true;
    }
  });
});

describe('dodging', () => {
  test('her blow hits the tile she aimed at: stepping away at any point of the wind-up is safe', () => {
    for (const when of [0.01, before, inside]) {
      const { g, actor } = duel();
      run(g, when);
      g.step(2);
      run(g, G.attackTime);
      expect(g.s.morale).toBe(PLAYER.morale);
      expect(actor.charge).toBeNull(); // she swung at nothing
    }
  });

  test('a miss says so', () => {
    let dodged = 0;
    const g = new Game(level, { dodged: () => dodged++ });
    const goblin = g.s.entities.find((e) => e.kind === 'goblin')!;
    g.s.actors.set(goblin.id, { ...newActor(G.morale), cd: 0, charge: 0, aimX: g.player.x, aimZ: g.player.z });
    g.step(2);
    run(g, G.attackTime);
    expect(dodged).toBe(1);
    expect(g.s.log[0]).toContain('empty air');
  });

  test('stepping away and back before her blow lands still gets you hit', () => {
    const { g } = duel();
    g.step(2);
    g.step(0);
    run(g, G.attackTime);
    expect(g.s.morale).toBe(PLAYER.morale - G.damage);
  });

  test('when she starts winding up, she aims where the player stands', () => {
    const g = new Game(level);
    const goblin = g.s.entities.find((e) => e.kind === 'goblin')!;
    const a = g.s.actors.get(goblin.id)!;
    a.cd = 0;
    a.alert = 3;
    g.tick(0.01);
    expect(a.charge).not.toBeNull();
    expect([a.aimX, a.aimZ]).toEqual([g.player.x, g.player.z]);
  });
});

describe('the rest', () => {
  test('a defeated enemy is gone at once: her attack never lands', () => {
    const { g, actor, goblin } = duel();
    actor.morale = 1;
    run(g, before);
    g.attack();
    expect(g.s.entities).not.toContain(goblin);
    run(g, G.attackTime * 2);
    expect(g.s.morale).toBe(PLAYER.morale);
  });

  test('when one flees, another right behind her falters before stepping in', () => {
    const l = parseLevel(`name: Queue\nfacing: E\nmap:\n########\n#.@GG..#\n#>######`);
    const g = new Game(l);
    const [front, back] = g.s.entities.filter((e) => e.kind === 'goblin');
    g.s.actors.set(front.id, { ...newActor(1), cd: 99, alert: 3 });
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
