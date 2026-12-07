// The board: a SIZE × SIZE grid of blocks plus one spare block, with everything that
// stands on it. Rows and columns with an odd index slide; the rest are fixed.

import { BLOCK, DX, DZ, type Block, type Dir, isFloorLocal, isOpen, rotate } from './blocks';

export type EntityKind = 'player' | 'goblin' | 'slime' | 'chest' | 'varena' | 'stairs';

export interface Entity {
  id: number;
  kind: EntityKind;
  /** Tile coordinates. */
  x: number;
  z: number;
}

export interface BoardState {
  /** Blocks per side. */
  size: number;
  /** Row-major: blocks[bz * size + bx]. */
  blocks: Block[];
  spare: Block;
  entities: Entity[];
  pushesLeft: number;
}

/**
 * Where the spare goes in. `axis: 'row'` slides a row sideways, `'col'` a column up or down.
 * `fromStart: true` inserts at index 0 (west or north end) and pushes toward the far end.
 */
export interface Push {
  axis: 'row' | 'col';
  index: number;
  fromStart: boolean;
}

export function isSlidingLine(index: number): boolean {
  return index % 2 === 1;
}

export function isFixedBlock(bx: number, bz: number): boolean {
  return !isSlidingLine(bx) && !isSlidingLine(bz);
}

/** All push slots on a board: each sliding line from both ends. */
export function allPushes(size: number): Push[] {
  const out: Push[] = [];
  for (const axis of ['row', 'col'] as const) {
    for (let i = 1; i < size; i += 2) {
      out.push({ axis, index: i, fromStart: true }, { axis, index: i, fromStart: false });
    }
  }
  return out;
}

export function pushLabel(p: Push): string {
  const name = p.axis === 'row' ? `row ${p.index + 1}` : `column ${p.index + 1}`;
  const from = p.axis === 'row' ? (p.fromStart ? 'west' : 'east') : p.fromStart ? 'north' : 'south';
  return `${name} from the ${from}`;
}

export function cloneState(s: BoardState): BoardState {
  return {
    size: s.size,
    blocks: s.blocks.slice(),
    spare: s.spare,
    entities: s.entities.map((e) => ({ ...e })),
    pushesLeft: s.pushesLeft,
  };
}

export function tiles(size: number): number {
  return size * BLOCK;
}

export function blockAt(s: BoardState, bx: number, bz: number): Block {
  return s.blocks[bz * s.size + bx];
}

/** Is tile (x, z) walkable? Tiles off the board count as wall. */
export function isFloor(s: BoardState, x: number, z: number): boolean {
  const n = tiles(s.size);
  if (x < 0 || z < 0 || x >= n || z >= n) return false;
  const bx = Math.floor(x / BLOCK);
  const bz = Math.floor(z / BLOCK);
  return isFloorLocal(blockAt(s, bx, bz), x % BLOCK, z % BLOCK);
}

/** Can you walk from block (bx, bz) into its neighbour in direction d? */
export function blocksConnect(s: BoardState, bx: number, bz: number, d: Dir): boolean {
  const nx = bx + DX[d];
  const nz = bz + DZ[d];
  if (nx < 0 || nz < 0 || nx >= s.size || nz >= s.size) return false;
  return isOpen(blockAt(s, bx, bz), d) && isOpen(blockAt(s, nx, nz), ((d + 2) % 4) as Dir);
}

/** Slide blocks only (no entities). Returns the new block list and the block that came out. */
export function slideBlocks(
  blocks: Block[],
  size: number,
  spare: Block,
  p: Push,
): { blocks: Block[]; out: Block } {
  const next = blocks.slice();
  const idx = (k: number) => (p.axis === 'row' ? p.index * size + k : k * size + p.index);
  let out: Block;
  if (p.fromStart) {
    out = blocks[idx(size - 1)];
    for (let k = size - 1; k > 0; k--) next[idx(k)] = blocks[idx(k - 1)];
    next[idx(0)] = spare;
  } else {
    out = blocks[idx(0)];
    for (let k = 0; k < size - 1; k++) next[idx(k)] = blocks[idx(k + 1)];
    next[idx(size - 1)] = spare;
  }
  return { blocks: next, out };
}

/** Where a block position ends up after a push (wrapping around the line). */
export function moveBlockPos(bx: number, bz: number, size: number, p: Push): [number, number] {
  const step = p.fromStart ? 1 : -1;
  if (p.axis === 'row' && bz === p.index) return [(bx + step + size) % size, bz];
  if (p.axis === 'col' && bx === p.index) return [bx, (bz + step + size) % size];
  return [bx, bz];
}

/**
 * Push the spare (already rotated as wanted) into the board. Everything on the line
 * moves with it; whatever stood on the block that falls out wraps onto the block just
 * pushed in, in the same spot, or its centre if that spot is wall there.
 * Returns null when no pushes are left or the line does not slide.
 */
export function applyPush(s: BoardState, p: Push): BoardState | null {
  if (s.pushesLeft <= 0 || !isSlidingLine(p.index) || p.index >= s.size) return null;
  const { blocks, out } = slideBlocks(s.blocks, s.size, s.spare, p);
  const next: BoardState = { ...cloneState(s), blocks, spare: out, pushesLeft: s.pushesLeft - 1 };
  for (const e of next.entities) {
    const bx = Math.floor(e.x / BLOCK);
    const bz = Math.floor(e.z / BLOCK);
    const [nbx, nbz] = moveBlockPos(bx, bz, s.size, p);
    if (nbx === bx && nbz === bz) continue;
    let lx = e.x % BLOCK;
    let lz = e.z % BLOCK;
    if (!isFloorLocal(blockAt(next, nbx, nbz), lx, lz)) lx = lz = 1;
    e.x = nbx * BLOCK + lx;
    e.z = nbz * BLOCK + lz;
  }
  return next;
}

export function rotateSpare(s: BoardState, times = 1): BoardState {
  return { ...cloneState(s), spare: rotate(s.spare, times) };
}

export function player(s: BoardState): Entity {
  const p = s.entities.find((e) => e.kind === 'player');
  if (!p) throw new Error('No player on the board');
  return p;
}
