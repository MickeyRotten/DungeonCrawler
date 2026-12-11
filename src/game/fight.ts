// A card fight, in rounds: the player against 1 to FIGHT.maxEnemies enemies of one kind.
// On the player's turn she has FIGHT.energy energy and plays cards (see CARDS in content.ts)
// until it runs out, or she ends her turn or tries to flee. Then each enemy in turn attacks,
// unless she is stunned, and a new round starts. Block soaks up damage before morale does
// and is gone when the player's next turn starts.
// Each action takes a moment to play out; a card chosen meanwhile is played right after.
// No drawing happens here: the fight tells its listener what happened.

import { CARDS, CARD_IDS, ENEMIES, FIGHT, TEXT, type CardId } from './content';
import type { Entity, Level } from '../world/level';

/** An enemy in the fight. `id` is her sprite's id in the fight scene. */
export interface Foe {
  id: number;
  kind: string;
  /** Her name in the fight: "Goblin", or "Goblin A", "Goblin B"... when there are several. */
  name: string;
  morale: number;
  maxMorale: number;
  /** Stunned: she skips her next turn. */
  stunned: boolean;
  /** Which of the three spots across the room she stands on: 0 left, 1 middle, 2 right. */
  spot: number;
}

export type FightEnd = 'won' | 'lost' | 'fled';

/** Whose turn it is: the player's, or the enemies'. */
export type Phase = 'player' | 'enemies';

/** What the fight reports. Every method is optional. */
export interface FightFeedback {
  /** The player hit an enemy with a card. */
  struck?(id: number, damage: number, card: CardId): void;
  /** An enemy hit the player: `damage` got through to morale, `blocked` was soaked up by block. */
  attacked?(id: number, damage: number, blocked: number): void;
  /** An enemy at 0 morale ran off. */
  routed?(id: number): void;
  /** The player played Defend (or another card that gives block). */
  defended?(block: number): void;
  /** An enemy was stunned by a kick. */
  stunned?(id: number): void;
  /** A stunned enemy lost her turn. */
  skipped?(id: number): void;
  /** The player tried to flee: away, or caught. */
  fled?(ok: boolean): void;
  /** A new turn: the player's (a new round) or the enemies'. */
  turn?(phase: Phase): void;
  /** Something happened worth a line in the log. */
  said?(line: string): void;
}

/** The first sprite id in the fight scene, clear of every id on a map. */
export const FOE_ID_BASE = 100000;

export class Fight {
  foes: Foe[];
  phase: Phase = 'player';
  /** Starts at 1: the first round. */
  round = 1;
  energy = FIGHT.energy;
  /** Damage soaked up before morale; gone when the player's next turn starts. */
  block = 0;
  /** Seconds left of the action playing out now; nothing else happens meanwhile. */
  busy = 0;
  /** A command the player chose while an action was playing out: done when it ends. */
  pending: (() => void) | null = null;
  /** The enemies (by id) still to act this enemies' turn, in order. */
  private toAct: number[] = [];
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
      stunned: false,
      spot,
    }));
  }

  /** It is the player's turn and she hasn't queued a command: she is choosing what to do. */
  get ready(): boolean {
    return this.over === null && this.phase === 'player' && this.pending === null;
  }

  /** The player can play this card now (or as soon as the action playing out is over). */
  canPlay(card: CardId): boolean {
    return this.ready && this.energy >= CARDS[card].cost;
  }

  foe(id: number): Foe | undefined {
    return this.foes.find((f) => f.id === id);
  }

  /** Do the player's command now, or as soon as the action playing out is over. */
  private act(command: () => void) {
    if (this.busy > 0) this.pending = command;
    else command();
  }

  /** Time passes: actions play out, and on the enemies' turn they act one after another. */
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
    if (this.phase === 'player') {
      // Nothing left to play: the turn ends by itself.
      if (!CARD_IDS.some((c) => CARDS[c].cost <= this.energy)) this.enemiesTurn();
      return;
    }
    const id = this.toAct.shift();
    if (id === undefined) return this.newRound();
    const f = this.foe(id);
    if (!f) return; // she ran off: the next one
    if (f.stunned) {
      f.stunned = false;
      this.busy = FIGHT.actionTime / 2;
      this.fb.skipped?.(f.id);
      this.fb.said?.(TEXT.skips(f.name));
      return;
    }
    this.enemyAttack(f);
  }

  private enemiesTurn(beat = FIGHT.turnBeat) {
    this.phase = 'enemies';
    this.toAct = this.foes.map((f) => f.id);
    this.busy = beat;
    this.fb.turn?.('enemies');
  }

  private newRound() {
    this.phase = 'player';
    this.round++;
    this.energy = FIGHT.energy;
    this.block = 0;
    this.busy = FIGHT.turnBeat;
    this.fb.turn?.('player');
  }

  private enemyAttack(f: Foe) {
    const def = ENEMIES[f.kind];
    this.busy = FIGHT.actionTime;
    const blocked = Math.min(this.block, def.damage);
    this.block -= blocked;
    const dmg = def.damage - blocked;
    const left = Math.max(0, this.morale.get() - dmg);
    this.morale.set(left);
    this.fb.attacked?.(f.id, dmg, blocked);
    this.fb.said?.(TEXT.enemyHit(f.name, dmg, blocked));
    if (left <= 0) this.over = 'lost';
  }

  /**
   * Play a card. A card aimed at one enemy needs `target`, her id (with one enemy left it
   * may be left out). Does nothing unless it is the player's turn and she has the energy.
   */
  play(card: CardId, target?: number) {
    if (!this.canPlay(card)) return;
    const def = CARDS[card];
    if (def.target === 'one') {
      target ??= this.foes.length === 1 ? this.foes[0].id : undefined;
      if (target === undefined || !this.foe(target)) return;
    }
    this.act(() => this.resolve(card, target));
  }

  private resolve(card: CardId, target?: number) {
    const def = CARDS[card];
    if (this.energy < def.cost) return;
    this.energy -= def.cost;
    this.busy = def.target === 'self' ? FIGHT.actionTime / 2 : FIGHT.actionTime;
    if (def.block) {
      this.block += def.block;
      this.fb.defended?.(def.block);
      this.fb.said?.(TEXT.defend(def.block, this.block));
    }
    if (!def.damage) return;
    // Aimed at one: she may have run off while the card waited, so the next one instead.
    const hit = def.target === 'all' ? [...this.foes] : [this.foe(target!) ?? this.foes[0]].filter(Boolean);
    for (const f of hit) {
      f.morale = Math.max(0, f.morale - def.damage);
      this.fb.struck?.(f.id, def.damage, card);
      this.fb.said?.(TEXT.playerHit(def.name, f.name, def.damage));
      if (f.morale <= 0) {
        this.foes = this.foes.filter((q) => q !== f);
        this.fb.routed?.(f.id);
        this.fb.said?.(TEXT.routed(f.name));
      } else if (def.stun && Math.random() < def.stun) {
        f.stunned = true;
        this.fb.stunned?.(f.id);
        this.fb.said?.(TEXT.stunned(f.name));
      }
    }
    if (this.foes.length === 0) this.over = 'won';
  }

  /** End the turn now, with energy left over. */
  endTurn() {
    if (!this.ready) return;
    this.act(() => this.enemiesTurn());
  }

  /** Try to run: FIGHT.fleeChance to get away, otherwise the turn is over. */
  flee() {
    if (!this.ready) return;
    this.act(() => this.run());
  }

  private run() {
    const ok = Math.random() < FIGHT.fleeChance;
    this.fb.fled?.(ok);
    this.fb.said?.(ok ? TEXT.fleeOk : TEXT.fleeFail);
    if (ok) this.over = 'fled';
    else this.enemiesTurn(FIGHT.actionTime);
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
