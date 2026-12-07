// Game content: enemy stats, sprite sizes and every line of text, kept apart from the code.

import type { EntityKind } from '../puzzle/board';

export type EnemyKind = 'goblin' | 'slime';

export interface EnemyDef {
  name: string;
  hp: number;
  damage: [number, number];
  /** Seconds between steps while chasing. */
  moveEvery: number;
  /** Seconds between attacks while adjacent. */
  attackEvery: number;
  bump: string[];
  death: string;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  goblin: {
    name: 'Goblin',
    hp: 8,
    damage: [2, 4],
    moveEvery: 0.8,
    attackEvery: 1.35,
    bump: [
      'The goblin grins and jingles her belt of stolen keys at you.',
      '"Nice boots. Mine now. Hand them over."',
      'She bonks your shin with the club, just to see what happens.',
    ],
    death: 'The goblin yelps, drops her loot and scampers off into the dark.',
  },
  slime: {
    name: 'Slime',
    hp: 6,
    damage: [1, 3],
    moveEvery: 1.15,
    attackEvery: 1.7,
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
  hp: 20,
  damage: [2, 5] as [number, number],
  attackCooldown: 0.55,
  chestHeal: 8,
};

export const AI = {
  chaseRange: 6,
  firstAttackDelay: 0.45,
  idleRecheck: 0.5,
  jitter: 0.15,
};

export const VARENA_LINES = [
  'Oh! A real adventurer. I was getting so bored waiting for one to stumble in here.',
  "I'm Varena. Sorceress. Mostly fireballs, occasionally the intended target.",
  "There's a staircase down at the far end, past some very rude goblins and a few clingy slimes.",
];

export const TEXT = {
  opening: 'You wake in a cold stone corridor. Somewhere ahead, something giggles.',
  wall: 'You bump into the wall. It does not budge.',
  swingEmpty: 'You swing at the empty air. Very heroic.',
  wontHit: "You'd rather not hit that.",
  pressF: '(Press F to attack.)',
  chest: (n: number) => `You open the chest: a healing potion! You drink it (+${n} HP).`,
  playerHit: (name: string, n: number) => `You hit the ${name.toLowerCase()} for ${n}.`,
  enemyHit: (name: string, n: number) => `The ${name.toLowerCase()} lunges and hits you for ${n}.`,
  winTitle: 'You escaped!',
  win: 'You head down the stairs to deeper, darker trouble.',
  loseTitle: 'You died',
  lose: 'The dungeon claims another hero. The slimes will be digesting you for weeks.',
  noPushes: 'No pushes left. Press R to reset the level.',
};
