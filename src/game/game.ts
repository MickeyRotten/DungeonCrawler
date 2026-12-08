// Game rules: walking, bumping, fighting, enemy AI, and which tiles the player has seen.
// No drawing happens here; the game tells its `Feedback` listener what happened.

import { DX, DZ, type Dir, type Entity, type Level, distances, isFloor } from '../world/level';
import { AI, ENEMIES, PLAYER, TEXT, VARENA_LINES, isEnemy } from './content';

export interface Actor {
  morale: number;
  /** Seconds until the enemy acts next; null until first set. */
  cd: number | null;
  /** Seconds into the current attack, or null when not charging. The attack bar is charge / attackTime. */
  charge: number | null;
  /** Seconds left stunned after a kick into a wall: she can't move or attack. */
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
  /** Seconds the shield stays stuck after a badly timed block. */
  blockLock: number;
  /** Seconds left in which an attack counts double, or Space bashes, after a good block. */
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
  /** A blow landed. If it was blocked, saved is how much damage the shield stopped. */
  enemyAttacked?(id: number, dx: number, dz: number, blocked: boolean, saved: number): void;
  /** Space was pressed: good says whether it caught an attack window. */
  blockRaised?(good: boolean): void;
  dodged?(): void;
  /** A kick pushed an enemy back, or slammed her into something and stunned her. */
  bashed?(id: number, slammed: boolean, damage: number): void;
  entitiesChanged?(): void;
  /** Someone disappeared in a flash. */
  vanished?(): void;
  modeChanged?(mode: Mode): void;
  ended?(win: boolean): void;
  hudChanged?(): void;
}

const rnd = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
const jitter = () => 1 - AI.jitter + Math.random() * AI.jitter * 2;

export class Game {
  s!: GameState;
  private fb: Feedback = {};

  constructor(
    private level: Level,
    feedback: Feedback = {},
  ) {
    this.reset();
    // Listen only once set up, so no feedback fires from inside the constructor.
    this.fb = feedback;
  }

  reset() {
    const entities = this.level.entities.map((e) => ({ ...e }));
    const actors = new Map<number, Actor>();
    for (const e of entities) {
      if (isEnemy(e.kind)) actors.set(e.id, { morale: ENEMIES[e.kind].morale, cd: null, charge: null, stun: 0 });
    }
    this.s = {
      level: this.level,
      entities,
      seen: this.level.floor.map(() => false),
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
    return this.s.entities.find((e) => e.x === x && e.z === z && e.kind !== 'player' && e.kind !== 'stairs');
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

  private stairs(): Entity {
    return this.s.entities.find((e) => e.kind === 'stairs')!;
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
        this.fb.enemyAttacked?.(e.id, p.x - e.x, p.z - e.z, false, 0);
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
    return isEnemy(e.kind) ? ENEMIES[e.kind].death : '';
  }

  /**
   * Space. Inside an attack's block window it blocks: the blow lands on the shield at once,
   * softened, and the counter opens. Right after a good block (the same
   * 2 s as the counter) it kicks back the enemy who was blocked. Otherwise the shield
   * comes up too early and sticks for a moment.
   */
  block() {
    if (this.paused || this.s.blockLock > 0) return;
    const near = this.adjacentEnemies();
    const caught = near.filter(({ a, def }) => inWindow(a, def.attackTime, def.blockWindow));
    if (caught.length > 0) {
      this.fb.blockRaised?.(true);
      for (const { e, a } of caught) if (this.land(e, a, true)) return;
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
    const d = ([0, 1, 2, 3] as Dir[]).find((i) => DX[i] === dx && DZ[i] === dz)!;
    this.fb.bumped?.(d, 0.2);
    const st = this.stairs();
    const wall = !isFloor(this.level, tx, tz);
    const thing = wall ? undefined : this.entityAt(tx, tz);
    if (!wall && !thing && !(tx === st.x && tz === st.z)) {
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
   * An enemy's blow lands on the player now: in full, or softened by the shield (which
   * opens the counter on her). Returns true if it broke the player's nerve.
   */
  private land(e: Entity, a: Actor, blocked: boolean) {
    const p = this.player;
    const def = ENEMIES[e.kind as keyof typeof ENEMIES];
    a.charge = null;
    a.cd = def.recover * jitter();
    const dmg = blocked ? Math.round(def.damage * (1 - PLAYER.shield)) : def.damage;
    this.s.morale -= dmg;
    if (blocked) {
      this.s.counter = PLAYER.counterTime;
      this.s.counterTarget = e.id;
    }
    this.fb.enemyAttacked?.(e.id, p.x - e.x, p.z - e.z, blocked, def.damage - dmg);
    this.say(blocked ? TEXT.blocked(def.name, dmg) : TEXT.enemyHit(def.name, dmg));
    if (this.s.morale > 0) return false;
    this.s.morale = 0;
    this.finish(false);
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
    this.s.blockLock = Math.max(0, this.s.blockLock - dt);
    this.s.counter = Math.max(0, this.s.counter - dt);
    if (this.paused) return;
    const p = this.player;
    const st = this.stairs();
    let changed = false;
    let toPlayer: Int32Array | undefined;
    for (const e of this.s.entities) {
      if (!isEnemy(e.kind)) continue;
      const def = ENEMIES[e.kind];
      const a = this.s.actors.get(e.id)!;
      const dist = Math.abs(e.x - p.x) + Math.abs(e.z - p.z);

      // Charging: the bar fills, then the blow lands on whoever is still next to her.
      if (a.charge !== null) {
        a.charge += dt;
        if (a.charge < def.attackTime) continue;
        if (dist !== 1) {
          a.charge = null;
          a.cd = def.recover * jitter();
          continue;
        }
        if (this.land(e, a, false)) return;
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
      // Chase along the maze's corridors: step to whichever neighbouring tile is one
      // step closer to the player by walking distance.
      toPlayer ??= distances(this.level, p.x, p.z);
      const w = this.level.width;
      const walk = toPlayer[e.z * w + e.x];
      if (walk > 0 && walk <= AI.chaseRange) {
        const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
        for (const d of order) {
          const nx = e.x + DX[d];
          const nz = e.z + DZ[d];
          if (toPlayer[nz * w + nx] !== walk - 1) continue;
          const blocked =
            !isFloor(this.level, nx, nz) ||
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

  // ---------- the map ----------

  /** Open or close the map. The world pauses while it is open. */
  toggleMap() {
    if (this.s.over || this.s.dialogue.length) return;
    this.s.mode = this.s.mode === 'map' ? 'walk' : 'map';
    this.fb.modeChanged?.(this.s.mode);
    this.fb.hudChanged?.();
  }
}
