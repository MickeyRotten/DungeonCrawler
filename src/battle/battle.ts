// A monster battle, one on one: your fighter (seen from behind) against a wild one.
// Each turn both sides pick an action; using an item, talking and running go first, then
// moves in order of speed. A turn is worked out all at once and handed back as a list of
// beats (a line of text, a hit, a stat change...), which the screen plays out one by one.
// No drawing happens here.

import { ENEMY_DATA } from '../data/data';
import { BATTLE, BTEXT, ITEMS, MONSTERS, MOVE_DEFS, nameOf, type ItemId, type MoveId, type Stat } from './content';

export type Side = 'you' | 'foe';
export type BattleEnd = 'won' | 'lost' | 'fled';

export interface Fighter {
  side: Side;
  kind: string;
  name: string;
  morale: number;
  maxMorale: number;
  base: Record<Stat, number>;
  /** Stat stages, from -BATTLE.maxStage to +BATTLE.maxStage. */
  stages: Record<Stat, number>;
  moves: MoveId[];
  /** Uses left of each of her moves. */
  uses: Partial<Record<MoveId, number>>;
}

/** One thing that happens, for the screen to play out in order. */
export type Beat =
  | { type: 'say'; text: string }
  /** `side` uses a move (she lunges); `move` is its id. */
  | { type: 'move'; side: Side; move: MoveId }
  /** `side` is hit for `damage`, leaving her `morale`. */
  | { type: 'hit'; side: Side; damage: number; crit: boolean; morale: number }
  | { type: 'miss'; side: Side }
  /** `side`'s stat changed by `by` stages (0 when it was already at its limit). */
  | { type: 'stat'; side: Side; stat: Stat; by: number }
  /** `side` got back `amount` morale, leaving her `morale`. */
  | { type: 'heal'; side: Side; amount: number; morale: number }
  /** `side` lost her nerve. */
  | { type: 'faint'; side: Side }
  | { type: 'run'; ok: boolean }
  | { type: 'end'; result: BattleEnd };

/** What the player picks for her fighter this turn. */
export type Action = { type: 'move'; move: MoveId } | { type: 'item'; item: ItemId } | { type: 'talk' } | { type: 'run' };

/** How much a stat is worth at stage n. */
export const stageMul = (n: number) => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));

export function fighter(kind: string, side: Side): Fighter {
  const def = MONSTERS[kind];
  if (!def) throw new Error(`No battle numbers for "${kind}"`);
  return {
    side,
    kind,
    name: nameOf(kind),
    morale: def.morale,
    maxMorale: def.morale,
    base: { attack: def.attack, defence: def.defence, speed: def.speed },
    stages: { attack: 0, defence: 0, speed: 0 },
    moves: [...def.moves],
    uses: Object.fromEntries(def.moves.map((m) => [m, MOVE_DEFS[m].uses])),
  };
}

/** A stat as it counts now, with its stages. */
export const statOf = (f: Fighter, s: Stat) => f.base[s] * stageMul(f.stages[s]);

export class Battle {
  readonly you: Fighter;
  readonly foe: Fighter;
  bag: Record<ItemId, number>;
  over: BattleEnd | null = null;
  round = 1;

  /** `rng` gives numbers from 0 to 1 (Math.random, or a fixed list in tests). */
  constructor(you: string, foe: string, private rng: () => number = Math.random) {
    this.you = fighter(you, 'you');
    this.foe = fighter(foe, 'foe');
    this.bag = Object.fromEntries(Object.entries(ITEMS).map(([id, d]) => [id, d.count])) as Record<ItemId, number>;
  }

  /** The opening lines. */
  intro(): Beat[] {
    return [{ type: 'say', text: BTEXT.appear(this.foe.name) }, { type: 'say', text: BTEXT.sendOut(this.you.name) }];
  }

  canUse(move: MoveId): boolean {
    return (this.you.uses[move] ?? 0) > 0;
  }

  /** Play one turn with the player's choice. Returns what happened, in order. */
  turn(action: Action): Beat[] {
    if (this.over) return [];
    if (action.type === 'move' && !this.canUse(action.move)) return [{ type: 'say', text: BTEXT.noUses }];
    if (action.type === 'item' && !(this.bag[action.item] > 0)) return [];
    const out: Beat[] = [];
    const foeMove = this.foeChoice();

    if (action.type === 'move') {
      // The faster one goes first; on a tie, a coin toss.
      const ys = statOf(this.you, 'speed');
      const fs = statOf(this.foe, 'speed');
      const youFirst = ys > fs || (ys === fs && this.rng() < 0.5);
      const order: [Fighter, MoveId][] = youFirst ? [[this.you, action.move], [this.foe, foeMove]] : [[this.foe, foeMove], [this.you, action.move]];
      for (const [f, m] of order) {
        if (this.over) break;
        this.useMove(f, m, out);
      }
    } else {
      if (action.type === 'item') this.useItem(action.item, out);
      else if (action.type === 'talk') this.talk(out);
      else if (this.run(out)) return out;
      if (!this.over) this.useMove(this.foe, foeMove, out);
    }
    if (!this.over) this.round++;
    return out;
  }

  /** What the wild one does: a hurting move most of the time, never a pointless one. */
  foeChoice(): MoveId {
    const f = this.foe;
    const usable = f.moves.filter((m) => (f.uses[m] ?? 0) > 0);
    if (!usable.length) return f.moves[0];
    const useful = usable.filter((m) => {
      const d = MOVE_DEFS[m];
      if (d.heal) return f.morale < f.maxMorale * 0.6;
      if (d.stat) {
        const who = d.stat.who === 'self' ? f : this.you;
        const next = who.stages[d.stat.stat] + d.stat.by;
        return Math.abs(next) <= BATTLE.maxStage;
      }
      return true;
    });
    const pool = useful.length ? useful : usable;
    const weights = pool.map((m) => (MOVE_DEFS[m].power ? 3 : 1));
    let r = this.rng() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r < 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  private other(f: Fighter): Fighter {
    return f === this.you ? this.foe : this.you;
  }

  private useMove(f: Fighter, move: MoveId, out: Beat[]) {
    const d = MOVE_DEFS[move];
    if ((f.uses[move] ?? 0) > 0) f.uses[move]!--;
    out.push({ type: 'say', text: BTEXT.used(f.name, d.name) }, { type: 'move', side: f.side, move });
    if (this.rng() >= d.accuracy) {
      out.push({ type: 'miss', side: f.side }, { type: 'say', text: BTEXT.missed(f.name) });
      return;
    }
    const target = this.other(f);
    if (d.power) {
      const crit = this.rng() < BATTLE.critChance;
      const roll = BATTLE.spread + (1 - BATTLE.spread) * this.rng();
      const raw = (d.power * statOf(f, 'attack')) / statOf(target, 'defence');
      const damage = Math.max(1, Math.round(raw * roll * (crit ? BATTLE.critMul : 1)));
      target.morale = Math.max(0, target.morale - damage);
      out.push({ type: 'hit', side: target.side, damage, crit, morale: target.morale });
      if (crit) out.push({ type: 'say', text: BTEXT.crit });
      if (target.morale <= 0) return this.faint(target, out);
    }
    if (d.stat) this.changeStat(d.stat.who === 'self' ? f : target, d.stat.stat, d.stat.by, out);
    if (d.heal) this.heal(f, Math.round(f.maxMorale * d.heal), out);
  }

  private changeStat(f: Fighter, stat: Stat, by: number, out: Beat[]) {
    const next = Math.max(-BATTLE.maxStage, Math.min(BATTLE.maxStage, f.stages[stat] + by));
    const moved = next - f.stages[stat];
    f.stages[stat] = next;
    out.push({ type: 'stat', side: f.side, stat, by: moved });
    out.push({ type: 'say', text: moved ? BTEXT.stat(f.name, stat, moved) : BTEXT.statMax(f.name, stat, by) });
  }

  private heal(f: Fighter, n: number, out: Beat[]) {
    const amount = Math.min(n, f.maxMorale - f.morale);
    if (amount <= 0) {
      out.push({ type: 'say', text: BTEXT.fullAlready(f.name) });
      return;
    }
    f.morale += amount;
    out.push({ type: 'heal', side: f.side, amount, morale: f.morale }, { type: 'say', text: BTEXT.healed(f.name, amount) });
  }

  private useItem(item: ItemId, out: Beat[]) {
    this.bag[item]--;
    out.push({ type: 'say', text: BTEXT.item(this.you.name, ITEMS[item].name) });
    this.heal(this.you, ITEMS[item].heal, out);
  }

  /** Charm her: she answers with one of her lines, and may be flustered (attack down). */
  private talk(out: Beat[]) {
    out.push({ type: 'say', text: BTEXT.talk(this.you.name) });
    const lines = ENEMY_DATA[this.foe.kind]?.bump ?? [];
    if (lines.length) out.push({ type: 'say', text: lines[Math.floor(this.rng() * lines.length)] });
    if (this.rng() < BATTLE.charmChance && this.foe.stages.attack > -BATTLE.maxStage) {
      this.foe.stages.attack--;
      out.push({ type: 'stat', side: 'foe', stat: 'attack', by: -1 }, { type: 'say', text: BTEXT.charmed(this.foe.name) });
    } else out.push({ type: 'say', text: BTEXT.unmoved(this.foe.name) });
  }

  /** Try to run. True if she got away (the battle is over). */
  private run(out: Beat[]): boolean {
    const ok = statOf(this.you, 'speed') >= statOf(this.foe, 'speed') || this.rng() < BATTLE.runChance;
    out.push({ type: 'run', ok }, { type: 'say', text: ok ? BTEXT.runOk : BTEXT.runFail });
    if (ok) {
      this.over = 'fled';
      out.push({ type: 'end', result: 'fled' });
    }
    return ok;
  }

  private faint(f: Fighter, out: Beat[]) {
    out.push({ type: 'faint', side: f.side }, { type: 'say', text: BTEXT.fainted(f.name) });
    this.over = f.side === 'foe' ? 'won' : 'lost';
    out.push({ type: 'say', text: this.over === 'won' ? BTEXT.won(this.you.name) : BTEXT.lost(this.you.name) });
    out.push({ type: 'end', result: this.over });
  }
}
