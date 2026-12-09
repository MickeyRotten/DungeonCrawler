// Game content: enemy stats, sprite sizes and every line of text, kept apart from the code.

import { ENEMY_DATA, NPC_DATA, type BreathDef } from '../data/data';
import { DEFAULT_BREATH } from '../render/breath';
import type { EntityKind } from '../world/level';

/** Stats, pictures and lines for every enemy, from src/data/enemies.json (edit them in the level editor). */
export const ENEMIES = ENEMY_DATA;
export type { EnemyDef } from '../data/data';
export type EnemyKind = string;

export function isEnemy(kind: EntityKind): kind is EnemyKind {
  return Object.hasOwn(ENEMIES, kind);
}

/**
 * Sprite image and height in tiles for each kind that is drawn as a paper doll, and for
 * the people (enemies and NPCs) where her chest is, so she breathes. Chests don't breathe.
 */
export const SPRITES: Record<string, { img: string; height: number; breath?: BreathDef }> = {
  chest: { img: 'img/chest.png', height: 0.46 },
  ...Object.fromEntries(
    Object.entries({ ...ENEMY_DATA, ...NPC_DATA }).map(([k, d]) => [k, { img: d.img, height: d.height, breath: d.breath ?? DEFAULT_BREATH }]),
  ),
};

/** Varena, the guide at the start. Her name and picture come from src/data/npcs.json. */
export const VARENA = NPC_DATA.varena;

export const PLAYER = {
  morale: 20,
  /** A hit: any swing that isn't a parry. It doesn't stop her attack: if she is winding up, her blow still lands. */
  damage: [2, 4] as [number, number],
  attackCooldown: 0.7,
  /** Seconds an enemy stays staggered once her stagger pips are full: she can't attack or move. */
  staggerTime: 2,
  /** Hits on a staggered enemy deal this many times the damage. */
  staggerMultiplier: 3,
  /** Seconds before the next kick, after one that shoved her or sent her flying. */
  kickCooldown: 2,
  /** A kick sends a staggered enemy flying up to this many tiles. */
  flyTiles: 3,
  /** A flying enemy that hits a wall (or a chest, a person, stairs) takes this. */
  flyWallDamage: 6,
  /** A flying enemy that hits another enemy: both take this. */
  flyEnemyDamage: 4,
  /** A kick that shoves an enemy (not staggered) into a wall or anything else deals this and stuns her. */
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
  /** Seconds an enemy waits after stepping next to the player before winding up. */
  firstAttackDelay: 0.1,
  /**
   * When an enemy flees, the others close by falter this many seconds before moving or
   * attacking, so one stepping into her place can't be mistaken for her.
   */
  falter: 1.2,
  /** How close (in tiles, as the crow flies) the others must be to see her flee. */
  falterRange: 4,
  idleRecheck: 0.5,
  /** Steps while chasing come a little early or late, by up to this share, so enemies don't march in step. */
  stepJitter: 0.15,
};

/** The guide at the start (Varena unless renamed) is the tutorial: she blocks the way out of the start until you talk to her. */
export const VARENA_LINES = [
  'Oh! A real adventurer. I was getting so bored waiting for one to stumble in here.',
  `I'm ${VARENA.name}. Sorceress. Mostly fireballs, occasionally the intended target.`,
  "There's a staircase down somewhere in this maze, past some very rude goblins and a few clingy slimes.",
  'F swings your sword. Hit them whenever you like, but it won’t stop a swing that’s already coming: you’ll trade blows.',
  'When one winds up, a bar fills over her head. See the marked bit at the end? Swing right then and you parry: no harm done, and she loses her footing a little.',
  'Three parries and she staggers, seeing stars. Hit her then for three times the damage, or press Space to kick her flying into a wall.',
  "Space kicks any time, too: it shoves her back a step. Or just step out of the way: her blow hits the spot where you stood, so if you're gone, she swings at nothing.",
  "Lost? Press M for a map of everywhere you've been. Right, I have a fireball to misfire. Good luck!",
];

export const TEXT = {
  opening: 'You wake in a cold stone corridor. Somewhere ahead, something giggles.',
  wall: 'You bump into the wall. It does not budge.',
  swingEmpty: 'You swing at the empty air. Very heroic.',
  wontHit: "You'd rather not hit that.",
  pressF: '(Press F to attack, Space to kick.)',
  chest: (n: number) => `You open the chest: a flask of liquid courage! (+${n} morale)`,
  playerHit: (name: string, n: number) => `You hit the ${name.toLowerCase()} for ${n}.`,
  staggeredHit: (name: string, n: number) => `The ${name.toLowerCase()} can't defend herself: you hit her for ${n}!`,
  parry: (name: string, pips: number, of: number) =>
    `Parry! You knock the ${name.toLowerCase()}'s blow aside (${pips}/${of}).`,
  staggered: (name: string) => `Parry! The ${name.toLowerCase()} staggers, seeing stars. Hit her hard, or kick her!`,
  enemyHit: (name: string, n: number) => `The ${name.toLowerCase()} hits you for ${n}.`,
  dodged: (name: string) => `You slip away just in time. The ${name.toLowerCase()} swings at empty air.`,
  kickAir: 'You kick at nothing.',
  kickTired: 'Your leg needs a moment before the next kick.',
  kickStill: (name: string) => `You kick the ${name.toLowerCase()}. She doesn't budge.`,
  bashPush: (name: string) => `You kick the ${name.toLowerCase()} back a step.`,
  bashSlam: (name: string, what: string, n: number) =>
    `You kick the ${name.toLowerCase()} into the ${what} for ${n}. She's seeing stars.`,
  flyLand: (name: string) => `You kick the ${name.toLowerCase()} flying! She tumbles down the corridor.`,
  flySlam: (name: string, what: string, n: number) =>
    `You kick the ${name.toLowerCase()} flying into the ${what} for ${n}!`,
  flyCrash: (name: string, other: string, n: number) =>
    `You kick the ${name.toLowerCase()} flying into the ${other.toLowerCase()}: ${n} each!`,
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
