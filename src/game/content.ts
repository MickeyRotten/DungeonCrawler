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
  chestHeal: 8,
};

/** What a card aims at: one enemy (you pick who), every enemy, or yourself. */
export type CardTarget = 'one' | 'all' | 'self';

export interface CardDef {
  name: string;
  /** Energy it takes to play. */
  cost: number;
  target: CardTarget;
  /** Morale it takes off each enemy it hits. */
  damage?: number;
  /** Chance (0 to 1) that an enemy it hits, and who doesn't run, is stunned: she skips her next turn. */
  stun?: number;
  /** Block it gives the player. */
  block?: number;
  /** One short line on the card. */
  text: string;
}

/**
 * The cards. For now every one of them is always in hand: there is no deck yet.
 * Played in this order in the hand, left to right.
 */
export type CardId = 'stab' | 'slash' | 'kick' | 'defend';
export const CARDS: Record<CardId, CardDef> = {
  stab: { name: 'Stab', cost: 1, target: 'one', damage: 6, text: '6 damage to one enemy' },
  slash: { name: 'Slash', cost: 1, target: 'all', damage: 3, text: '3 damage to every enemy' },
  kick: { name: 'Kick', cost: 1, target: 'one', damage: 2, stun: 0.5, text: '2 damage, 50% to stun her for a round' },
  defend: { name: 'Defend', cost: 1, target: 'self', block: 5, text: '+5 block' },
};
export const CARD_IDS = Object.keys(CARDS) as CardId[];

/**
 * Card fights, in rounds. On your turn you have FIGHT.energy energy to play cards with;
 * when it runs out (or you end your turn) each enemy attacks in turn, and a new round
 * starts. Block soaks up damage before morale does, and is gone when your next turn starts.
 */
export const FIGHT = {
  /** Energy at the start of each of your turns. */
  energy: 3,
  /** Seconds an action takes to play out; nothing else happens meanwhile. */
  actionTime: 0.8,
  /** Seconds between your turn ending and the first enemy acting, and between rounds. */
  turnBeat: 0.5,
  /** The most enemies in one fight: bumping one starts a fight with 1 to this many of her kind. */
  maxEnemies: 3,
  /** Chance that Flee gets away. If not, your turn is over. */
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
  'Fights go in rounds. On your turn you get 3 energy, and every card costs 1: Stab one of them, Slash the lot, Kick to knock one silly, or Defend.',
  "Block from Defend soaks up their blows before they get to you, but it's gone by your next turn. Flee if it looks grim.",
  'Once your energy runs out, they all have a go at you. Then it starts over.',
  "Lost? Press M for a map of everywhere you've been. Right, I have a fireball to misfire. Good luck!",
];

export const TEXT = {
  opening: 'You wake in a cold stone corridor. Somewhere ahead, something giggles.',
  wall: 'You bump into the wall. It does not budge.',
  chest: (n: number) => `You open the chest: a flask of liquid courage! (+${n} morale)`,
  fightStart: (name: string, n: number) => (n === 1 ? `A ${name.toLowerCase()} squares up to you!` : `${n} ${name.toLowerCase()}s jump you!`),
  playerHit: (card: string, name: string, n: number) => `${card}! You hit ${name} for ${n}.`,
  enemyHit: (name: string, n: number, blocked: number) =>
    blocked === 0 ? `${name} hits you for ${n}.` : n === 0 ? `${name} hits your guard: all ${blocked} blocked.` : `${name} hits you for ${n} (${blocked} blocked).`,
  defend: (n: number, total: number) => `You raise your guard: +${n} block (${total}).`,
  stunned: (name: string) => `${name} reels, stunned!`,
  skips: (name: string) => `${name} is still seeing stars and loses her turn.`,
  fleeOk: 'You turn tail and run. Nobody saw that.',
  fleeFail: "You try to slip away, but they're having none of it. Your turn is over.",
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
