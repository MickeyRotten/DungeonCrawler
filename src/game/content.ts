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
  /** A hit in a fight: a random whole number from the first to the second. */
  damage: [5, 8] as [number, number],
  /** How fast the player's turn gauge fills in a fight (see EnemyDef.speed). */
  speed: 14,
  chestHeal: 8,
};

/**
 * Turn-based fights (ATB): everyone's turn gauge fills in real time, at their speed; when
 * it is full they act. Time keeps running while the player picks a command.
 */
export const FIGHT = {
  /** Seconds a gauge takes to fill at speed 10. */
  turnSeconds: 4,
  /** Seconds an action takes to play out; every gauge waits meanwhile. */
  actionTime: 0.8,
  /** The most enemies in one fight: bumping one starts a fight with 1 to this many of her kind. */
  maxEnemies: 3,
  /** How full each gauge starts: the player's, and each enemy's at random up to this. */
  playerStart: 0.6,
  enemyStartMax: 0.5,
  /** Chance that Flee gets away. */
  fleeChance: 0.5,
  /** Seconds the enemy you fled from stands dazed on the map, so you can get away. */
  fleeDaze: 3,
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
  /** Seconds an enemy waits after stepping next to the player before the fight starts. */
  firstAttackDelay: 0.1,
  idleRecheck: 0.5,
  /** Steps while chasing come a little early or late, by up to this share, so enemies don't march in step. */
  stepJitter: 0.15,
};

/** The guide at the start (Varena unless renamed) is the tutorial: she blocks the way out of the start until you talk to her. */
export const VARENA_LINES = [
  'Oh! A real adventurer. I was getting so bored waiting for one to stumble in here.',
  `I'm ${VARENA.name}. Sorceress. Mostly fireballs, occasionally the intended target.`,
  "There's a staircase down somewhere in this maze, past some very rude goblins and a few clingy slimes.",
  "Walk into one, or let her catch you, and it's a fight. They never come alone: up to three of a kind.",
  'Watch the bars. Everyone acts when their gauge fills, the quick ones more often. The strip at the top shows who goes next.',
  'When yours fills, pick: Attack (then who), Defend to take half damage until your next turn, or Flee if it looks grim.',
  "Don't dawdle: they don't wait for you to make up your mind.",
  "Lost? Press M for a map of everywhere you've been. Right, I have a fireball to misfire. Good luck!",
];

export const TEXT = {
  opening: 'You wake in a cold stone corridor. Somewhere ahead, something giggles.',
  wall: 'You bump into the wall. It does not budge.',
  chest: (n: number) => `You open the chest: a flask of liquid courage! (+${n} morale)`,
  fightStart: (name: string, n: number) => (n === 1 ? `A ${name.toLowerCase()} squares up to you!` : `${n} ${name.toLowerCase()}s jump you!`),
  playerHit: (name: string, n: number) => `You hit ${name} for ${n}.`,
  enemyHit: (name: string, n: number, defended: boolean) => (defended ? `${name} hits your guard for ${n}.` : `${name} hits you for ${n}.`),
  defend: 'You raise your guard.',
  fleeOk: 'You turn tail and run. Nobody saw that.',
  fleeFail: "You try to slip away, but they're having none of it.",
  routed: (name: string) => `${name} loses her nerve and runs off!`,
  won: (name: string) => `The ${name.toLowerCase()}s are routed. The corridor is yours.`,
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
