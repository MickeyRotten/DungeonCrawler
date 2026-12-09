// A turn-based fight (ATB): the player against 1 to FIGHT.maxEnemies enemies of one kind.
// Everyone's turn gauge fills in real time at their speed; an enemy whose gauge fills
// attacks at once, and a player whose gauge fills picks Attack, Defend or Flee. Time keeps
// running while the player chooses. While an action plays out, every gauge waits; a
// command chosen meanwhile is carried out as soon as it is over.
// No drawing happens here: the fight tells its listener what happened.

import { ENEMIES, FIGHT, PLAYER, TEXT } from './content';
import type { Entity, Level } from '../world/level';

/** An enemy in the fight. `id` is her sprite's id in the fight scene. */
export interface Foe {
  id: number;
  kind: string;
  /** Her name in the fight: "Goblin", or "Goblin A", "Goblin B"... when there are several. */
  name: string;
  morale: number;
  maxMorale: number;
  /** Her turn gauge, 0 to 1. */
  gauge: number;
  /** Which of the three spots across the room she stands on: 0 left, 1 middle, 2 right. */
  spot: number;
}

export type FightEnd = 'won' | 'lost' | 'fled';

/** Who takes a turn, in the timeline: the player, or an enemy by id. */
export type Turn = { who: 'player' } | { who: 'foe'; id: number };

/** What the fight reports. Every method is optional. */
export interface FightFeedback {
  /** The player hit an enemy. */
  struck?(id: number, damage: number): void;
  /** An enemy hit the player (for less if the player was defending). */
  attacked?(id: number, damage: number, defended: boolean): void;
  /** An enemy at 0 morale ran off. */
  routed?(id: number): void;
  defended?(): void;
  /** The player tried to flee: away, or caught. */
  fled?(ok: boolean): void;
  /** Something happened worth a line in the log. */
  said?(line: string): void;
}

const rnd = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
/** Seconds to fill a gauge at this speed. */
const fillTime = (speed: number) => (FIGHT.turnSeconds * 10) / speed;
/** The first sprite id in the fight scene, clear of every id on a map. */
export const FOE_ID_BASE = 100000;

export class Fight {
  foes: Foe[];
  playerGauge = FIGHT.playerStart;
  /** True from choosing Defend until the player's next turn comes round. */
  defending = false;
  /** Seconds left of the action playing out now; every gauge waits meanwhile. */
  busy = 0;
  /** A command the player chose while an action was playing out: done when it ends. */
  pending: (() => void) | null = null;
  over: FightEnd | null = null;
  readonly kind: string;

  /**
   * A fight with `count` enemies of `kind`. `morale` reads and changes the player's morale,
   * which lives on in the game after the fight.
   */
  constructor(
    kind: string,
    count: number,
    private morale: { get(): number; set(v: number): void },
    private fb: FightFeedback = {},
  ) {
    this.kind = kind;
    const def = ENEMIES[kind];
    const n = Math.max(1, Math.min(FIGHT.maxEnemies, count));
    const spots = n === 1 ? [1] : n === 2 ? [0, 2] : [0, 1, 2];
    this.foes = spots.map((spot, i) => ({
      id: FOE_ID_BASE + i,
      kind,
      name: n === 1 ? def.name : `${def.name} ${'ABC'[i]}`,
      morale: def.morale,
      maxMorale: def.morale,
      gauge: Math.random() * FIGHT.enemyStartMax,
      spot,
    }));
  }

  /** The player's gauge is full and she hasn't chosen yet: she is choosing what to do. */
  get ready(): boolean {
    return this.over === null && this.playerGauge >= 1 && this.pending === null;
  }

  /** Do the player's command now, or as soon as the action playing out is over. */
  private act(command: () => void) {
    if (this.busy > 0) this.pending = command;
    else command();
  }

  foe(id: number): Foe | undefined {
    return this.foes.find((f) => f.id === id);
  }

  /** Time passes: gauges fill, and an enemy whose gauge is full attacks. */
  tick(dt: number) {
    if (this.over) return;
    if (this.busy > 0) {
      this.busy = Math.max(0, this.busy - dt);
      return;
    }
    if (this.pending) {
      const command = this.pending;
      this.pending = null;
      command();
      return;
    }
    if (this.playerGauge < 1) {
      this.playerGauge = Math.min(1, this.playerGauge + dt / fillTime(PLAYER.speed));
      // The player's turn has come round: her guard drops.
      if (this.playerGauge >= 1) this.defending = false;
    }
    const def = ENEMIES[this.kind];
    for (const f of this.foes) {
      f.gauge = Math.min(1, f.gauge + dt / fillTime(def.speed));
      if (f.gauge >= 1) {
        this.enemyAttack(f);
        return; // one action at a time
      }
    }
  }

  private enemyAttack(f: Foe) {
    const def = ENEMIES[f.kind];
    f.gauge = 0;
    this.busy = FIGHT.actionTime;
    const dmg = this.defending ? Math.ceil(def.damage / 2) : def.damage;
    const left = Math.max(0, this.morale.get() - dmg);
    this.morale.set(left);
    this.fb.attacked?.(f.id, dmg, this.defending);
    this.fb.said?.(TEXT.enemyHit(f.name, dmg, this.defending));
    if (left <= 0) this.over = 'lost';
  }

  /** The player's turn is spent: her gauge empties and the action plays out. */
  private spend(seconds = FIGHT.actionTime) {
    this.playerGauge = 0;
    this.busy = seconds;
  }

  /** Attack the enemy with this id. Does nothing unless it is the player's turn. */
  attack(id: number) {
    if (!this.ready || !this.foe(id)) return;
    this.act(() => this.hit(id));
  }

  private hit(id: number) {
    // She may have run off while the command waited: hit the next one instead.
    const f = this.foe(id) ?? this.foes[0];
    if (!f) return;
    this.spend();
    const dmg = rnd(...PLAYER.damage);
    f.morale = Math.max(0, f.morale - dmg);
    this.fb.struck?.(f.id, dmg);
    this.fb.said?.(TEXT.playerHit(f.name, dmg));
    if (f.morale > 0) return;
    this.foes = this.foes.filter((q) => q !== f);
    this.fb.routed?.(f.id);
    this.fb.said?.(TEXT.routed(f.name));
    if (this.foes.length === 0) this.over = 'won';
  }

  /** Take half damage (rounded up) until the player's next turn. */
  defend() {
    if (!this.ready) return;
    this.act(() => this.guard());
  }

  private guard() {
    this.spend(FIGHT.actionTime / 2);
    this.defending = true;
    this.fb.defended?.();
    this.fb.said?.(TEXT.defend);
  }

  /** Try to run: FIGHT.fleeChance to get away, otherwise the turn is lost. */
  flee() {
    if (!this.ready) return;
    this.act(() => this.run());
  }

  private run() {
    const ok = Math.random() < FIGHT.fleeChance;
    this.spend();
    this.fb.fled?.(ok);
    this.fb.said?.(ok ? TEXT.fleeOk : TEXT.fleeFail);
    if (ok) this.over = 'fled';
  }

  /**
   * The next `n` turns, in order, if nobody's speed changes: each gauge fills from where it
   * is now and then again and again. A player who is choosing now comes first.
   */
  timeline(n = 8): Turn[] {
    const def = ENEMIES[this.kind];
    const queue: { at: number; turn: Turn; every: number }[] = [];
    const pFill = fillTime(PLAYER.speed);
    queue.push({ at: (1 - this.playerGauge) * pFill, turn: { who: 'player' }, every: pFill });
    const eFill = fillTime(def.speed);
    for (const f of this.foes) queue.push({ at: (1 - f.gauge) * eFill, turn: { who: 'foe', id: f.id }, every: eFill });
    const out: Turn[] = [];
    while (out.length < n && queue.length) {
      // Ties go to the player, then to the enemies left to right.
      queue.sort((a, b) => a.at - b.at || (a.turn.who === 'player' ? -1 : b.turn.who === 'player' ? 1 : 0));
      const next = queue[0];
      out.push(next.turn);
      next.at += next.every;
    }
    return out;
  }
}

// ---------- the fight room ----------

/**
 * The room a fight happens in: a 3 × 3 floor with walls all round, in the tileset of the
 * floor the player is on. The player stands at the back middle facing north; the enemies
 * stand across the far side, on their spots (left, middle, right). On a dark floor
 * (`ambient` below 1) it is as dark, with a plain light over the middle so the enemies show.
 */
export function fightRoom(tileset: string, ambient = 1, visibility = 3): Level {
  const width = 5;
  const height = 5;
  const floor = Array.from({ length: width * height }, (_, i) => {
    const x = i % width;
    const z = Math.floor(i / width);
    return x >= 1 && x <= 3 && z >= 1 && z <= 3;
  });
  return { name: 'Fight', facing: 0, tileset, width, height, floor, entities: [], notes: [], exits: [], climbs: [],
    ambient, visibility, lights: ambient < 1 ? [{ x: 2, z: 2, color: '#ffe4c0', radius: 4 }] : [] };
}

/** In a fight the enemies are drawn this many times their size, to fill the view. */
export const FIGHT_SCALE = 1.4;

/**
 * Where each spot (left, middle, right) stands in the room: close to the player and drawn
 * big, the outer two a little in from the walls so they stay on screen. With three, the
 * middle one stands a step back, so where the pictures overlap she is clearly behind.
 */
function spotAt(spot: number, crowd: number): { x: number; z: number } {
  const x = [1.3, 2, 2.7][spot];
  const z = spot === 1 && crowd === 3 ? 1.65 : 1.9;
  return { x, z };
}

/** Where the player stands in the fight room, facing north (yaw 0). */
export const FIGHT_PLAYER = { x: 2, z: 3 };

/** The enemies in the fight room, as entities for the view to draw. */
export function foeEntities(f: Fight): Entity[] {
  return f.foes.map((q) => ({ id: q.id, kind: q.kind, ...spotAt(q.spot, f.foes.length) }));
}
