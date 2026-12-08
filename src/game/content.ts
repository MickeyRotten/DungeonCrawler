// Game content: enemy stats, sprite sizes and every line of text, kept apart from the code.

import type { EntityKind } from '../world/level';

export type EnemyKind = 'goblin' | 'slime';

export interface EnemyDef {
  name: string;
  /** The enemy's health: at 0 she loses her nerve and runs. */
  morale: number;
  /** Morale the player loses when an attack lands unblocked. */
  damage: number;
  /** Seconds for the attack bar to fill. Lower is faster. */
  attackTime: number;
  /** The last part of the bar, as a fraction (0.25 = the last 25 %), where a block or a safe dodge works. */
  blockWindow: number;
  /** Seconds she pauses after an attack before charging the next. */
  recover: number;
  /** Seconds between steps while chasing. */
  moveEvery: number;
  bump: string[];
  death: string;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  goblin: {
    name: 'Goblin',
    morale: 8,
    damage: 3,
    attackTime: 1.1,
    blockWindow: 0.25,
    recover: 0.7,
    moveEvery: 0.8,
    bump: [
      'The goblin grins and jingles her belt of stolen keys at you.',
      '"Nice boots. Mine now. Hand them over."',
      'She bonks your shin with the club, just to see what happens.',
    ],
    death: 'The goblin yelps, drops her loot and scampers off into the dark.',
  },
  slime: {
    name: 'Slime',
    morale: 6,
    damage: 2,
    attackTime: 1.8,
    blockWindow: 0.35,
    recover: 1.0,
    moveEvery: 1.15,
    bump: [
      'The slime grins and lets a drip fall on your boot.',
      '"Ooh, a warm one. Come closer."',
      'You sink wrist-deep into goo. She giggles.',
    ],
    death: 'The slime bursts with a wet splat and seeps into the cracks.',
  },
};

export function isEnemy(kind: EntityKind): kind is EnemyKind {
  return kind === 'goblin' || kind === 'slime';
}

/** Sprite image and height in tiles for each kind that is drawn as a paper doll. */
export const SPRITES: Partial<Record<EntityKind, { img: string; height: number }>> = {
  goblin: { img: 'img/goblin.png', height: 0.7 },
  slime: { img: 'img/slime.png', height: 0.8 },
  chest: { img: 'img/chest.png', height: 0.46 },
  varena: { img: 'img/varena.png', height: 0.9 },
};

export const PLAYER = {
  morale: 20,
  /** A clean hit on an open enemy (stunned). A counter right after a good block deals double. */
  damage: [2, 4] as [number, number],
  /** A hit on an enemy's guard (not just blocked, not stunned) only glances off. */
  glancingDamage: 1,
  attackCooldown: 0.9,
  /** Share of an attack's damage the shield stops on a good block. */
  shield: 0.6,
  /** Seconds after a good block in which an attack deals double damage, or Space shield-bashes. */
  counterTime: 2,
  /** A shield bash that slams an enemy into a wall (or anything else) deals this and stuns her. */
  bashDamage: 1,
  stunTime: 1.5,
  /** Seconds the shield is stuck after a block outside any window, so mashing Space does not work. */
  fumble: 0.6,
  chestHeal: 8,
};

export const AI = {
  /** Enemies chase the player when within this many steps of walking (around corners, not through walls). */
  chaseRange: 6,
  /** How many tiles down a corridor the player sees, and so maps. Matches the fog. */
  sightRange: 5,
  /** Seconds an enemy waits after stepping next to the player before charging. */
  firstAttackDelay: 0.35,
  idleRecheck: 0.5,
  jitter: 0.15,
};

/** Varena is the tutorial: she blocks the way out of the start until you talk to her. */
export const VARENA_LINES = [
  'Oh! A real adventurer. I was getting so bored waiting for one to stumble in here.',
  "I'm Varena. Sorceress. Mostly fireballs, occasionally the intended target.",
  "There's a staircase down somewhere in this maze, past some very rude goblins and a few clingy slimes.",
  "Swing at them while they're on guard and you'll barely scratch them. When one winds up a swing, a bar fills over her head. See the striped end? That is your moment.",
  "Press Space right then and your shield takes most of it, and she's wide open. Hit back quick with F for double, or Space again to shove her into a wall.",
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
  blocked: (name: string, n: number) =>
    n > 0
      ? `You block the ${name.toLowerCase()}'s blow: only ${n} gets through. Strike back now!`
      : `You block the ${name.toLowerCase()}'s blow completely. Strike back now!`,
  fumble: 'You raise your shield too early and fumble it.',
  dodged: (name: string) => `You slip away just in time. The ${name.toLowerCase()} swings at empty air.`,
  opportunity: (name: string, n: number) =>
    `You turn away too soon and the ${name.toLowerCase()} catches you in the back for ${n}.`,
  bashPush: (name: string) => `Shield bash! The ${name.toLowerCase()} stumbles back a step.`,
  bashSlam: (name: string, what: string, n: number) =>
    `Shield bash! You slam the ${name.toLowerCase()} into the ${what} for ${n}. She's seeing stars.`,
  varenaGone: 'Varena snaps her fingers and vanishes in a flash. A smell of singed eyebrows lingers.',
  winTitle: 'You escaped!',
  win: 'You head down the stairs to deeper, darker trouble.',
  loseTitle: 'Your nerve breaks',
  lose: 'You flee screaming back the way you came. The slimes will be telling this story for weeks.',
};
