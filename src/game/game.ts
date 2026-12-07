// Game rules: walking, bumping, fighting, enemy AI and the top-down push mode.
// No drawing happens here; the game tells its `Feedback` listener what happened.

import { BLOCK, DX, DZ, type Dir } from '../puzzle/blocks';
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
  slideBlocks,
} from '../puzzle/board';
import type { Level } from '../puzzle/level';
import { AI, ENEMIES, PLAYER, TEXT, VARENA_LINES, isEnemy } from './content';

export interface Actor {
  hp: number;
  /** Seconds until the enemy acts next; null until first set. */
  cd: number | null;
  /** True once the enemy has waited out its first-attack delay next to the player. */
  ready: boolean;
}

export type Mode = 'walk' | 'map';

export interface GameState {
  level: Level;
  board: BoardState;
  facing: Dir;
  /** Camera yaw in radians, kept unwrapped so turns always animate the short way. */
  yaw: number;
  hp: number;
  max: number;
  attackCd: number;
  actors: Map<number, Actor>;
  /** Explored flag per board block position, plus the spare's. Moves with the blocks. */
  seen: boolean[];
  spareSeen: boolean;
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
  enemyStruck?(id: number): void;
  enemyAttacked?(id: number, dx: number, dz: number): void;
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
      if (isEnemy(e.kind)) actors.set(e.id, { hp: ENEMIES[e.kind].hp, cd: null, ready: false });
    }
    this.s = {
      level: this.level,
      board,
      facing: this.level.facing,
      yaw: -this.level.facing * (Math.PI / 2),
      hp: PLAYER.hp,
      max: PLAYER.hp,
      attackCd: 0,
      actors,
      seen: board.blocks.map(() => false),
      spareSeen: false,
      log: [],
      over: null,
      mode: 'walk',
      slot: 0,
      pushCount: 0,
      dialogue: [],
      talkingTo: null,
    };
    this.reveal();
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
    p.x = nx;
    p.z = nz;
    this.reveal();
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
      const heal = Math.min(PLAYER.chestHeal, this.s.max - this.s.hp);
      this.s.hp += heal;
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
    const dmg = rnd(...PLAYER.damage);
    actor.hp -= dmg;
    this.fb.enemyStruck?.(e.id);
    let msg = TEXT.playerHit(def.name, dmg);
    if (actor.hp <= 0) {
      this.s.board.entities = this.s.board.entities.filter((q) => q !== e);
      this.s.actors.delete(e.id);
      msg += ` ${def.death}`;
      this.fb.entitiesChanged?.();
    }
    this.say(msg);
  }

  /** Mark blocks within 2 tiles of the player as explored. */
  private reveal() {
    const p = this.player;
    const { size } = this.s.board;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = p.x + dx;
        const z = p.z + dz;
        if (x < 0 || z < 0 || x >= size * BLOCK || z >= size * BLOCK) continue;
        this.s.seen[Math.floor(z / BLOCK) * size + Math.floor(x / BLOCK)] = true;
      }
    }
  }

  // ---------- real time ----------

  tick(dt: number) {
    this.s.attackCd = Math.max(0, this.s.attackCd - dt);
    if (this.paused) return;
    const p = this.player;
    const st = this.stairs();
    let changed = false;
    for (const e of this.s.board.entities) {
      if (!isEnemy(e.kind)) continue;
      const def = ENEMIES[e.kind];
      const a = this.s.actors.get(e.id)!;
      if (a.cd === null) a.cd = 0.5 + Math.random() * 0.6;
      a.cd -= dt;
      if (a.cd > 0) continue;
      const dist = Math.abs(e.x - p.x) + Math.abs(e.z - p.z);
      if (dist === 1) {
        if (!a.ready) {
          a.ready = true;
          a.cd = AI.firstAttackDelay;
          continue;
        }
        const dmg = rnd(...def.damage);
        this.s.hp -= dmg;
        a.cd = def.attackEvery * jitter();
        this.fb.enemyAttacked?.(e.id, p.x - e.x, p.z - e.z);
        this.say(TEXT.enemyHit(def.name, dmg));
        if (this.s.hp <= 0) {
          this.s.hp = 0;
          this.finish(false);
          return;
        }
        continue;
      }
      a.ready = false;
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
        a.cd = def.moveEvery * jitter();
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
    // The explored map moves with the blocks.
    const flags = slideBlocks(this.s.seen.map(Number), before.size, Number(this.s.spareSeen), push);
    this.s.seen = flags.blocks.map(Boolean);
    this.s.spareSeen = Boolean(flags.out);
    this.s.board = after;
    // Enemies that moved need a fresh approach before attacking.
    for (const a of this.s.actors.values()) a.ready = false;
    this.reveal();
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
