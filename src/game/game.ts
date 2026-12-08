// Game rules: walking, bumping, fighting, enemy AI and the top-down push mode.
// No drawing happens here; the game tells its `Feedback` listener what happened.

import { DX, DZ, type Dir } from '../puzzle/blocks';
import {
  type BoardState,
  type Entity,
  type Push,
  allPushes,
  applyPush,
  cloneState,
  isFloor,
  player,
  rotateSpare,
} from '../puzzle/board';
import type { Level } from '../puzzle/level';
import { AI, ENEMIES, PLAYER, TEXT, VARENA_LINES, isEnemy } from './content';

export interface Actor {
  morale: number;
  /** Seconds until the enemy acts next; null until first set. */
  cd: number | null;
  /** Seconds into the current attack, or null when not charging. The attack bar is charge / attackTime. */
  charge: number | null;
  /** The player blocked this attack in its window; it lands softened. */
  blocked: boolean;
  /** Seconds left stunned after a shield bash into a wall: she can't move or attack. */
  stun: number;
}

/** How full an enemy's attack bar is, 0 to 1, or null when she is not charging. */
export function chargeOf(a: Actor, attackTime: number): number | null {
  return a.charge === null ? null : Math.min(1, a.charge / attackTime);
}

/** True while the bar is inside its block / safe dodge window. */
export function inWindow(a: Actor, attackTime: number, window: number): boolean {
  const c = chargeOf(a, attackTime);
  return c !== null && c >= 1 - window;
}

export type Mode = 'walk' | 'map';

export interface GameState {
  level: Level;
  board: BoardState;
  facing: Dir;
  /** Camera yaw in radians, kept unwrapped so turns always animate the short way. */
  yaw: number;
  morale: number;
  maxMorale: number;
  attackCd: number;
  /** Seconds the shield stays stuck after a badly timed block. */
  blockLock: number;
  /** Seconds left in which an attack counts double, or Space bashes, after a good block. */
  counter: number;
  /** The enemy whose blow was blocked: the one a shield bash hits. */
  counterTarget: number | null;
  actors: Map<number, Actor>;
  log: string[];
  over: null | 'win' | 'lose';
  mode: Mode;
  /** Selected push slot in map mode (index into allPushes). */
  slot: number;
  /** Pushes made since the level started. There is no limit. */
  pushCount: number;
  dialogue: string[];
  /** Who is speaking the current dialogue, if anyone. */
  talkingTo: number | null;
}

/** What the game reports to the screen. Every method is optional. */
export interface Feedback {
  moved?(): void;
  bumped?(dir: Dir, amount: number): void;
  swung?(): void;
  enemyStruck?(id: number, countered: boolean): void;
  enemyAttacked?(id: number, dx: number, dz: number, blocked: boolean): void;
  /** Space was pressed: good says whether it caught an attack window. */
  blockRaised?(good: boolean): void;
  dodged?(): void;
  /** A shield bash pushed an enemy back, or slammed her into something and stunned her. */
  bashed?(id: number, slammed: boolean): void;
  entitiesChanged?(): void;
  /** Someone disappeared in a flash. */
  vanished?(): void;
  pushed?(before: BoardState, push: Push, after: BoardState): void;
  modeChanged?(mode: Mode): void;
  ended?(win: boolean): void;
  hudChanged?(): void;
}

const rnd = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const jitter = () => 1 - AI.jitter + Math.random() * AI.jitter * 2;

export class Game {
  s!: GameState;
  private pushes: Push[];
  private fb: Feedback = {};

  constructor(
    private level: Level,
    feedback: Feedback = {},
  ) {
    this.pushes = allPushes(level.start.size);
    this.reset();
    // Listen only once set up, so no feedback fires from inside the constructor.
    this.fb = feedback;
  }

  reset() {
    const board = cloneState(this.level.start);
    const actors = new Map<number, Actor>();
    for (const e of board.entities) {
      if (isEnemy(e.kind)) actors.set(e.id, { morale: ENEMIES[e.kind].morale, cd: null, charge: null, blocked: false, stun: 0 });
    }
    this.s = {
      level: this.level,
      board,
      facing: this.level.facing,
      yaw: -this.level.facing * (Math.PI / 2),
      morale: PLAYER.morale,
      maxMorale: PLAYER.morale,
      attackCd: 0,
      blockLock: 0,
      counter: 0,
      counterTarget: null,
      actors,
      log: [],
      over: null,
      mode: 'walk',
      slot: 0,
      pushCount: 0,
      dialogue: [],
      talkingTo: null,
    };
    this.say(TEXT.opening);
  }

  get pushList(): Push[] {
    return this.pushes;
  }

  get player(): Entity {
    return player(this.s.board);
  }

  get paused(): boolean {
    return this.s.over !== null || this.s.mode === 'map' || this.s.dialogue.length > 0;
  }

  say(line: string) {
    this.s.log.unshift(line);
    if (this.s.log.length > 30) this.s.log.pop();
    this.fb.hudChanged?.();
  }

  // ---------- walking ----------

  private entityAt(x: number, z: number): Entity | undefined {
    return this.s.board.entities.find((e) => e.x === x && e.z === z && e.kind !== 'player' && e.kind !== 'stairs');
  }

  private stairs(): Entity {
    return this.s.board.entities.find((e) => e.kind === 'stairs')!;
  }

  turn(right: boolean) {
    if (this.paused) return;
    this.s.facing = ((this.s.facing + (right ? 1 : 3)) % 4) as Dir;
    this.s.yaw += right ? -Math.PI / 2 : Math.PI / 2;
    this.fb.moved?.();
    this.fb.hudChanged?.();
  }

  /** Step relative to facing: 0 forward, 1 right, 2 back, 3 left. */
  step(rel: 0 | 1 | 2 | 3) {
    if (this.paused) return;
    const p = this.player;
    const d = ((this.s.facing + rel) % 4) as Dir;
    const nx = p.x + DX[d];
    const nz = p.z + DZ[d];
    if (!isFloor(this.s.board, nx, nz)) {
      this.say(TEXT.wall);
      this.fb.bumped?.(d, 0.12);
      return;
    }
    const e = this.entityAt(nx, nz);
    if (e) {
      this.fb.bumped?.(d, 0.22);
      this.bump(e);
      return;
    }
    // Stepping away from an enemy mid-attack: inside her window it is a clean dodge;
    // any earlier and she gets a free hit as the player turns away (attack of opportunity).
    const charging = this.adjacentEnemies().filter(({ a }) => a.charge !== null);
    p.x = nx;
    p.z = nz;
    for (const { e, a, def } of charging) {
      if (Math.abs(e.x - p.x) + Math.abs(e.z - p.z) === 1) continue;
      const safe = inWindow(a, def.attackTime, def.blockWindow);
      a.charge = null;
      a.blocked = false;
      a.cd = def.recover;
      if (safe) {
        this.say(TEXT.dodged(def.name));
        this.fb.dodged?.();
      } else {
        this.s.morale -= def.damage;
        this.fb.enemyAttacked?.(e.id, p.x - e.x, p.z - e.z, false);
        this.say(TEXT.opportunity(def.name, def.damage));
        if (this.s.morale <= 0) {
          this.s.morale = 0;
          this.fb.moved?.();
          this.finish(false);
          return;
        }
      }
    }
    this.fb.moved?.();
    this.fb.hudChanged?.();
    const st = this.stairs();
    if (p.x === st.x && p.z === st.z) this.finish(true);
  }

  private bump(e: Entity) {
    if (e.kind === 'varena') {
      this.s.dialogue = VARENA_LINES.slice();
      this.s.talkingTo = e.id;
      this.fb.hudChanged?.();
      return;
    }
    if (e.kind === 'chest') {
      this.s.board.entities = this.s.board.entities.filter((q) => q !== e);
      const heal = Math.min(PLAYER.chestHeal, this.s.maxMorale - this.s.morale);
      this.s.morale += heal;
      this.fb.entitiesChanged?.();
      this.say(TEXT.chest(heal));
      return;
    }
    if (isEnemy(e.kind)) {
      const lines = ENEMIES[e.kind].bump;
      this.say(`${lines[rnd(0, lines.length - 1)]} ${TEXT.pressF}`);
    }
  }

  /** Advance the dialogue; returns true while lines remain. */
  nextDialogue(): boolean {
    this.s.dialogue.shift();
    if (this.s.dialogue.length === 0 && this.s.talkingTo !== null) {
      // Varena's lesson is over: she vanishes and the way is open.
      const id = this.s.talkingTo;
      this.s.talkingTo = null;
      this.s.board.entities = this.s.board.entities.filter((e) => e.id !== id);
      this.fb.vanished?.();
      this.fb.entitiesChanged?.();
      this.say(TEXT.varenaGone);
    }
    this.fb.hudChanged?.();
    return this.s.dialogue.length > 0;
  }

  attack() {
    if (this.paused || this.s.attackCd > 0) return;
    this.s.attackCd = PLAYER.attackCooldown;
    const p = this.player;
    const d = this.s.facing;
    this.fb.bumped?.(d, 0.18);
    this.fb.swung?.();
    const e = this.entityAt(p.x + DX[d], p.z + DZ[d]);
    if (!e || !isEnemy(e.kind)) {
      this.say(e ? TEXT.wontHit : TEXT.swingEmpty);
      return;
    }
    const def = ENEMIES[e.kind];
    const actor = this.s.actors.get(e.id)!;
    const countered = this.s.counter > 0;
    const dmg = rnd(...PLAYER.damage) * (countered ? 2 : 1);
    this.s.counter = 0;
    this.s.counterTarget = null;
    actor.morale -= dmg;
    this.fb.enemyStruck?.(e.id, countered);
    const msg = countered ? TEXT.counterHit(def.name, dmg) : TEXT.playerHit(def.name, dmg);
    this.say(actor.morale <= 0 ? `${msg} ${this.rout(e)}` : msg);
  }

  /** An enemy at 0 morale runs away. Returns her parting line. */
  private rout(e: Entity): string {
    this.s.board.entities = this.s.board.entities.filter((q) => q !== e);
    this.s.actors.delete(e.id);
    this.fb.entitiesChanged?.();
    return isEnemy(e.kind) ? ENEMIES[e.kind].death : '';
  }

  /**
   * Space. Inside an attack's block window it blocks. Right after a good block (the same
   * 2 s as the counter) it shield-bashes the enemy who was blocked. Otherwise the shield
   * comes up too early and sticks for a moment.
   */
  block() {
    if (this.paused || this.s.blockLock > 0) return;
    const near = this.adjacentEnemies();
    const caught = near.filter(({ a, def }) => !a.blocked && inWindow(a, def.attackTime, def.blockWindow));
    for (const { a } of caught) a.blocked = true;
    if (caught.length > 0) {
      this.fb.blockRaised?.(true);
      this.fb.hudChanged?.();
      return;
    }
    const target = this.s.counter > 0 ? near.find(({ e }) => e.id === this.s.counterTarget) : undefined;
    if (target) {
      this.bash(target.e, target.a);
      return;
    }
    this.s.blockLock = PLAYER.fumble;
    this.say(TEXT.fumble);
    this.fb.blockRaised?.(false);
    this.fb.hudChanged?.();
  }

  /** Shove an enemy one tile straight back; if something is in the way, she hits it and is stunned. */
  private bash(e: Entity, a: Actor) {
    const p = this.player;
    const def = ENEMIES[e.kind as keyof typeof ENEMIES];
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const tx = e.x + dx;
    const tz = e.z + dz;
    this.s.counter = 0;
    this.s.counterTarget = null;
    a.charge = null;
    a.blocked = false;
    const d = ([0, 1, 2, 3] as Dir[]).find((i) => DX[i] === dx && DZ[i] === dz)!;
    this.fb.bumped?.(d, 0.2);
    const st = this.stairs();
    const wall = !isFloor(this.s.board, tx, tz);
    const thing = wall ? undefined : this.entityAt(tx, tz);
    if (!wall && !thing && !(tx === st.x && tz === st.z)) {
      e.x = tx;
      e.z = tz;
      a.cd = def.moveEvery;
      this.say(TEXT.bashPush(def.name));
      this.fb.bashed?.(e.id, false);
    } else {
      const what = wall ? 'wall' : thing ? (isEnemy(thing.kind) ? ENEMIES[thing.kind].name.toLowerCase() : thing.kind) : 'stairs';
      a.morale -= PLAYER.bashDamage;
      a.stun = PLAYER.stunTime;
      this.fb.bashed?.(e.id, true);
      const msg = TEXT.bashSlam(def.name, what, PLAYER.bashDamage);
      this.say(a.morale <= 0 ? `${msg} ${this.rout(e)}` : msg);
    }
    this.fb.hudChanged?.();
  }

  /** Enemies on the four tiles around the player. */
  adjacentEnemies() {
    const p = this.player;
    const out: { e: Entity; a: Actor; def: (typeof ENEMIES)[keyof typeof ENEMIES] }[] = [];
    for (const e of this.s.board.entities) {
      if (!isEnemy(e.kind) || Math.abs(e.x - p.x) + Math.abs(e.z - p.z) !== 1) continue;
      out.push({ e, a: this.s.actors.get(e.id)!, def: ENEMIES[e.kind] });
    }
    return out;
  }

  // ---------- real time ----------

  tick(dt: number) {
    this.s.attackCd = Math.max(0, this.s.attackCd - dt);
    this.s.blockLock = Math.max(0, this.s.blockLock - dt);
    this.s.counter = Math.max(0, this.s.counter - dt);
    if (this.paused) return;
    const p = this.player;
    const st = this.stairs();
    let changed = false;
    for (const e of this.s.board.entities) {
      if (!isEnemy(e.kind)) continue;
      const def = ENEMIES[e.kind];
      const a = this.s.actors.get(e.id)!;
      const dist = Math.abs(e.x - p.x) + Math.abs(e.z - p.z);

      // Charging: the bar fills, then the blow lands on whoever is still next to her.
      if (a.charge !== null) {
        a.charge += dt;
        if (a.charge < def.attackTime) continue;
        const blocked = a.blocked;
        a.charge = null;
        a.blocked = false;
        a.cd = def.recover * jitter();
        if (dist !== 1) continue;
        const dmg = blocked ? Math.round(def.damage * (1 - PLAYER.shield)) : def.damage;
        this.s.morale -= dmg;
        if (blocked) {
          this.s.counter = PLAYER.counterTime;
          this.s.counterTarget = e.id;
        }
        this.fb.enemyAttacked?.(e.id, p.x - e.x, p.z - e.z, blocked);
        this.say(blocked ? TEXT.blocked(def.name, dmg) : TEXT.enemyHit(def.name, dmg));
        if (this.s.morale <= 0) {
          this.s.morale = 0;
          this.finish(false);
          return;
        }
        continue;
      }

      // Stunned: she just stands there, seeing stars.
      if (a.stun > 0) {
        a.stun = Math.max(0, a.stun - dt);
        if (a.stun === 0) a.cd = AI.firstAttackDelay;
        continue;
      }

      if (a.cd === null) a.cd = 0.5 + Math.random() * 0.6;
      a.cd -= dt;
      if (a.cd > 0) continue;
      if (dist === 1) {
        a.charge = 0;
        changed = true;
        continue;
      }
      if (dist <= AI.chaseRange) {
        const opts: [number, number][] = [];
        if (e.x !== p.x) opts.push([Math.sign(p.x - e.x), 0]);
        if (e.z !== p.z) opts.push([0, Math.sign(p.z - e.z)]);
        if (Math.random() < 0.5) opts.reverse();
        for (const [dx, dz] of opts) {
          const nx = e.x + dx;
          const nz = e.z + dz;
          const blocked =
            !isFloor(this.s.board, nx, nz) ||
            this.entityAt(nx, nz) ||
            (nx === p.x && nz === p.z) ||
            (nx === st.x && nz === st.z);
          if (!blocked) {
            e.x = nx;
            e.z = nz;
            changed = true;
            break;
          }
        }
        // Arriving next to the player: a short beat before the first attack starts charging.
        const near = Math.abs(e.x - p.x) + Math.abs(e.z - p.z) === 1;
        a.cd = near ? AI.firstAttackDelay : def.moveEvery * jitter();
      } else {
        a.cd = AI.idleRecheck;
      }
    }
    if (changed) this.fb.hudChanged?.();
  }

  private finish(win: boolean) {
    this.s.over = win ? 'win' : 'lose';
    this.fb.ended?.(win);
  }

  // ---------- top-down push mode ----------

  toggleMap() {
    if (this.s.over || this.s.dialogue.length) return;
    this.s.mode = this.s.mode === 'map' ? 'walk' : 'map';
    this.fb.modeChanged?.(this.s.mode);
    this.fb.hudChanged?.();
  }

  selectSlot(delta: number) {
    if (this.s.mode !== 'map') return;
    const order = slotRing(this.s.board.size, this.pushes);
    const at = order.indexOf(this.s.slot);
    this.s.slot = order[(at + delta + order.length) % order.length];
    this.fb.hudChanged?.();
  }

  rotateSpare(right: boolean) {
    if (this.s.mode !== 'map') return;
    this.s.board = rotateSpare(this.s.board, right ? 1 : 3);
    this.fb.hudChanged?.();
  }

  push(): boolean {
    if (this.s.mode !== 'map') return false;
    const push = this.pushes[this.s.slot];
    const before = this.s.board;
    const after = applyPush(before, push);
    if (!after) return false;
    this.s.pushCount++;
    this.s.board = after;
    // Enemies that moved need a fresh approach before attacking.
    this.s.counter = 0;
    this.s.counterTarget = null;
    for (const a of this.s.actors.values()) {
      a.charge = null;
      a.blocked = false;
      a.cd = AI.firstAttackDelay;
    }
    this.fb.pushed?.(before, push, after);
    this.fb.hudChanged?.();
    const p = this.player;
    const st = this.stairs();
    if (p.x === st.x && p.z === st.z) this.finish(true);
    return true;
  }
}

/** Push slots in order around the board, clockwise from the top-left. */
export function slotRing(size: number, pushes: Push[]): number[] {
  const find = (axis: 'row' | 'col', index: number, fromStart: boolean) =>
    pushes.findIndex((p) => p.axis === axis && p.index === index && p.fromStart === fromStart);
  const lines: number[] = [];
  for (let i = 1; i < size; i += 2) lines.push(i);
  const back = [...lines].reverse();
  return [
    ...lines.map((i) => find('col', i, true)), // top edge, left to right
    ...lines.map((i) => find('row', i, false)), // right edge, top to bottom
    ...back.map((i) => find('col', i, false)), // bottom edge, right to left
    ...back.map((i) => find('row', i, true)), // left edge, bottom to top
  ];
}
