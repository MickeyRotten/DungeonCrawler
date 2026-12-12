import { describe, expect, test } from 'vitest';
import { Battle, stageMul, statOf, type Beat } from '../src/battle/battle';
import { BATTLE, ITEMS, MONSTERS, MOVES, PARTNER, BACK_SPRITES } from '../src/battle/content';
import { ENEMY_DATA } from '../src/data/data';

/** Random numbers from a list, then `rest` for ever after. */
const seq = (list: number[], rest = 0.5) => {
  let i = 0;
  return () => (i < list.length ? list[i++] : rest);
};
const says = (beats: Beat[]) => beats.filter((b) => b.type === 'say').map((b) => (b as { text: string }).text);
const of = <T extends Beat['type']>(beats: Beat[], type: T) => beats.filter((b): b is Extract<Beat, { type: T }> => b.type === type);

describe('battle content', () => {
  test('every fighter has battle numbers, a name and picture in the enemy data, and four known moves', () => {
    for (const [kind, def] of Object.entries(MONSTERS)) {
      expect(ENEMY_DATA[kind], kind).toBeTruthy();
      expect(def.moves).toHaveLength(4);
      for (const m of def.moves) expect(MOVES[m], m).toBeTruthy();
    }
    expect(BACK_SPRITES[PARTNER]).toBeTruthy();
  });
});

describe('a battle', () => {
  test('stages multiply a stat up and down evenly', () => {
    expect(stageMul(0)).toBe(1);
    expect(stageMul(1)).toBe(1.5);
    expect(stageMul(-1)).toBeCloseTo(2 / 3);
    expect(stageMul(2) * stageMul(-2)).toBeCloseTo(1);
  });

  test('the faster fighter moves first', () => {
    // Goblin (speed 7) outruns the slime (speed 4).
    const b = new Battle('goblin', 'slime', () => 0.5);
    const moves = of(b.turn({ type: 'move', move: 'bonk' }), 'move');
    expect(moves.map((m) => m.side)).toEqual(['you', 'foe']);
  });

  test('a slowed fighter can lose the lead', () => {
    const b = new Battle('goblin', 'slime', () => 0.5);
    b.you.stages.speed = -3; // 7 × 0.4 = 2.8, slower than the slime's 4
    const moves = of(b.turn({ type: 'move', move: 'bonk' }), 'move');
    expect(moves[0].side).toBe('foe');
  });

  test('a hit takes power × attack / defence, within the spread, off her morale', () => {
    // rng: foe's choice, then for the goblin: accuracy, crit, spread (1 = full damage).
    const b = new Battle('goblin', 'slime', seq([0, 0, 0.99, 0.999999]));
    const hits = of(b.turn({ type: 'move', move: 'bonk' }), 'hit');
    const full = Math.round((MOVES.bonk.power * MONSTERS.goblin.attack) / MONSTERS.slime.defence);
    expect(hits[0]).toMatchObject({ side: 'foe', damage: full, crit: false });
    expect(b.foe.morale).toBe(MONSTERS.slime.morale - full);
    expect(b.you.uses.bonk).toBe(MOVES.bonk.uses - 1);
  });

  test('a miss does nothing but say so', () => {
    const b = new Battle('goblin', 'slime', seq([0, 0.999]));
    const beats = b.turn({ type: 'move', move: 'bonk' });
    expect(of(beats, 'miss')[0].side).toBe('you');
    expect(b.foe.morale).toBe(MONSTERS.slime.morale);
  });

  test('stats stop at the limit, and the move says so', () => {
    const b = new Battle('goblin', 'slime', () => 0.5);
    b.foe.stages.defence = -BATTLE.maxStage;
    const beats = b.turn({ type: 'move', move: 'taunt' });
    expect(of(beats, 'stat').find((s) => s.side === 'foe')!.by).toBe(0);
    expect(b.foe.stages.defence).toBe(-BATTLE.maxStage);
    expect(says(beats).some((t) => t.includes("won't go any lower"))).toBe(true);
  });

  test('lowering her guard makes the next hit harder', () => {
    const b = new Battle('goblin', 'slime', () => 0.5);
    const before = statOf(b.foe, 'defence');
    b.turn({ type: 'move', move: 'taunt' });
    expect(statOf(b.foe, 'defence')).toBeLessThan(before);
  });

  test('a move with no uses left is refused and the turn is not spent', () => {
    const b = new Battle('goblin', 'slime', () => 0.5);
    b.you.uses.swing = 0;
    expect(b.canUse('swing')).toBe(false);
    const beats = b.turn({ type: 'move', move: 'swing' });
    expect(of(beats, 'move')).toHaveLength(0);
    expect(b.round).toBe(1);
  });

  test('an item goes before the wild one, heals, and is used up', () => {
    const b = new Battle('goblin', 'slime', () => 0.5);
    b.you.morale = 5;
    const beats = b.turn({ type: 'item', item: 'courage' });
    expect(beats.findIndex((x) => x.type === 'heal')).toBeLessThan(beats.findIndex((x) => x.type === 'move'));
    expect(b.bag.courage).toBe(ITEMS.courage.count - 1);
    expect(of(beats, 'heal')[0].amount).toBe(ITEMS.courage.heal);
  });

  test('healing never goes past full', () => {
    const b = new Battle('goblin', 'slime', () => 0.5);
    b.you.morale = b.you.maxMorale - 3;
    b.turn({ type: 'item', item: 'courage' });
    expect(b.you.morale).toBeLessThanOrEqual(b.you.maxMorale);
  });

  test('the faster one always gets away; the slower one only sometimes', () => {
    const fast = new Battle('goblin', 'slime', () => 0.99);
    expect(of(fast.turn({ type: 'run' }), 'end')[0].result).toBe('fled');
    expect(fast.over).toBe('fled');

    const slow = new Battle('goblin', 'slime', () => 0.99);
    slow.you.stages.speed = -3;
    const beats = slow.turn({ type: 'run' });
    expect(of(beats, 'run')[0].ok).toBe(false);
    expect(slow.over).toBe(null);
    expect(of(beats, 'move')[0].side).toBe('foe'); // she gets her turn
  });

  test('talking may fluster her: her attack drops', () => {
    const b = new Battle('goblin', 'slime', () => 0.1);
    b.turn({ type: 'talk' });
    expect(b.foe.stages.attack).toBe(-1);
    const c = new Battle('goblin', 'slime', () => 0.99);
    c.turn({ type: 'talk' });
    expect(c.foe.stages.attack).toBe(0);
  });

  test('at 0 morale she runs off and the battle ends; a knocked-out fighter acts no more', () => {
    const b = new Battle('goblin', 'slime', () => 0.5);
    b.foe.morale = 1;
    const beats = b.turn({ type: 'move', move: 'bonk' });
    expect(of(beats, 'faint')[0].side).toBe('foe');
    expect(of(beats, 'end')[0].result).toBe('won');
    expect(of(beats, 'move')).toHaveLength(1); // she never got to act
    expect(b.turn({ type: 'move', move: 'bonk' })).toEqual([]);

    const l = new Battle('goblin', 'slime', () => 0.5);
    l.you.morale = 1;
    l.you.stages.speed = -3;
    expect(of(l.turn({ type: 'move', move: 'bonk' }), 'end')[0].result).toBe('lost');
  });

  test('the wild one does not heal at full morale or push a stat past its limit', () => {
    for (let i = 0; i < 50; i++) {
      const b = new Battle('goblin', 'slime', () => i / 50);
      expect(b.foeChoice()).not.toBe('slurp');
      b.you.stages.speed = -BATTLE.maxStage;
      b.you.stages.attack = -BATTLE.maxStage;
      expect(b.foeChoice()).toBe('hug');
    }
  });
});
