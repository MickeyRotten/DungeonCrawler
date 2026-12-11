import { afterEach, describe, expect, test, vi } from 'vitest';
import { CARDS, ENEMIES, FIGHT, PLAYER } from '../src/game/content';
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
/** Run until the player's turn comes round again and nothing is playing out (or 30 s pass). */
const untilMyTurn = (f: Fight) => {
  for (let t = 0; t < 30 && !(f.phase === 'player' && f.busy === 0 && !f.pending) && !f.over; t += 0.01) f.tick(0.01);
};

afterEach(() => vi.restoreAllMocks());

describe('a card fight', () => {
  test('has 1 to 3 enemies of the kind, on distinct spots, named A, B, C when there are several', () => {
    expect(fight(1).f.foes.map((q) => q.name)).toEqual([G.name]);
    const three = fight(3).f;
    expect(three.foes.map((q) => q.name)).toEqual([`${G.name} A`, `${G.name} B`, `${G.name} C`]);
    expect(new Set(three.foes.map((q) => q.spot)).size).toBe(3);
    expect(fight(9).f.foes.length).toBe(FIGHT.maxEnemies);
  });

  test('starts on the player’s turn with full energy, and nobody acts while she thinks', () => {
    const { f, me } = fight(3);
    expect(f.phase).toBe('player');
    expect(f.energy).toBe(FIGHT.energy);
    expect(f.ready).toBe(true);
    run(f, 30);
    expect(me.hp).toBe(PLAYER.morale);
    expect(f.phase).toBe('player');
  });

  test('every card costs 1 energy; with none left the turn ends and each enemy attacks', () => {
    const { f, me } = fight(2);
    for (const q of f.foes) q.morale = 99;
    for (let i = 0; i < FIGHT.energy; i++) {
      expect(f.canPlay('stab')).toBe(true);
      f.play('stab', f.foes[0].id);
      run(f, FIGHT.actionTime);
    }
    expect(f.energy).toBe(0);
    expect(f.canPlay('stab')).toBe(false);
    run(f, 0.05);
    expect(f.phase).toBe('enemies');
    untilMyTurn(f);
    expect(me.hp).toBe(PLAYER.morale - 2 * G.damage);
    expect(f.round).toBe(2);
    expect(f.energy).toBe(FIGHT.energy);
  });

  test('Stab hits one enemy; at 0 morale she runs, and with nobody left the fight is won', () => {
    const { f } = fight(2);
    const [a, b] = f.foes;
    f.play('stab', a.id);
    expect(a.morale).toBe(a.maxMorale - CARDS.stab.damage!);
    expect(b.morale).toBe(b.maxMorale);
    run(f, FIGHT.actionTime);
    a.morale = 1;
    f.play('stab', a.id);
    expect(f.foes).toEqual([b]);
    run(f, FIGHT.actionTime);
    b.morale = 1;
    f.play('stab'); // one left: no need to say who
    expect(f.over).toBe('won');
  });

  test('a card aimed at one needs a target when there are several', () => {
    const { f } = fight(2);
    f.play('stab');
    expect(f.energy).toBe(FIGHT.energy);
  });

  test('Slash hits every enemy for less', () => {
    const { f } = fight(3);
    expect(CARDS.slash.damage!).toBeLessThan(CARDS.stab.damage!);
    f.play('slash');
    for (const q of f.foes) expect(q.morale).toBe(q.maxMorale - CARDS.slash.damage!);
  });

  test('Kick does a little damage and may stun: a stunned enemy skips her next turn', () => {
    const { f, me } = fight(1);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    f.play('kick');
    const q = f.foes[0];
    expect(q.morale).toBe(q.maxMorale - CARDS.kick.damage!);
    expect(q.stunned).toBe(true);
    f.endTurn();
    untilMyTurn(f);
    expect(me.hp).toBe(PLAYER.morale);
    expect(q.stunned).toBe(false);
    // Only for one round: next time she hits.
    f.endTurn();
    untilMyTurn(f);
    expect(me.hp).toBe(PLAYER.morale - G.damage);
  });

  test('a kick that misses the stun leaves her standing', () => {
    const { f } = fight(1);
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    f.play('kick');
    expect(f.foes[0].stunned).toBe(false);
  });

  test('Defend gives block, spent before morale, and gone when the player’s turn comes round', () => {
    const { f, me } = fight(3);
    f.play('defend');
    expect(f.block).toBe(CARDS.defend.block);
    f.endTurn();
    untilMyTurn(f);
    // 3 goblins hit for 3 each: 5 is blocked, the rest gets through.
    expect(PLAYER.morale - me.hp).toBe(3 * G.damage - CARDS.defend.block!);
    expect(f.block).toBe(0);
  });

  test('block left over at the end of the round is gone', () => {
    const { f } = fight(1);
    f.play('defend');
    run(f, FIGHT.actionTime);
    f.play('defend');
    f.endTurn();
    untilMyTurn(f);
    expect(f.block).toBe(0);
  });

  test('nothing happens out of turn', () => {
    const { f } = fight(1);
    f.endTurn();
    run(f, FIGHT.turnBeat + 0.01);
    expect(f.phase).toBe('enemies');
    const m = f.foes[0].morale;
    f.play('stab');
    f.play('defend');
    f.flee();
    expect(f.foes[0].morale).toBe(m);
    expect(f.block).toBe(0);
    expect(f.over).toBe(null);
  });

  test('Flee gets away or ends the turn', () => {
    const { f } = fight(1);
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    f.flee();
    expect(f.over).toBe(null);
    expect(f.phase).toBe('enemies');
    untilMyTurn(f);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    f.flee();
    expect(f.over).toBe('fled');
  });

  test('the player is beaten at 0 morale', () => {
    const { f, me } = fight(1, 1);
    f.endTurn();
    untilMyTurn(f);
    expect(me.hp).toBe(0);
    expect(f.over).toBe('lost');
  });

  test('a card chosen while another plays out is played right after it', () => {
    const { f } = fight(1);
    f.foes[0].morale = 99;
    f.play('stab');
    expect(f.busy).toBeGreaterThan(0);
    f.play('stab');
    expect(f.ready).toBe(false); // chosen: waiting its turn
    expect(f.foes[0].morale).toBe(99 - CARDS.stab.damage!);
    run(f, FIGHT.actionTime + 0.05);
    expect(f.foes[0].morale).toBe(99 - 2 * CARDS.stab.damage!);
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
      for (let t = 0; t < 30 && (!f.ready || f.busy > 0); t += 0.01) g.tick(0.01);
      f.play('stab', f.foes[0].id);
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
    f.endTurn();
    for (let t = 0; t < 10 && !g.s.over; t += 0.01) g.tick(0.01);
    expect(g.s.over).toBe('lose');
  });
});
