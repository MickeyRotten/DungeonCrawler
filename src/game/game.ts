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
  /** Seconds into the current wind-up, or null when not winding up. The attack bar is charge / attackTime. */
  charge: number | null;
  /** Seconds left stunned after a kick into a wall: she can't move or attack. */
  stun: number;
  /** Stagger pips filled: one per parry. When all her pips are full she is staggered. */
  stagger: number;
  /** Seconds left staggered: she can't attack or move, hits on her deal triple, and a kick sends her flying. */
  staggered: number;
  /**
   * Seconds she keeps chasing: reset to AI.giveUp whenever she sees the player, counting
   * down while she can't. At 0 she has given up (or never noticed the player).
   */
  alert: number;
}

/** A fresh enemy, as she is before the fight. */
export const newActor = (morale: number): Actor => ({ morale, cd: null, charge: null, stun: 0, stagger: 0, staggered: 0, alert: 0 });

/** How full an enemy's attack bar is, 0 to 1, or null when she is not winding up. It fills at a steady speed. */
export function chargeOf(a: Actor, attackTime: number): number | null {
  return a.charge === null ? null : Math.min(1, a.charge / attackTime);
}

/**
 * True in the parry window: the last `window` seconds of her wind-up, the marked end of her
 * bar. A swing that starts now parries; a step away now dodges cleanly.
 */
export function inWindow(a: Actor, attackTime: number, window: number): boolean {
  return a.charge !== null && attackTime - a.charge <= window + 1e-9;
}

/** Her pause after an attack: a random time between her shortest and longest pause. */
export function pauseOf(def: { pauseMin: number; pauseMax: number }): number {
  return def.pauseMin + Math.random() * Math.max(0, def.pauseMax - def.pauseMin);
}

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
  /** Seconds before the player can kick again. */
  kickCd: number;
  actors: Map<number, Actor>;
  log: string[];
  over: null | 'win' | 'lose';
  mode: Mode;
  dialogue: string[];
  /** Who is speaking the current dialogue, if anyone. */
  talkingTo: number | null;
}

/** What stopped a kicked enemy: its name (wall, chest, Goblin...) and, if it was an enemy, who. */
interface Blocker {
  what: string;
  enemy?: Entity;
}

/** How a kick went: a shove back a tile, a shove into something (she's stunned), flying (staggered) and landing, flying into something, or nothing. */
export type KickResult = 'push' | 'slam' | 'fly' | 'flySlam' | 'still';

/** What the game reports to the screen. Every method is optional. */
export interface Feedback {
  moved?(): void;
  bumped?(dir: Dir, amount: number): void;
  swung?(): void;
  /** The player hit an enemy: a plain hit, or a triple-damage hit on a staggered one. */
  enemyStruck?(id: number, how: 'hit' | 'staggered', damage: number): void;
  /** A swing in her window knocked her blow aside. `pips` filled of `of`; `staggered` if that filled them. */
  parried?(id: number, pips: number, of: number, staggered: boolean): void;
  /** A blow landed on the player for `taken` damage. */
  enemyAttacked?(id: number, dx: number, dz: number, taken: number): void;
  dodged?(): void;
  /** The boot went out: at nothing (id null), or at an enemy, with what happened and the damage dealt. */
  kicked?(id: number | null, how: KickResult | 'air', damage: number): void;
  /** Another enemy was hit by one kicked flying into her. */
  crashed?(id: number, damage: number): void;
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
const jitter = () => 1 - AI.stepJitter + Math.random() * AI.stepJitter * 2;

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
      if (isEnemy(e.kind)) actors.set(e.id, newActor(ENEMIES[e.kind].morale));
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
      kickCd: 0,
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
      const safe = inWindow(a, def.attackTime, def.parryWindow);
      a.charge = null;
      a.cd = pauseOf(def);
      if (safe) {
        this.say(TEXT.dodged(def.name));
        this.fb.dodged?.();
      } else {
        this.s.morale -= def.damage;
        this.fb.enemyAttacked?.(e.id, p.x - e.x, p.z - e.z, def.damage);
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

  /** The enemy right in front of the player, if there is one. */
  private enemyAhead() {
    const p = this.player;
    const e = this.entityAt(p.x + DX[this.s.facing], p.z + DZ[this.s.facing]);
    if (!e || !isEnemy(e.kind)) return undefined;
    return { e, a: this.s.actors.get(e.id)!, def: ENEMIES[e.kind] };
  }

  /** True if the enemy in front is staggered: F hits for triple and Space kicks her flying. */
  get staggeredAhead(): boolean {
    return (this.enemyAhead()?.a.staggered ?? 0) > 0;
  }

  /**
   * F: swing at whoever is in front. A swing that starts in her parry window knocks her blow
   * aside (no damage either way) and fills one of her stagger pips. Any other swing hits, and
   * doesn't stop her: a blow she is winding up still lands. A staggered enemy takes triple.
   */
  attack() {
    if (this.paused || this.s.attackCd > 0) return;
    this.s.attackCd = PLAYER.attackCooldown;
    const p = this.player;
    const d = this.s.facing;
    this.fb.bumped?.(d, 0.18);
    this.fb.swung?.();
    const ahead = this.enemyAhead();
    if (!ahead) {
      this.say(this.entityAt(p.x + DX[d], p.z + DZ[d]) ? TEXT.wontHit : TEXT.swingEmpty);
      return;
    }
    const { e, a, def } = ahead;
    if (a.staggered <= 0 && inWindow(a, def.attackTime, def.parryWindow)) {
      a.charge = null;
      a.cd = pauseOf(def);
      a.stagger = Math.min(def.stagger, a.stagger + 1);
      const staggered = a.stagger >= def.stagger;
      if (staggered) a.staggered = PLAYER.staggerTime;
      this.fb.parried?.(e.id, a.stagger, def.stagger, staggered);
      this.say(staggered ? TEXT.staggered(def.name) : TEXT.parry(def.name, a.stagger, def.stagger));
      return;
    }
    const big = a.staggered > 0;
    const dmg = rnd(...PLAYER.damage) * (big ? PLAYER.staggerMultiplier : 1);
    a.morale -= dmg;
    this.fb.enemyStruck?.(e.id, big ? 'staggered' : 'hit', dmg);
    const msg = big ? TEXT.staggeredHit(def.name, dmg) : TEXT.playerHit(def.name, dmg);
    this.say(a.morale <= 0 ? `${msg} ${this.rout(e)}` : msg);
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
   * Space: kick whoever is in front. A staggered enemy flies back up to PLAYER.flyTiles tiles,
   * hurt by whatever stops her. Otherwise a kickable one is shoved back a tile (and stunned if
   * something is in the way), and one that isn't kickable doesn't budge.
   */
  kick() {
    if (this.paused) return;
    const ahead = this.enemyAhead();
    if (!ahead) {
      this.fb.kicked?.(null, 'air', 0);
      this.say(TEXT.kickAir);
      return;
    }
    const { e, a, def } = ahead;
    const flying = a.staggered > 0;
    if (!flying && !def.kickable) {
      this.fb.kicked?.(e.id, 'still', 0);
      this.say(TEXT.kickStill(def.name));
      return;
    }
    if (this.s.kickCd > 0) {
      this.say(TEXT.kickTired);
      return;
    }
    this.s.kickCd = PLAYER.kickCooldown;
    this.fb.bumped?.(this.s.facing, 0.2);
    if (flying) this.fly(e, a, def);
    else this.shove(e, a, def);
    this.fb.hudChanged?.();
  }

  /** What stops something moving onto a tile: a wall, someone, stairs, or the foot of stairs up. */
  private blocker(x: number, z: number): Blocker | null {
    if (!isFloor(this.level, x, z)) return { what: 'wall' };
    const thing = this.entityAt(x, z);
    if (thing) return isEnemy(thing.kind) ? { what: ENEMIES[thing.kind].name, enemy: thing } : { what: thing.kind };
    if (this.exitAt(x, z)) return { what: 'stairs' };
    return null;
  }

  /** A kick on an enemy who isn't staggered: one tile straight back; if something is in the way, she hits it and is stunned. */
  private shove(e: Entity, a: Actor, def: (typeof ENEMIES)[string]) {
    const dx = DX[this.s.facing];
    const dz = DZ[this.s.facing];
    a.charge = null;
    const hit = this.blocker(e.x + dx, e.z + dz);
    if (!hit) {
      e.x += dx;
      e.z += dz;
      a.cd = def.moveEvery;
      this.fb.kicked?.(e.id, 'push', 0);
      this.say(TEXT.bashPush(def.name));
      return;
    }
    a.morale -= PLAYER.bashDamage;
    a.stun = PLAYER.stunTime;
    this.fb.kicked?.(e.id, 'slam', PLAYER.bashDamage);
    const msg = TEXT.bashSlam(def.name, hit.what.toLowerCase(), PLAYER.bashDamage);
    this.say(a.morale <= 0 ? `${msg} ${this.rout(e)}` : msg);
  }

  /**
   * A kick on a staggered enemy: she flies straight back up to PLAYER.flyTiles tiles. A wall
   * or anything solid stops her and hurts her; another enemy stops her and they both get hurt;
   * with nothing in the way she just lands. Either way the stagger is over.
   */
  private fly(e: Entity, a: Actor, def: (typeof ENEMIES)[string]) {
    const dx = DX[this.s.facing];
    const dz = DZ[this.s.facing];
    a.charge = null;
    a.staggered = 0;
    a.stagger = 0;
    a.cd = pauseOf(def);
    let hit: Blocker | null = null;
    for (let k = 0; k < PLAYER.flyTiles; k++) {
      hit = this.blocker(e.x + dx, e.z + dz);
      if (hit) break;
      e.x += dx;
      e.z += dz;
    }
    // Nobody lands on the foot of stairs up (that's where the player arrives): she stops short.
    while (!hit && this.isFoot(e.x, e.z)) {
      e.x -= dx;
      e.z -= dz;
    }
    if (!hit) {
      this.fb.kicked?.(e.id, 'fly', 0);
      this.say(TEXT.flyLand(def.name));
      return;
    }
    const other = hit.enemy;
    const dmg = other ? PLAYER.flyEnemyDamage : PLAYER.flyWallDamage;
    a.morale -= dmg;
    this.fb.kicked?.(e.id, 'flySlam', dmg);
    let msg = other ? TEXT.flyCrash(def.name, hit.what, dmg) : TEXT.flySlam(def.name, hit.what.toLowerCase(), dmg);
    if (other) {
      const oa = this.s.actors.get(other.id)!;
      oa.morale -= dmg;
      this.fb.crashed?.(other.id, dmg);
      if (oa.morale <= 0) msg += ` ${this.rout(other)}`;
    }
    this.say(a.morale <= 0 ? `${msg} ${this.rout(e)}` : msg);
  }

  /** An enemy's blow lands on the player now. Returns true if it broke the player's nerve. */
  private land(e: Entity, a: Actor) {
    const p = this.player;
    const def = ENEMIES[e.kind as keyof typeof ENEMIES];
    a.charge = null;
    a.cd = pauseOf(def);
    this.s.morale -= def.damage;
    this.fb.enemyAttacked?.(e.id, p.x - e.x, p.z - e.z, def.damage);
    this.say(TEXT.enemyHit(def.name, def.damage));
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
    this.s.kickCd = Math.max(0, this.s.kickCd - dt);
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

      // Staggered: she reels, then steadies with her pips emptied.
      if (a.staggered > 0) {
        a.charge = null;
        a.staggered = Math.max(0, a.staggered - dt);
        if (a.staggered === 0) {
          a.stagger = 0;
          a.cd = AI.firstAttackDelay;
          changed = true;
        }
        continue;
      }

      // Winding up: the bar fills, then the blow lands on whoever is still next to her.
      if (a.charge !== null) {
        a.charge += dt;
        if (a.charge < def.attackTime) continue;
        if (dist !== 1) {
          a.charge = null;
          a.cd = pauseOf(def);
          continue;
        }
        if (this.land(e, a)) return;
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
        // Arriving next to the player: a short beat before the first wind-up starts.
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
