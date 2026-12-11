// Game rules: walking, bumping, enemy AI, starting and ending fights, and which tiles the
// player has seen. The fights themselves are in fight.ts. No drawing happens here; the game
// tells its `Feedback` listener what happened.

import { DX, DZ, type Dir, type Entity, type Level, distances, isExitKind, isFloor, stairsFoot, stairsWay } from '../world/level';
import { AI, ENEMIES, FIGHT, PLAYER, TEXT, VARENA_LINES, isEnemy } from './content';
import { Fight, type FightEnd, type FightFeedback } from './fight';

/** The change in yaw that turns the shortest way from one facing to another. */
const turnBy = (from: Dir, to: Dir) => {
  const q = (to - from + 4) % 4;
  return -(q === 3 ? -1 : q) * (Math.PI / 2);
};

/** An enemy on the map: when she acts next, whether she is dazed, and whether she is chasing. */
export interface Actor {
  /** Seconds until the enemy acts next (steps, or starts a fight); null until first set. */
  cd: number | null;
  /** Seconds left dazed (after the player fled from her): she can't move or start a fight. */
  stun: number;
  /**
   * Seconds she keeps chasing: reset to AI.giveUp whenever she sees the player, counting
   * down while she can't. At 0 she has given up (or never noticed the player).
   */
  alert: number;
}

/** A fresh enemy on the map, as she is before anything happens. */
export const newActor = (): Actor => ({ cd: null, stun: 0, alert: 0 });

export type Mode = 'walk' | 'map' | 'fight';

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
  actors: Map<number, Actor>;
  /** The fight going on, if any (mode is 'fight'), and the map enemy who started it. */
  fight: Fight | null;
  fightWith: number | null;
  log: string[];
  over: null | 'win' | 'lose';
  mode: Mode;
  dialogue: string[];
  /** Who is speaking the current dialogue, if anyone. */
  talkingTo: number | null;
}

/**
 * What the game reports to the screen. Every method is optional. In a fight, the fight's
 * own reports (FightFeedback: struck, attacked, routed, defended, stunned, skipped, fled,
 * turn) come through too.
 */
export interface Feedback extends Omit<FightFeedback, 'said'> {
  moved?(): void;
  bumped?(dir: Dir, amount: number): void;
  entitiesChanged?(): void;
  /** Someone disappeared in a flash. */
  vanished?(): void;
  modeChanged?(mode: Mode): void;
  /** A fight began (the scene changes to the fight room). */
  fightStarted?(): void;
  /** The fight is over: back to the map (unless lost, which also ends the game). */
  fightEnded?(end: FightEnd): void;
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
      if (isEnemy(e.kind)) actors.set(e.id, newActor());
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
      actors,
      fight: null,
      fightWith: null,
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
    return this.s.over !== null || this.s.mode !== 'walk' || this.s.dialogue.length > 0;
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
    // Stepping away never hurts: an enemy's blow lands on the tile she aimed at, and
    // misses if the player has left it (see tick).
    p.x = nx;
    p.z = nz;
    this.reveal();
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
    if (isEnemy(e.kind)) this.startFight(e);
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

  // ---------- fights ----------

  /**
   * A fight with the map enemy `e`: 1 to FIGHT.maxEnemies of her kind, picked at random.
   * The map waits while it lasts.
   */
  startFight(e: Entity) {
    if (this.s.fight || !isEnemy(e.kind)) return;
    const def = ENEMIES[e.kind];
    const lines = def.bump;
    this.say(lines[rnd(0, lines.length - 1)]);
    const s = this.s;
    const fb: FightFeedback = {
      struck: (id, n, card) => this.fb.struck?.(id, n, card),
      attacked: (id, n, blocked) => {
        this.fb.attacked?.(id, n, blocked);
        this.fb.hudChanged?.();
      },
      routed: (id) => this.fb.routed?.(id),
      defended: (n) => this.fb.defended?.(n),
      stunned: (id) => this.fb.stunned?.(id),
      skipped: (id) => this.fb.skipped?.(id),
      fled: (ok) => this.fb.fled?.(ok),
      turn: (phase) => this.fb.turn?.(phase),
      said: (line) => this.say(line),
    };
    const fight = new Fight(e.kind, rnd(1, FIGHT.maxEnemies), { get: () => s.morale, set: (v) => (s.morale = v) }, fb);
    s.fight = fight;
    s.fightWith = e.id;
    s.mode = 'fight';
    this.say(TEXT.fightStart(def.name, fight.foes.length));
    this.fb.modeChanged?.('fight');
    this.fb.fightStarted?.();
    this.fb.hudChanged?.();
  }

  /** The fight is over: win (the enemy leaves the map), flee (she stands dazed) or lose. */
  private endFight(end: FightEnd) {
    const s = this.s;
    const kind = s.fight!.kind;
    const id = s.fightWith!;
    s.fight = null;
    s.fightWith = null;
    s.mode = 'walk';
    if (end === 'won') {
      s.entities = s.entities.filter((q) => q.id !== id);
      s.actors.delete(id);
      this.say(TEXT.won(ENEMIES[kind].name));
    } else if (end === 'fled') {
      const a = s.actors.get(id);
      if (a) {
        a.stun = FIGHT.fleeDaze;
        a.cd = null;
      }
    }
    this.fb.modeChanged?.('walk');
    this.fb.fightEnded?.(end);
    if (end === 'lost') this.finish(false);
    this.fb.hudChanged?.();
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

  // ---------- real time ----------

  tick(dt: number) {
    const f = this.s.fight;
    if (f && this.s.over === null) {
      f.tick(dt);
      if (f.over) this.endFight(f.over);
      return;
    }
    if (this.paused) return;
    const p = this.player;
    let changed = false;
    let toPlayer: Int32Array | undefined;
    for (const e of this.s.entities) {
      if (!isEnemy(e.kind)) continue;
      const def = ENEMIES[e.kind];
      const a = this.s.actors.get(e.id)!;
      const dist = Math.abs(e.x - p.x) + Math.abs(e.z - p.z);

      // Dazed (the player fled from her): she just stands there, then comes to.
      if (a.stun > 0) {
        a.stun = Math.max(0, a.stun - dt);
        a.alert = 0;
        continue;
      }
      a.alert = this.sees(e, p) ? AI.giveUp : Math.max(0, a.alert - dt);

      if (a.cd === null) a.cd = 0.5 + Math.random() * 0.6;
      a.cd -= dt;
      if (a.cd > 0) continue;
      // She has caught up with the player: a fight.
      if (dist === 1 && a.alert > 0) {
        this.startFight(e);
        return;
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
        // Arriving next to the player: a short beat before the fight starts.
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

  /** Open or close the map. The world pauses while it is open. Not during a fight. */
  toggleMap() {
    if (this.s.over || this.s.dialogue.length || this.s.mode === 'fight') return;
    this.s.mode = this.s.mode === 'map' ? 'walk' : 'map';
    this.fb.modeChanged?.(this.s.mode);
    this.fb.hudChanged?.();
  }
}
