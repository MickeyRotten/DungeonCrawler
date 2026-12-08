// Game content: enemy stats, sprite sizes and every line of text, kept apart from the code.

import { ENEMY_DATA, NPC_DATA } from '../data/data';
import type { EntityKind } from '../world/level';

/** Stats, pictures and lines for every enemy, from src/data/enemies.json (edit them in the level editor). */
export const ENEMIES = ENEMY_DATA;
export type { EnemyDef } from '../data/data';
export type EnemyKind = string;

export function isEnemy(kind: EntityKind): kind is EnemyKind {
  return Object.hasOwn(ENEMIES, kind);
}

/** Sprite image and height in tiles for each kind that is drawn as a paper doll. */
export const SPRITES: Record<string, { img: string; height: number }> = {
  chest: { img: 'img/chest.png', height: 0.46 },
  ...Object.fromEntries(Object.entries({ ...ENEMY_DATA, ...NPC_DATA }).map(([k, d]) => [k, { img: d.img, height: d.height }])),
};

/** Varena, the guide at the start. Her name and picture come from src/data/npcs.json. */
export const VARENA = NPC_DATA.varena;

export const PLAYER = {
  morale: 20,
  /** A clean hit on an open enemy (stunned). A counter right after a good block deals double. */
  damage: [2, 4] as [number, number],
  /** A hit on an enemy's guard (not just blocked, not stunned) only glances off. */
  glancingDamage: 1,
  attackCooldown: 0.9,
  /** Share of an attack's damage the shield stops while Space is held (a plain block). */
  guardShield: 0.5,
  /** Share of an attack's damage a perfect block (Space tapped in the window) stops. */
  perfectShield: 1,
  /** A Space press this soon after the previous one can't be a perfect block, so mashing doesn't work. */
  retap: 0.4,
  /** Seconds after a perfect block in which an attack deals double damage, or Space kicks her back. */
  counterTime: 2,
  /** A kick that slams an enemy into a wall (or anything else) deals this and stuns her. */
  bashDamage: 1,
  stunTime: 1.5,
  chestHeal: 8,
};

export const AI = {
  /**
   * How many tiles down a corridor the player sees, and so maps. Matches the fog.
   * Enemies see the same distance: an enemy starts chasing when the player is in a straight,
   * open line from her within this many tiles.
   */
  sightRange: 5,
  /** Seconds an enemy keeps chasing after losing sight of the player before she gives up. */
  giveUp: 3,
  /** Seconds an enemy waits after stepping next to the player before charging. */
  firstAttackDelay: 0.35,
  /**
   * When an enemy flees, the others close by falter this many seconds before moving or
   * attacking, so one stepping into her place can't be mistaken for her.
   */
  falter: 1.2,
  /** How close (in tiles, as the crow flies) the others must be to see her flee. */
  falterRange: 4,
  idleRecheck: 0.5,
  jitter: 0.15,
  /**
   * How much an attack bar winds up: 0 fills at a steady speed, 1 starts from a standstill.
   * At 0.5 it starts at half speed and ends at one and a half times the speed.
   */
  windUp: 0.5,
  /** The perfect block window never starts in this first share of the attack bar. */
  windowEarliest: 0.3,
};

/** The guide at the start (Varena unless renamed) is the tutorial: she blocks the way out of the start until you talk to her. */
export const VARENA_LINES = [
  'Oh! A real adventurer. I was getting so bored waiting for one to stumble in here.',
  `I'm ${VARENA.name}. Sorceress. Mostly fireballs, occasionally the intended target.`,
  "There's a staircase down somewhere in this maze, past some very rude goblins and a few clingy slimes.",
  "Swing at them while they're on guard and you'll barely scratch them. Hold Space to hide behind your shield: it takes half the sting out, but you can't swing while you do.",
  'When one winds up a swing, a bar fills over her head. See the striped part? It moves every time. That is your moment.',
  "Tap Space right then for a perfect block: not a scratch, and she's wide open. Hit back quick with F for double, or tap Space again to kick her back into a wall.",
  'Or step away in that same moment and she swings at nothing. Step away too early and she whacks you in the back.',
  "Lost? Press M for a map of everywhere you've been. Right, I have a fireball to misfire. Good luck!",
];

export const TEXT = {
  opening: 'You wake in a cold stone corridor. Somewhere ahead, something giggles.',
  wall: 'You bump into the wall. It does not budge.',
  swingEmpty: 'You swing at the empty air. Very heroic.',
  wontHit: "You'd rather not hit that.",
  pressF: '(Press F to attack, Space to block.)',
  chest: (n: number) => `You open the chest: a flask of liquid courage! (+${n} morale)`,
  playerHit: (name: string, n: number) => `You hit the ${name.toLowerCase()} for ${n}.`,
  glancing: (name: string, n: number) =>
    `Your blade glances off the ${name.toLowerCase()}'s guard (${n}). Block her swing to open her up.`,
  counterHit: (name: string, n: number) => `Counter! You catch the ${name.toLowerCase()} off guard for ${n}.`,
  enemyHit: (name: string, n: number) => `The ${name.toLowerCase()} lunges and hits you for ${n}.`,
  perfect: (name: string, n: number) =>
    n > 0
      ? `Perfect block! Only ${n} of the ${name.toLowerCase()}'s blow gets through. Strike back now!`
      : `Perfect block! The ${name.toLowerCase()}'s blow bounces off your shield. Strike back now!`,
  guarded: (name: string, n: number) => `Your shield takes the ${name.toLowerCase()}'s blow: only ${n} gets through.`,
  guarding: 'You can’t swing with your shield up. Let go of Space first.',
  dodged: (name: string) => `You slip away just in time. The ${name.toLowerCase()} swings at empty air.`,
  opportunity: (name: string, n: number) =>
    `You turn away too soon and the ${name.toLowerCase()} catches you in the back for ${n}.`,
  bashPush: (name: string) => `You kick the ${name.toLowerCase()} back a step.`,
  bashSlam: (name: string, what: string, n: number) =>
    `You kick the ${name.toLowerCase()} into the ${what} for ${n}. She's seeing stars.`,
  falter: 'Seeing her run, the others hesitate.',
  varenaGone: `${VARENA.name} snaps her fingers and vanishes in a flash. A smell of singed eyebrows lingers.`,
  down: (name: string) => `You take the stairs down to ${name}.`,
  up: (name: string) => `You climb the stairs up to ${name}.`,
  noWayUp: 'The stairs up are blocked with rubble. The only way is down.',
  stairsSide: 'The stairs climb the other way. Go round to their foot.',
  winTitle: 'You escaped!',
  win: 'You head down the stairs to deeper, darker trouble.',
  loseTitle: 'Your nerve breaks',
  lose: 'You flee screaming back the way you came. The slimes will be telling this story for weeks.',
};
