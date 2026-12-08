// Game rules: walking, bumping, fighting, enemy AI, and which tiles the player has seen.
// No drawing happens here; the game tells its `Feedback` listener what happened.

import { DX, DZ, type Dir, type Entity, type Level, distances, isExitKind, isFloor, stairsFoot, stairsWay } from '../world/level';
import { AI, ENEMIES, PLAYER, TEXT, VARENA_LINES, isEnemy } from './content';

/** The change in yaw that turns the shortest way from one facing to another. */
const turnBy = (from: Dir, to: Dir) => {
  const q = (to - from + 4) % 4;
  return -(q === 3 ? -1 : q) * (Math.PI / 2);
};

export interface Actor {
  morale: number;
  /** Seconds until the enemy acts next; null until first set. */
  cd: number | null;
  /** Seconds into the current attack, or null when not charging. The attack bar is charge / attackTime. */
  charge: number | null;
  /** Seconds left stunned after a kick into a wall: she can't move or attack. */
  stun: number;
  /** Where this attack's perfect block window starts, as a share of the bar. */
  win: number;
  /**
   * Seconds she keeps chasing: reset to AI.giveUp whenever she sees the player, counting
   * down while she can't. At 0 she has given up (or never noticed the player).
   */
  alert: number;
}

/** How full an enemy's attack bar is, 0 to 1, or null when she is not charging. */
export function chargeOf(a: Actor, attackTime: number): number | null {
  return a.charge === null ? null : windUp(Math.min(1, a.charge / attackTime));
}

/**
 * The wind-up: how full the bar is after a share of the attack time. It starts slow and
 * speeds up (half steady, half accelerating), but still fills in exactly the attack time.
 */
export function windUp(t: number): number {
  const k = AI.windUp;
  return (1 - k) * t + k * t * t;
}

/** The reverse of windUp: the share of the attack time at which the bar is this full. */
export function windUpTime(fill: number): number {
  const k = AI.windUp;
  if (k === 0) return fill;
  return (-(1 - k) + Math.sqrt((1 - k) ** 2 + 4 * k * fill)) / (2 * k);
}

/** True while the bar is inside its perfect block / safe dodge window. */
export function inWindow(a: Actor, attackTime: number, window: number): boolean {
  const c = chargeOf(a, attackTime);
  return c !== null && c >= a.win && c <= a.win + window;
}

/** Pick where a new attack's window sits: anywhere, but never in the first part of the bar. */
export function rollWindow(window: number): number {
  return AI.windowEarliest + Math.random() * Math.max(0, 1 - window - AI.windowEarliest);
}

/** How a blow met the player: full in the face, on a held shield, or on a perfect block. */
export type Guard = 'hit' | 'guard' | 'perfect';

export type Mode = 'walk' | 'map';

/** A floor as the player left it: who is still there and what has been seen. */
interface FloorMemory {
  entities: Entity[];
  actors: Map<number, Actor>;
  seen: boolean[];
}

/** Every floor of the dungeon, by level file name, and the one the game starts on. */
export interface Dungeon {
  floors: Record<string, Level>;
  start: string;
}

export interface GameState {
  level: Level;
  /** The level file of the floor the player is on (empty for a single test level). */
  floor: string;
  /** Everything on the map right now, the player and the stairs included. */
  entities: Entity[];
  /** One flag per tile: true once the player has seen it. The map (M) shows only these. */
  seen: boolean[];
  facing: Dir;
  /** Camera yaw in radians, kept unwrapped so turns always animate the short way. */
  yaw: number;
  morale: number;
  maxMorale: number;
  attackCd: number;
  /** Space is held: the shield is up. Blows land softened and the sword can't swing. */
  guard: boolean;
  /** Seconds since Space was last pressed (for the no-mashing rule). */
  sinceTap: number;
  /** Seconds left in which an attack counts double, or Space kicks, after a perfect block. */
  counter: number;
  /** The enemy whose blow was blocked: the one a kick hits. */
  counterTarget: number | null;
  actors: Map<number, Actor>;
  log: string[];
  over: null | 'win' | 'lose';
  mode: Mode;
  dialogue: string[];
  /** Who is speaking the current dialogue, if anyone. */
  talkingTo: number | null;
}

/** What the game reports to the screen. Every method is optional. */
export interface Feedback {
  moved?(): void;
  bumped?(dir: Dir, amount: number): void;
  swung?(): void;
  /** The player hit an enemy: a counter (after a block), a clean hit (she was stunned), or a glancing blow off her guard. */
  enemyStruck?(id: number, how: 'counter' | 'clean' | 'glancing', damage: number): void;
  /** A blow landed: in full, on a held shield, or on a perfect block. taken is the damage that got through. */
  enemyAttacked?(id: number, dx: number, dz: number, how: Guard, taken: number): void;
  /** Space was pressed in an attack's window: a perfect block. */
  perfectBlock?(): void;
  dodged?(): void;
  /** A kick pushed an enemy back, or slammed her into something and stunned her. */
  bashed?(id: number, slammed: boolean, damage: number): void;
  entitiesChanged?(): void;
  /** Someone disappeared in a flash. */
  vanished?(): void;
  modeChanged?(mode: Mode): void;
  ended?(win: boolean): void;
  /** The player took the stairs to another floor: everything on screen needs rebuilding. */
  floorChanged?(): void;
  hudChanged?(): void;
}

const rnd = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const jitter = () => 1 - AI.jitter + Math.random() * AI.jitter * 2;

export class Game {
  s!: GameState;
  private fb: Feedback = {};

  private level: Level;
  private dungeon: Dungeon;
  /** Floors the player has left, as they were left. */
  private memory = new Map<string, FloorMemory>();

  /** A game on one level, or (with `dungeon`) on many floors joined by stairs. */
  constructor(level: Level, feedback: Feedback = {}, dungeon?: Dungeon) {
    this.dungeon = dungeon ?? { floors: { '': level }, start: '' };
    this.level = this.dungeon.floors[this.dungeon.start];
    this.reset();
    // Listen only once set up, so no feedback fires from inside the constructor.
    this.fb = feedback;
  }

  /** A floor as it is before anyone has been there. */
  private fresh(level: Level): FloorMemory {
    const entities = level.entities.filter((e) => e.kind !== 'player').map((e) => ({ ...e }));
    const actors = new Map<number, Actor>();
    for (const e of entities) {
      if (isEnemy(e.kind)) actors.set(e.id, { morale: ENEMIES[e.kind].morale, cd: null, charge: null, stun: 0, win: 1, alert: 0 });
    }
    return { entities, actors, seen: level.floor.map(() => false) };
  }

  /** A player entity, with an id no one else on the floor has. */
  private playerAt(entities: Entity[], x: number, z: number): Entity {
    return { id: Math.max(-1, ...entities.map((e) => e.id)) + 1, kind: 'player', x, z };
  }

  reset() {
    this.memory.clear();
    this.level = this.dungeon.floors[this.dungeon.start];
    const { entities, actors, seen } = this.fresh(this.level);
    // Start on the player start; a floor without one (tried from the editor) starts on its
    // stairs (in front of stairs up, facing away).
    const start = this.level.entities.find((e) => e.kind === 'player') ?? this.level.entities.find((e) => isExitKind(e.kind));
    if (!start) throw new Error('the level needs a player start');
    let facing = this.level.facing;
    let at = { x: start.x, z: start.z };
    if (start.kind === 'upstairs') {
      at = stairsFoot(this.level, start.x, start.z);
      facing = ((stairsWay(this.level, start.x, start.z) + 2) % 4) as Dir;
    }
    entities.unshift(this.playerAt(entities, at.x, at.z));
    this.s = {
      level: this.level,
      floor: this.dungeon.start,
      entities,
      seen,
      facing,
      yaw: -facing * (Math.PI / 2),
      morale: PLAYER.morale,
      maxMorale: PLAYER.morale,
      attackCd: 0,
      guard: false,
      sinceTap: 99,
      counter: 0,
      counterTarget: null,
      actors,
      log: [],
      over: null,
      mode: 'walk',
      dialogue: [],
      talkingTo: null,
    };
    this.reveal();
    this.say(TEXT.opening);
  }

  get player(): Entity {
    return this.s.entities.find((e) => e.kind === 'player')!;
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
    return this.s.entities.find((e) => e.x === x && e.z === z && e.kind !== 'player' && !isExitKind(e.kind));
  }

  /**
   * Mark what the player can see as explored: the tiles around them, and down each of
   * the four corridors as far as the view reaches, with the walls along the way.
   */
  private reveal() {
    const { width, height } = this.level;
    const p = this.player;
    const mark = (x: number, z: number) => {
      if (x >= 0 && z >= 0 && x < width && z < height) this.s.seen[z * width + x] = true;
    };
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) mark(p.x + dx, p.z + dz);
    for (let d = 0; d < 4; d++) {
      for (let k = 1; k <= AI.sightRange; k++) {
        const x = p.x + DX[d] * k;
        const z = p.z + DZ[d] * k;
        mark(x, z);
        if (!isFloor(this.level, x, z)) break;
        // Side walls and side openings along the corridor.
        mark(x + DZ[d], z + DX[d]);
        mark(x - DZ[d], z - DX[d]);
      }
    }
  }

  /** The stairs on a tile, if any. */
  private exitAt(x: number, z: number): Entity | undefined {
    return this.s.entities.find((e) => e.x === x && e.z === z && isExitKind(e.kind));
  }

  /** True for the foot of stairs up: kept clear, as the player arrives there. */
  private isFoot(x: number, z: number): boolean {
    return this.s.entities.some((e) => {
      if (e.kind !== 'upstairs') return false;
      const f = stairsFoot(this.level, e.x, e.z);
      return f.x === x && f.z === z;
    });
  }

  /**
   * The player stepped onto stairs down, or walked into the foot of stairs up. Linked stairs
   * take her to the other floor, which is just as she left it if she has been there before. Stairs down that lead nowhere are the way
   * out: the game is won. Stairs up that lead nowhere don't go anywhere yet.
   */
  private takeStairs(st: Entity) {
    const link = this.level.exits.find((x) => x.x === st.x && x.z === st.z);
    const to = link && this.dungeon.floors[link.to];
    if (!link || !to) {
      if (st.kind === 'stairs') this.finish(true);
      else this.say(TEXT.noWayUp);
      return;
    }
    // Leave this floor as it is, and step onto the next.
    const p = this.player;
    this.memory.set(this.s.floor, {
      entities: this.s.entities.filter((e) => e !== p),
      actors: this.s.actors,
      seen: this.s.seen,
    });
    const next = this.memory.get(link.to) ?? this.fresh(to);
    this.memory.delete(link.to);
    // Arriving at stairs up: in front of them, facing away. At stairs down: on them.
    const arriveUp = next.entities.some((e) => e.kind === 'upstairs' && e.x === link.tx && e.z === link.tz);
    const at = arriveUp ? stairsFoot(to, link.tx, link.tz) : { x: link.tx, z: link.tz };
    const me = this.playerAt(next.entities, at.x, at.z);
    if (arriveUp) {
      const away = ((stairsWay(to, link.tx, link.tz) + 2) % 4) as Dir;
      this.s.yaw += turnBy(this.s.facing, away);
      this.s.facing = away;
    }
    this.level = to;
    Object.assign(this.s, {
      level: to,
      floor: link.to,
      entities: [me, ...next.entities],
      actors: next.actors,
      seen: next.seen,
      guard: false,
      counter: 0,
      counterTarget: null,
    });
    // Face along the corridor if the stairs face a wall.
    if (!arriveUp && !isFloor(to, me.x + DX[this.s.facing], me.z + DZ[this.s.facing])) {
      const open = ([0, 1, 2, 3] as Dir[]).find((d) => isFloor(to, me.x + DX[d], me.z + DZ[d]));
      if (open !== undefined) {
        this.s.yaw += turnBy(this.s.facing, open);
        this.s.facing = open;
      }
    }
    this.reveal();
    this.say(st.kind === 'stairs' ? TEXT.down(to.name) : TEXT.up(to.name));
    this.fb.floorChanged?.();
    this.fb.hudChanged?.();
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
    if (!isFloor(this.level, nx, nz)) {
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
    // Stairs up fill their tile: walking into their foot climbs them.
    const up = this.exitAt(nx, nz);
    if (up?.kind === 'upstairs') {
      this.fb.bumped?.(d, 0.12);
      if (d === stairsWay(this.level, nx, nz)) this.takeStairs(up);
      else this.say(TEXT.stairsSide);
      return;
    }
    // Stepping away from an enemy mid-attack: inside her window it is a clean dodge;
    // any earlier and she gets a free hit as the player turns away (attack of opportunity).
    const charging = this.adjacentEnemies().filter(({ a }) => a.charge !== null);
    p.x = nx;
    p.z = nz;
    this.reveal();
    for (const { e, a, def } of charging) {
      if (Math.abs(e.x - p.x) + Math.abs(e.z - p.z) === 1) continue;
      const safe = inWindow(a, def.attackTime, def.blockWindow);
      a.charge = null;
      a.cd = def.recover;
      if (safe) {
        this.say(TEXT.dodged(def.name));
        this.fb.dodged?.();
      } else {
        this.s.morale -= def.damage;
        this.fb.enemyAttacked?.(e.id, p.x - e.x, p.z - e.z, 'hit', def.damage);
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
    const st = this.exitAt(p.x, p.z);
    if (st) this.takeStairs(st);
  }

  private bump(e: Entity) {
    if (e.kind === 'varena') {
      this.s.dialogue = VARENA_LINES.slice();
      this.s.talkingTo = e.id;
      this.fb.hudChanged?.();
      return;
    }
    if (e.kind === 'chest') {
      this.s.entities = this.s.entities.filter((q) => q !== e);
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
      this.s.entities = this.s.entities.filter((e) => e.id !== id);
      this.fb.vanished?.();
      this.fb.entitiesChanged?.();
      this.say(TEXT.varenaGone);
    }
    this.fb.hudChanged?.();
    return this.s.dialogue.length > 0;
  }

  attack() {
    if (this.paused || this.s.attackCd > 0) return;
    if (this.s.guard) {
      this.say(TEXT.guarding);
      return;
    }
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
    // Enemies are on guard: only a counter (right after blocking her) or a stun gets through.
    const how = this.s.counter > 0 && this.s.counterTarget === e.id ? 'counter' : actor.stun > 0 ? 'clean' : 'glancing';
    const dmg =
      how === 'counter' ? rnd(...PLAYER.damage) * 2 : how === 'clean' ? rnd(...PLAYER.damage) : PLAYER.glancingDamage;
    if (how === 'counter') {
      this.s.counter = 0;
      this.s.counterTarget = null;
    }
    actor.morale -= dmg;
    this.fb.enemyStruck?.(e.id, how, dmg);
    const msg =
      how === 'counter'
        ? TEXT.counterHit(def.name, dmg)
        : how === 'clean'
          ? TEXT.playerHit(def.name, dmg)
          : TEXT.glancing(def.name, dmg);
    this.say(actor.morale <= 0 ? `${msg} ${this.rout(e)}` : msg);
  }

  /** An enemy at 0 morale runs away. Returns her parting line. */
  private rout(e: Entity): string {
    this.s.entities = this.s.entities.filter((q) => q !== e);
    this.s.actors.delete(e.id);
    this.fb.entitiesChanged?.();
    if (!isEnemy(e.kind)) return '';
    // The others close by falter: a short pause before any of them moves or starts an attack.
    // An attack already winding up still comes.
    let faltered = false;
    for (const o of this.s.entities) {
      const a = this.s.actors.get(o.id);
      if (!a || a.charge !== null || Math.abs(o.x - e.x) + Math.abs(o.z - e.z) > AI.falterRange) continue;
      a.cd = Math.max(a.cd ?? 0, AI.falter);
      faltered = true;
    }
    return faltered ? `${ENEMIES[e.kind].death} ${TEXT.falter}` : ENEMIES[e.kind].death;
  }

  /**
   * Space pressed. The shield comes up and stays up while Space is held (see release):
   * blows land softened and the sword can't swing.
   * A fresh tap inside an attack's window is a perfect block: the blow lands on the
   * shield at once, mostly stopped, and the counter opens. A tap right after a perfect
   * block (the same 2 s as the counter) kicks back the enemy who was blocked.
   */
  block() {
    if (this.paused) return;
    const fresh = this.s.sinceTap >= PLAYER.retap;
    this.s.sinceTap = 0;
    this.s.guard = true;
    const near = this.adjacentEnemies();
    const caught = near.filter(({ a, def }) => inWindow(a, def.attackTime, def.blockWindow));
    if (caught.length > 0) {
      if (fresh) {
        this.fb.perfectBlock?.();
        for (const { e, a } of caught) if (this.land(e, a, 'perfect')) return;
      }
      this.fb.hudChanged?.();
      return;
    }
    const target = this.s.counter > 0 ? near.find(({ e }) => e.id === this.s.counterTarget) : undefined;
    if (target) this.bash(target.e, target.a);
    this.fb.hudChanged?.();
  }

  /** Space let go: the shield comes down. */
  release() {
    if (!this.s.guard) return;
    this.s.guard = false;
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
    const d = ([0, 1, 2, 3] as Dir[]).find((i) => DX[i] === dx && DZ[i] === dz)!;
    this.fb.bumped?.(d, 0.2);
    const wall = !isFloor(this.level, tx, tz);
    const thing = wall ? undefined : this.entityAt(tx, tz);
    if (!wall && !thing && !this.exitAt(tx, tz)) {
      e.x = tx;
      e.z = tz;
      a.cd = def.moveEvery;
      this.say(TEXT.bashPush(def.name));
      this.fb.bashed?.(e.id, false, 0);
    } else {
      const what = wall ? 'wall' : thing ? (isEnemy(thing.kind) ? ENEMIES[thing.kind].name.toLowerCase() : thing.kind) : 'stairs';
      a.morale -= PLAYER.bashDamage;
      a.stun = PLAYER.stunTime;
      this.fb.bashed?.(e.id, true, PLAYER.bashDamage);
      const msg = TEXT.bashSlam(def.name, what, PLAYER.bashDamage);
      this.say(a.morale <= 0 ? `${msg} ${this.rout(e)}` : msg);
    }
    this.fb.hudChanged?.();
  }

  /**
   * An enemy's blow lands on the player now: in full, softened by a held shield, or mostly
   * stopped by a perfect block (which opens the counter on her). Returns true if it broke
   * the player's nerve.
   */
  private land(e: Entity, a: Actor, how: Guard) {
    const p = this.player;
    const def = ENEMIES[e.kind as keyof typeof ENEMIES];
    a.charge = null;
    a.cd = def.recover * jitter();
    const stop = how === 'perfect' ? PLAYER.perfectShield : how === 'guard' ? PLAYER.guardShield : 0;
    const dmg = Math.round(def.damage * (1 - stop));
    this.s.morale -= dmg;
    if (how === 'perfect') {
      this.s.counter = PLAYER.counterTime;
      this.s.counterTarget = e.id;
    }
    this.fb.enemyAttacked?.(e.id, p.x - e.x, p.z - e.z, how, dmg);
    this.say(
      how === 'perfect' ? TEXT.perfect(def.name, dmg) : how === 'guard' ? TEXT.guarded(def.name, dmg) : TEXT.enemyHit(def.name, dmg),
    );
    if (this.s.morale > 0) return false;
    this.s.morale = 0;
    this.finish(false);
    return true;
  }

  /**
   * An enemy sees the player when she is on one of the 8 tiles around the player (the 3 × 3
   * block, so just round a corner counts), or along a straight, open line of tiles within
   * sight range.
   */
  private sees(e: Entity, p: Entity) {
    if (Math.abs(e.x - p.x) <= 1 && Math.abs(e.z - p.z) <= 1) return true;
    if (e.x !== p.x && e.z !== p.z) return false;
    const n = Math.abs(e.x - p.x) + Math.abs(e.z - p.z);
    if (n > AI.sightRange) return false;
    const sx = Math.sign(p.x - e.x);
    const sz = Math.sign(p.z - e.z);
    for (let k = 1; k < n; k++) if (!isFloor(this.level, e.x + sx * k, e.z + sz * k)) return false;
    return true;
  }

  /** Enemies on the four tiles around the player. */
  adjacentEnemies() {
    const p = this.player;
    const out: { e: Entity; a: Actor; def: (typeof ENEMIES)[keyof typeof ENEMIES] }[] = [];
    for (const e of this.s.entities) {
      if (!isEnemy(e.kind) || Math.abs(e.x - p.x) + Math.abs(e.z - p.z) !== 1) continue;
      out.push({ e, a: this.s.actors.get(e.id)!, def: ENEMIES[e.kind] });
    }
    return out;
  }

  // ---------- real time ----------

  tick(dt: number) {
    this.s.attackCd = Math.max(0, this.s.attackCd - dt);
    this.s.sinceTap += dt;
    this.s.counter = Math.max(0, this.s.counter - dt);
    if (this.paused) return;
    const p = this.player;
    let changed = false;
    let toPlayer: Int32Array | undefined;
    for (const e of this.s.entities) {
      if (!isEnemy(e.kind)) continue;
      const def = ENEMIES[e.kind];
      const a = this.s.actors.get(e.id)!;
      const dist = Math.abs(e.x - p.x) + Math.abs(e.z - p.z);
      a.alert = this.sees(e, p) ? AI.giveUp : Math.max(0, a.alert - dt);

      // Charging: the bar fills, then the blow lands on whoever is still next to her.
      if (a.charge !== null) {
        a.charge += dt;
        if (a.charge < def.attackTime) continue;
        if (dist !== 1) {
          a.charge = null;
          a.cd = def.recover * jitter();
          continue;
        }
        if (this.land(e, a, this.s.guard ? 'guard' : 'hit')) return;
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
        a.win = rollWindow(def.blockWindow);
        changed = true;
        continue;
      }
      // Chase along the maze's corridors while she still has the player in mind: step to
      // whichever neighbouring tile is one step closer to the player by walking distance.
      toPlayer ??= distances(this.level, p.x, p.z);
      const w = this.level.width;
      const walk = toPlayer[e.z * w + e.x];
      if (walk > 0 && a.alert > 0) {
        const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
        for (const d of order) {
          const nx = e.x + DX[d];
          const nz = e.z + DZ[d];
          if (toPlayer[nz * w + nx] !== walk - 1) continue;
          const blocked =
            !isFloor(this.level, nx, nz) ||
            this.entityAt(nx, nz) ||
            (nx === p.x && nz === p.z) ||
            !!this.exitAt(nx, nz) ||
            this.isFoot(nx, nz);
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

  // ---------- the map ----------

  /** Open or close the map. The world pauses while it is open. */
  toggleMap() {
    if (this.s.over || this.s.dialogue.length) return;
    this.s.mode = this.s.mode === 'map' ? 'walk' : 'map';
    this.fb.modeChanged?.(this.s.mode);
    this.fb.hudChanged?.();
  }
}
