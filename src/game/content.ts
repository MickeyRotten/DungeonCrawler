// Game content: enemy stats, sprite sizes and every line of text, kept apart from the code.

import type { EntityKind } from '../world/level';

export interface EnemyDef {
  name: string;
  /** The enemy's health: at 0 she loses her nerve and runs. */
  morale: number;
  /** Morale the player loses when an attack lands unblocked. */
  damage: number;
  /** Seconds for the attack bar to fill. Lower is faster. */
  attackTime: number;
  /**
   * Length of the perfect block / safe dodge window, as a share of the bar (0.18 = 18 %).
   * Each attack puts it somewhere new, never in the first part of the bar (AI.windowEarliest).
   */
  blockWindow: number;
  /** Seconds she pauses after an attack before charging the next. */
  recover: number;
  /** Seconds between steps while chasing. */
  moveEvery: number;
  bump: string[];
  death: string;
}

/** Stats for every enemy. Each key is a kind from THINGS (src/world/catalog.ts). */
export const ENEMIES = {
  goblin: {
    name: 'Goblin',
    morale: 8,
    damage: 3,
    attackTime: 1.1,
    blockWindow: 0.18,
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
    blockWindow: 0.25,
    recover: 1.0,
    moveEvery: 1.15,
    bump: [
      'The slime grins and lets a drip fall on your boot.',
      '"Ooh, a warm one. Come closer."',
      'You sink wrist-deep into goo. She giggles.',
    ],
    death: 'The slime bursts with a wet splat and seeps into the cracks.',
  },
} satisfies Partial<Record<EntityKind, EnemyDef>>;

export type EnemyKind = keyof typeof ENEMIES;

export function isEnemy(kind: EntityKind): kind is EnemyKind {
  return Object.hasOwn(ENEMIES, kind);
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

/** Varena is the tutorial: she blocks the way out of the start until you talk to her. */
export const VARENA_LINES = [
  'Oh! A real adventurer. I was getting so bored waiting for one to stumble in here.',
  "I'm Varena. Sorceress. Mostly fireballs, occasionally the intended target.",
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
  varenaGone: 'Varena snaps her fingers and vanishes in a flash. A smell of singed eyebrows lingers.',
  winTitle: 'You escaped!',
  win: 'You head down the stairs to deeper, darker trouble.',
  loseTitle: 'Your nerve breaks',
  lose: 'You flee screaming back the way you came. The slimes will be telling this story for weeks.',
};
