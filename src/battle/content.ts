// The monster-battle prototype's content: who fights with what numbers, their moves, the
// bag, and every line of text. Kept apart from the code, like src/game/content.ts.
// Names and front pictures come from src/data/enemies.json; only the battle numbers and
// the back view live here for now.

import { ENEMY_DATA, type BreathDef } from '../data/data';

/** A stat a move can raise or lower, by stages (see BATTLE.maxStage). */
export type Stat = 'attack' | 'defence' | 'speed';

/** What a move does: hurt the other side, change a stat (hers or the other's), or heal herself. */
export interface MoveDef {
  name: string;
  /** How many times it can be used in one battle. */
  uses: number;
  /** Chance (0 to 1) that it lands. */
  accuracy: number;
  /** How hard it hits (see damage() in battle.ts). Leave out for a move that doesn't hurt. */
  power?: number;
  /** A stat it changes: `self` for her own, `foe` for the other's, by `by` stages. */
  stat?: { who: 'self' | 'foe'; stat: Stat; by: number };
  /** Share of her full morale it gives back (0.3 = 30%). */
  heal?: number;
  /** One short line, shown in the move menu. */
  text: string;
}

export const MOVES = {
  bonk: { name: 'Club Bonk', uses: 20, accuracy: 0.95, power: 6, text: 'A solid whack. Rarely misses.' },
  swing: { name: 'Wild Swing', uses: 5, accuracy: 0.7, power: 11, text: 'Huge hit, if it connects.' },
  taunt: { name: 'Taunt', uses: 10, accuracy: 1, stat: { who: 'foe', stat: 'defence', by: -1 }, text: 'Lowers her guard.' },
  hunker: { name: 'Hunker Down', uses: 10, accuracy: 1, stat: { who: 'self', stat: 'defence', by: 1 }, text: 'Raises your guard.' },
  hug: { name: 'Goo Hug', uses: 20, accuracy: 0.95, power: 6, text: 'A sticky squeeze.' },
  drip: { name: 'Sticky Drip', uses: 10, accuracy: 0.9, stat: { who: 'foe', stat: 'speed', by: -1 }, text: 'Slows the other down.' },
  giggle: { name: 'Giggle', uses: 10, accuracy: 1, stat: { who: 'foe', stat: 'attack', by: -1 }, text: 'Hard to hit hard while laughing.' },
  slurp: { name: 'Slurp Up', uses: 3, accuracy: 1, heal: 0.3, text: 'Soaks herself back together.' },
} satisfies Record<string, MoveDef>;
export type MoveId = keyof typeof MOVES;
export const MOVE_DEFS: Record<MoveId, MoveDef> = MOVES;

/** A fighter's battle numbers and her four moves. */
export interface MonsterDef {
  /** Her health: at 0 she loses her nerve. */
  morale: number;
  attack: number;
  defence: number;
  /** The faster one acts first each turn. */
  speed: number;
  moves: MoveId[];
}

export const MONSTERS: Record<string, MonsterDef> = {
  goblin: { morale: 28, attack: 7, defence: 5, speed: 7, moves: ['bonk', 'swing', 'taunt', 'hunker'] },
  slime: { morale: 30, attack: 5, defence: 6, speed: 4, moves: ['hug', 'drip', 'giggle', 'slurp'] },
};

/** The fighter on your side, seen from behind. */
export const PARTNER = 'goblin';

/**
 * Back views: the picture of a fighter seen from behind, for when she is on your side.
 * Breathing ovals sit on her upper back (her chest is hidden), and breathe gently.
 */
export const BACK_SPRITES: Record<string, { img: string; height: number; breath?: BreathDef }> = {
  goblin: {
    img: 'img/sprite_00012_back.png',
    height: 0.55,
    breath: { amount: 0.5, jiggle: 0, areas: [{ x: 0.5, y: 0.37, w: 0.12, h: 0.06 }] },
  },
};

/** Her name in the battle, from the enemy data. */
export const nameOf = (kind: string) => ENEMY_DATA[kind]?.name ?? kind;

/** Things in the bag: used instead of a move, and always before the other side acts. */
export const ITEMS = {
  courage: { name: 'Liquid Courage', count: 2, heal: 10, text: 'Gives back 10 morale.' },
} as const;
export type ItemId = keyof typeof ITEMS;

/**
 * The battle's pace and odds. Stages: n stages up multiplies a stat by (2 + n) / 2,
 * n stages down by 2 / (2 + n), up to maxStage either way.
 */
export const BATTLE = {
  /** Stat stages go from -max to +max. */
  maxStage: 3,
  /** Chance of a critical hit, and what it multiplies damage by. */
  critChance: 1 / 16,
  critMul: 1.5,
  /** Damage is multiplied by a random number from this to 1. */
  spread: 0.85,
  /** Chance that Run gets away when the other side is faster (when you're faster you always do). */
  runChance: 0.5,
  /** Chance that Talk charms her: her attack drops a stage. */
  charmChance: 0.6,
  /** Seconds each letter takes to appear in the text box. */
  letterTime: 0.022,
  /** Seconds a line stays once it's all shown, before the next (a key or click skips ahead). */
  lineHold: 0.9,
};

const STAT_WORD: Record<Stat, string> = { attack: 'attack', defence: 'guard', speed: 'speed' };

export const BTEXT = {
  appear: (name: string) => `A wild ${name.toLowerCase()} blocks the way!`,
  sendOut: (name: string) => `You're up, ${name}!`,
  prompt: (name: string) => `What will ${name} do?`,
  used: (name: string, move: string) => `${name} uses ${move}!`,
  missed: (name: string) => `${name} misses!`,
  crit: 'A lucky hit!',
  stat: (name: string, stat: Stat, by: number) =>
    by > 0 ? `${name}'s ${STAT_WORD[stat]} goes up!` : `${name}'s ${STAT_WORD[stat]} drops!`,
  statMax: (name: string, stat: Stat, by: number) =>
    by > 0 ? `${name}'s ${STAT_WORD[stat]} won't go any higher.` : `${name}'s ${STAT_WORD[stat]} won't go any lower.`,
  healed: (name: string, n: number) => `${name} gets back ${n} morale.`,
  fullAlready: (name: string) => `${name} is already full of courage.`,
  item: (name: string, item: string) => `${name} downs a ${item}.`,
  noUses: 'No uses left for that one!',
  talk: (name: string) => `${name} tries a bit of charm.`,
  charmed: (name: string) => `${name} is flustered. Her attack drops!`,
  unmoved: (name: string) => `${name} is not impressed.`,
  runOk: 'You got away safely!',
  runFail: "You couldn't get away!",
  fainted: (name: string) => `${name} loses her nerve and runs off!`,
  won: (name: string) => `${name} wins the fight!`,
  lost: (name: string) => `${name} has had enough. Time to retreat...`,
};
