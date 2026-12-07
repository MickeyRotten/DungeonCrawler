// Blocks are the sliding pieces of the dungeon. Each block is BLOCK × BLOCK tiles:
// the corners are always wall, the centre is always floor, and each edge middle is
// either open (floor) or closed (wall). The open edges decide the block's shape.

/** Directions, matching the prototype: 0 = N, 1 = E, 2 = S, 3 = W. */
export type Dir = 0 | 1 | 2 | 3;
export const DX = [0, 1, 0, -1] as const;
export const DZ = [-1, 0, 1, 0] as const;

/** Tiles per block side. */
export const BLOCK = 3;

/** A block is a 4-bit mask of open edges: bit d is set when direction d is open. */
export type Block = number;

export const N = 1 << 0;
export const E = 1 << 1;
export const S = 1 << 2;
export const W = 1 << 3;

export type Shape = 'straight' | 'turn' | 'tee' | 'cross' | 'other';

export function isOpen(block: Block, dir: Dir): boolean {
  return (block & (1 << dir)) !== 0;
}

/** Rotate a block 90° clockwise `times` times. */
export function rotate(block: Block, times = 1): Block {
  const t = ((times % 4) + 4) % 4;
  return ((block << t) | (block >> (4 - t))) & 0b1111;
}

/** Every distinct rotation of a block (a crossroads has 1, a straight 2, others 4). */
export function rotations(block: Block): Block[] {
  const out: Block[] = [];
  for (let t = 0; t < 4; t++) {
    const r = rotate(block, t);
    if (!out.includes(r)) out.push(r);
  }
  return out;
}

export function shapeOf(block: Block): Shape {
  const count = [N, E, S, W].filter((bit) => block & bit).length;
  if (count === 4) return 'cross';
  if (count === 3) return 'tee';
  if (count === 2) return block === (N | S) || block === (E | W) ? 'straight' : 'turn';
  return 'other';
}

/** Local tile position (0..2, 0..2) of the open edge in direction `dir`. */
export function edgeTile(dir: Dir): [number, number] {
  return [1 + DX[dir], 1 + DZ[dir]];
}

/** Is local tile (lx, lz) inside a block floor? */
export function isFloorLocal(block: Block, lx: number, lz: number): boolean {
  if (lx === 1 && lz === 1) return true;
  for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
    const [ex, ez] = edgeTile(d);
    if (ex === lx && ez === lz) return isOpen(block, d);
  }
  return false; // corners
}
