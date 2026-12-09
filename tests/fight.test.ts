import { afterEach, describe, expect, test, vi } from 'vitest';
import { ENEMIES, FIGHT, PLAYER } from '../src/game/content';
import { Fight } from '../src/game/fight';
import { Game } from '../src/game/game';
import { parseLevel } from '../src/world/level';

const G = ENEMIES.goblin;
/** A fight with `n` goblins and a player with `hp` morale. */
function fight(n: number, hp = PLAYER.morale) {
  const me = { hp };
  const f = new Fight('goblin', n, { get: () => me.hp, set: (v) => (me.hp = v) });
  return { f, me };
}
/** Run the fight's clock in small steps. */
const run = (f: Fight, seconds: number) => {
  for (let t = 0; t < seconds - 1e-9; t += 0.01) f.tick(0.01);
};
/** Run until it's the player's turn (or 30 s pass). */
const untilReady = (f: Fight) => {
  for (let t = 0; t < 30 && !f.ready && !f.over; t += 0.01) f.tick(0.01);
};
const fill = (speed: number) => (FIGHT.turnSeconds * 10) / speed;

afterEach(() => vi.restoreAllMocks());

describe('a fight', () => {
  test('has 1 to 3 enemies of the kind, on distinct spots, named A, B, C when there are several', () => {
    expect(fight(1).f.foes.map((q) => q.name)).toEqual([G.name]);
    const three = fight(3).f;
    expect(three.foes.map((q) => q.name)).toEqual([`${G.name} A`, `${G.name} B`, `${G.name} C`]);
    expect(new Set(three.foes.map((q) => q.spot)).size).toBe(3);
    expect(fight(9).f.foes.length).toBe(FIGHT.maxEnemies);
  });

  test('an enemy attacks when her gauge fills, and every gauge waits while it plays out', () => {
    const { f, me } = fight(1);
    f.foes[0].gauge = 0;
    f.playerGauge = 0;
    run(f, fill(G.speed) - 0.05);
    expect(me.hp).toBe(PLAYER.morale);
    run(f, 0.1);
    expect(me.hp).toBe(PLAYER.morale - G.damage);
    expect(f.foes[0].gauge).toBe(0);
    const g = f.playerGauge;
    run(f, FIGHT.actionTime - 0.05);
    expect(f.playerGauge).toBe(g);
  });

  test('time keeps running while the player chooses: enemies still attack', () => {
    const { f, me } = fight(1);
    untilReady(f);
    expect(f.ready).toBe(true);
    run(f, fill(G.speed) + FIGHT.actionTime);
    expect(me.hp).toBeLessThan(PLAYER.morale);
  });

  test('Attack hits for the player’s damage; at 0 morale she runs, and with nobody left the fight is won', () => {
    const { f } = fight(2);
    f.foes.forEach((q) => (q.gauge = 0));
    const [a, b] = f.foes;
    untilReady(f);
    a.morale = 1;
    f.attack(a.id);
    expect(f.foes).toEqual([b]);
    expect(f.ready).toBe(false);
    expect(f.over).toBe(null);
    untilReady(f);
    const before = b.morale;
    f.attack(b.id);
    expect(before - b.morale).toBeGreaterThanOrEqual(Math.min(before, PLAYER.damage[0]));
    b.morale = 0;
    untilReady(f);
    b.morale = 1;
    f.attack(b.id);
    expect(f.over).toBe('won');
  });

  test('nothing happens out of turn', () => {
    const { f } = fight(1);
    f.playerGauge = 0.5;
    const m = f.foes[0].morale;
    f.attack(f.foes[0].id);
    f.defend();
    f.flee();
    expect(f.foes[0].morale).toBe(m);
    expect(f.defending).toBe(false);
    expect(f.over).toBe(null);
  });

  test('Defend halves the damage (rounded up) until the player’s next turn', () => {
    const { f, me } = fight(1);
    untilReady(f);
    f.defend();
    f.foes[0].gauge = 1;
    run(f, FIGHT.actionTime);
    f.tick(0.01);
    expect(PLAYER.morale - me.hp).toBe(Math.ceil(G.damage / 2));
    untilReady(f);
    expect(f.defending).toBe(false);
  });

  test('Flee gets away or loses the turn', () => {
    const { f } = fight(1);
    untilReady(f);
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    f.flee();
    expect(f.over).toBe(null);
    expect(f.ready).toBe(false);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    untilReady(f);
    f.flee();
    expect(f.over).toBe('fled');
  });

  test('the player is beaten at 0 morale', () => {
    const { f, me } = fight(1, 1);
    f.foes[0].gauge = 1;
    f.tick(0.01);
    expect(me.hp).toBe(0);
    expect(f.over).toBe('lost');
  });

  test('the timeline puts a choosing player first and quicker fighters more often', () => {
    const { f } = fight(1);
    f.playerGauge = 1;
    f.foes[0].gauge = 0;
    const t = f.timeline(10);
    expect(t[0]).toEqual({ who: 'player' });
    const mine = t.filter((x) => x.who === 'player').length;
    // The player is faster than a goblin, so she gets more of the next turns.
    expect(PLAYER.speed).toBeGreaterThan(G.speed);
    expect(mine).toBeGreaterThan(t.length - mine);
  });
});

describe('fights on the map', () => {
  const corridor = () => parseLevel(`name: Hall\nfacing: E\nmap:\n#######\n#.@G..#\n#>#####`);

  test('bumping an enemy starts a fight with 1 to 3 of her kind; the map waits', () => {
    const g = new Game(corridor());
    g.step(0);
    const f = g.s.fight!;
    expect(g.s.mode).toBe('fight');
    expect(f.kind).toBe('goblin');
    expect(f.foes.length).toBeGreaterThanOrEqual(1);
    expect(f.foes.length).toBeLessThanOrEqual(3);
    expect(g.paused).toBe(true);
    g.step(0);
    expect(g.player.x).toBe(2);
  });

  test('winning sends the enemy off the map', () => {
    const g = new Game(corridor());
    g.step(0);
    const f = g.s.fight!;
    for (const q of f.foes) q.morale = 1;
    for (let i = 0; i < 10 && !f.over; i++) {
      for (let t = 0; t < 30 && !f.ready; t += 0.01) g.tick(0.01);
      f.attack(f.foes[0].id);
    }
    g.tick(0.01);
    expect(g.s.mode).toBe('walk');
    expect(g.s.fight).toBe(null);
    expect(g.s.entities.some((e) => e.kind === 'goblin')).toBe(false);
  });

  test('after fleeing, the enemy stands dazed and does not start another fight at once', () => {
    const g = new Game(corridor());
    g.step(0);
    const f = g.s.fight!;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    for (let t = 0; t < 30 && !f.ready; t += 0.01) g.tick(0.01);
    f.flee();
    g.tick(0.01);
    expect(g.s.mode).toBe('walk');
    for (let t = 0; t < FIGHT.fleeDaze - 0.2; t += 0.05) g.tick(0.05);
    expect(g.s.fight).toBe(null);
    expect(g.s.entities.some((e) => e.kind === 'goblin')).toBe(true);
  });

  test('an enemy who catches up with the player starts a fight', () => {
    const g = new Game(parseLevel(`name: Line\nfacing: E\nmap:\n#######\n#@...S#\n#>#####`));
    for (let t = 0; t < 20 && !g.s.fight; t += 0.05) g.tick(0.05);
    expect(g.s.fight?.kind).toBe('slime');
  });

  test('losing a fight ends the game', () => {
    const g = new Game(corridor());
    g.s.morale = 1;
    g.step(0);
    const f = g.s.fight!;
    f.foes[0].gauge = 1;
    g.tick(0.01);
    expect(g.s.over).toBe('lose');
  });
});

describe('choosing while someone else acts', () => {
  test('a command chosen while an enemy’s blow plays out is carried out right after it', () => {
    const { f } = fight(1);
    f.playerGauge = 1;
    f.foes[0].gauge = 1;
    f.tick(0.01); // she attacks: her blow plays out
    expect(f.busy).toBeGreaterThan(0);
    expect(f.ready).toBe(true);
    const m = f.foes[0].morale;
    f.attack(f.foes[0].id);
    expect(f.ready).toBe(false); // chosen: the menu closes
    expect(f.foes[0].morale).toBe(m); // not yet
    run(f, FIGHT.actionTime + 0.05);
    expect(f.foes[0].morale).toBeLessThan(m);
  });
});
