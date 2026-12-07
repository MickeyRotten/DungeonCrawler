// The solver proves a level can be finished. It works on whole blocks: inside a block the
// centre reaches every open edge, so the player can be anywhere in the area of blocks
// joined to theirs. Between pushes they walk anywhere in that area; each push moves the
// blocks (and the player, if they stand on the moving line).
//
// Enemies and chests are ignored: the player can always fight or walk around them.

import { BLOCK, type Block, type Dir, rotations } from './blocks';
import {
  type BoardState,
  type Push,
  allPushes,
  blocksConnect,
  moveBlockPos,
  slideBlocks,
} from './board';

export interface SolverMove {
  /** How many 90° clockwise turns to give the spare before pushing. */
  turns: number;
  push: Push;
  /** Block the player must stand on when pushing (relevant when they ride the line). */
  standOn: [number, number];
}

export interface Solution {
  moves: SolverMove[];
  /** States explored, for curiosity and tuning. */
  explored: number;
}

interface Node {
  blocks: Block[];
  spare: Block;
  area: number[]; // block indices the player can reach
  parent: Node | null;
  move: SolverMove | null;
}

/** All blocks reachable from `start` (a block index). */
export function reachableArea(size: number, blocks: Block[], start: number): number[] {
  const s = { size, blocks } as BoardState;
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const i = queue.shift()!;
    const bx = i % size;
    const bz = Math.floor(i / size);
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
      if (!blocksConnect(s, bx, bz, d)) continue;
      const j = (bz + [-1, 0, 1, 0][d]) * size + bx + [0, 1, 0, -1][d];
      if (!seen.has(j)) {
        seen.add(j);
        queue.push(j);
      }
    }
  }
  return [...seen].sort((a, b) => a - b);
}

function key(n: Pick<Node, 'blocks' | 'spare' | 'area'>): string {
  return String.fromCharCode(...n.blocks.map((b) => 65 + b), 65 + n.spare) + n.area[0];
}

function turnsTo(from: Block, to: Block): number {
  for (let t = 0; t < 4; t++) if (((from << t) | (from >> (4 - t))) % 16 === to) return t;
  return 0;
}

/**
 * How deep the solver looks by default. Pushes are unlimited in play, but every level must
 * have a solution this short, which keeps the check fast and the levels fair.
 */
export const SEARCH_DEPTH = 4;

/**
 * Breadth-first search over push sequences, so the solution found uses the fewest pushes.
 * Returns null if the stairs cannot be reached within `maxPushes`.
 */
export function solve(state: BoardState, maxPushes = SEARCH_DEPTH, nodeLimit = 2_000_000): Solution | null {
  const { size } = state;
  const blockIndex = (kind: string) => {
    const e = state.entities.find((en) => en.kind === kind)!;
    return Math.floor(e.z / BLOCK) * size + Math.floor(e.x / BLOCK);
  };
  const stairs = blockIndex('stairs');
  const pushes = allPushes(size);

  const root: Node = {
    blocks: state.blocks.slice(),
    spare: state.spare,
    area: reachableArea(size, state.blocks, blockIndex('player')),
    parent: null,
    move: null,
  };
  const seen = new Set([key(root)]);
  let frontier = [root];
  let explored = 1;

  const finish = (n: Node): Solution => {
    const moves: SolverMove[] = [];
    for (let c: Node | null = n; c?.move; c = c.parent) moves.unshift(c.move);
    return { moves, explored };
  };

  if (root.area.includes(stairs)) return finish(root);

  for (let depth = 0; depth < maxPushes; depth++) {
    const next: Node[] = [];
    for (const node of frontier) {
      for (const spare of rotations(node.spare)) {
        for (const push of pushes) {
          const slid = slideBlocks(node.blocks, size, spare, push);
          // Where the player's area lands after the push, then which areas that gives.
          const done = new Set<number>();
          for (const i of node.area) {
            const [nx, nz] = moveBlockPos(i % size, Math.floor(i / size), size, push);
            const j = nz * size + nx;
            if (done.has(j)) continue;
            const area = reachableArea(size, slid.blocks, j);
            area.forEach((a) => done.add(a));
            const child: Node = {
              blocks: slid.blocks,
              spare: slid.out,
              area,
              parent: node,
              move: { turns: turnsTo(node.spare, spare), push, standOn: [i % size, Math.floor(i / size)] },
            };
            const k = key(child);
            if (seen.has(k)) continue;
            seen.add(k);
            explored++;
            if (area.includes(stairs)) return finish(child);
            if (explored > nodeLimit) throw new Error(`solver gave up after ${nodeLimit} states`);
            next.push(child);
          }
        }
      }
    }
    frontier = next;
  }
  return null;
}
