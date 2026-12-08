// Prints a new maze level: node tools/maze.mjs [seed] [blocks across] [blocks down] [extra loops] [rooms]
// The first level is seed 3, 8 × 6 blocks, 4 loops, 2 rooms. Save the output in src/levels/ and edit it by hand.
//
// The maze is built from 3 × 3 blocks, the same pieces a level is drawn with by hand:
//   corridor blocks   wall corners, a floor centre, and each edge middle open or closed
//   rooms             all nine tiles floor
// A recursive backtracker joins the blocks into a classic maze, a few extra openings make
// loops, and a few inside blocks become rooms. Then the start goes in a dead end near the
// top-left, Varena blocks its only exit, the stairs go as far away as possible, chests in
// the farthest dead ends and enemies spread along the way, each on a block's centre.
const [seed = 1, BW = 8, BH = 6, LOOPS = 4, ROOMS = 2] = process.argv.slice(2).map(Number);
let a = seed >>> 0;
const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const D = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // N E S W
const inside = (bx, bz) => bx >= 0 && bz >= 0 && bx < BW && bz < BH;
// Each block's open edges, as a bit per direction.
const mask = Array.from({ length: BH }, () => Array(BW).fill(0));
const join = (bx, bz, d) => { mask[bz][bx] |= 1 << d; mask[bz + D[d][1]][bx + D[d][0]] |= 1 << ((d + 2) % 4); };

const seen = new Set(['0,0']);
const stack = [[0, 0]];
while (stack.length) {
  const [bx, bz] = stack[stack.length - 1];
  const opts = [0, 1, 2, 3].filter((d) => inside(bx + D[d][0], bz + D[d][1]) && !seen.has(`${bx + D[d][0]},${bz + D[d][1]}`));
  if (!opts.length) { stack.pop(); continue; }
  const d = opts[Math.floor(rnd() * opts.length)];
  join(bx, bz, d);
  const n = [bx + D[d][0], bz + D[d][1]];
  seen.add(`${n[0]},${n[1]}`); stack.push(n);
}
// A few loops, away from the start corner, so fights have somewhere to go.
for (let loops = 0, tries = 0; loops < LOOPS && tries < 1000; tries++) {
  const bx = Math.floor(rnd() * BW), bz = Math.floor(rnd() * BH), d = Math.floor(rnd() * 4);
  if (bx + bz < 3 || !inside(bx + D[d][0], bz + D[d][1]) || mask[bz][bx] & (1 << d)) continue;
  join(bx, bz, d); loops++;
}
// Rooms: inside blocks (never on the edge of the map), away from the start and each other.
const rooms = [];
for (let tries = 0; rooms.length < ROOMS && tries < 1000; tries++) {
  const bx = 1 + Math.floor(rnd() * (BW - 2)), bz = 1 + Math.floor(rnd() * (BH - 2));
  if (bx + bz < 4 || rooms.some(([rx, rz]) => Math.abs(rx - bx) + Math.abs(rz - bz) < 3)) continue;
  rooms.push([bx, bz]);
}
const isRoom = (bx, bz) => rooms.some(([rx, rz]) => rx === bx && rz === bz);

// Draw the blocks as tiles.
const W = BW * 3, H = BH * 3;
const g = Array.from({ length: H }, () => Array(W).fill('#'));
for (let bz = 0; bz < BH; bz++) for (let bx = 0; bx < BW; bx++) {
  const ox = bx * 3, oz = bz * 3;
  if (isRoom(bx, bz)) { for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) g[oz + z][ox + x] = '.'; continue; }
  g[oz + 1][ox + 1] = '.';
  for (let d = 0; d < 4; d++) if (mask[bz][bx] & (1 << d)) g[oz + 1 + D[d][1]][ox + 1 + D[d][0]] = '.';
}

const open = (x, z) => g[z]?.[x] !== undefined && g[z][x] !== '#';
const bfs = (sx, sz) => { const d = new Map([[sx + ',' + sz, 0]]); const q = [[sx, sz]]; for (const [x, z] of q) for (const [dx, dz] of D) { const k = (x + dx) + ',' + (z + dz); if (open(x + dx, z + dz) && !d.has(k)) { d.set(k, d.get(x + ',' + z) + 1); q.push([x + dx, z + dz]); } } return d; };
// The centre tile of every block, and which blocks are dead ends.
const centres = []; for (let bz = 0; bz < BH; bz++) for (let bx = 0; bx < BW; bx++) centres.push([bx * 3 + 1, bz * 3 + 1, bx, bz]);
const deadEnds = centres.filter(([, , bx, bz]) => !isRoom(bx, bz) && [0, 1, 2, 3].filter((d) => mask[bz][bx] & (1 << d)).length === 1);
// Start: the dead end nearest the top-left corner. Varena stands in its only exit.
const [sx, sz, sbx, sbz] = deadEnds.sort((p, q) => p[2] + p[3] - q[2] - q[3])[0];
const fd = [0, 1, 2, 3].find((d) => mask[sbz][sbx] & (1 << d));
const dist = bfs(sx, sz);
const d = (x, z) => dist.get(x + ',' + z);
const [tx, tz] = [...centres].sort((p, q) => d(q[0], q[1]) - d(p[0], p[1]))[0];
g[sz][sx] = '@'; g[sz + D[fd][1]][sx + D[fd][0]] = 'V'; g[tz][tx] = '>';
const taken = new Set([sx + ',' + sz, tx + ',' + tz]);
const free = (x, z) => !taken.has(x + ',' + z);
// Chests: the three farthest dead ends that aren't the start or stairs.
const chestSpots = deadEnds.filter(([x, z]) => free(x, z) && d(x, z) > 9).sort((p, q) => d(q[0], q[1]) - d(p[0], p[1])).slice(0, 3);
for (const [x, z] of chestSpots) { g[z][x] = 'C'; taken.add(x + ',' + z); }
// Enemies: alternate goblin and slime along the route, spaced apart and away from the start.
const route = centres.filter(([x, z]) => free(x, z) && d(x, z) >= 9).sort((p, q) => d(p[0], p[1]) - d(q[0], q[1]));
const enemies = [];
for (const c of route) {
  if (enemies.length >= 6) break;
  if (enemies.some(([x, z]) => Math.abs(x - c[0]) + Math.abs(z - c[1]) < 6)) continue;
  enemies.push(c);
}
enemies.forEach(([x, z], i) => { g[z][x] = i % 2 ? 'S' : 'G'; });
console.log(`name: The First Descent\nfacing: ${'NESW'[fd]}\n; A maze of 3 x 3 blocks, generated (seed ${seed}) and then left as plain text to edit by hand.\nmap:\n` + g.map((r) => r.join('')).join('\n'));
