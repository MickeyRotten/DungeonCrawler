// Prints a new maze level: node tools/maze.mjs [seed] [cells across] [cells down] [extra loops] [rooms]
// The first level is seed 3, 10 × 7 cells, 4 loops, 2 rooms. Save the output in src/levels/ and edit it by hand.
// Classic maze: recursive backtracker on a grid of cells, a few extra openings for loops,
// a few open 3 × 3 rooms, then the start in a corner dead end, Varena blocking its only exit, the stairs as far
// away as possible, chests in dead ends and enemies spread along the way.
const [seed = 1, CW = 10, CH = 7, LOOPS = 4, ROOMS = 2] = process.argv.slice(2).map(Number);
let a = seed >>> 0;
const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const W = CW * 2 + 1, H = CH * 2 + 1;
const g = Array.from({ length: H }, () => Array(W).fill('#'));
const D = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const seen = new Set();
const stack = [[0, 0]];
seen.add('0,0'); g[1][1] = '.';
while (stack.length) {
  const [cx, cz] = stack[stack.length - 1];
  const opts = D.filter(([dx, dz]) => { const nx = cx + dx, nz = cz + dz; return nx >= 0 && nz >= 0 && nx < CW && nz < CH && !seen.has(nx + ',' + nz); });
  if (!opts.length) { stack.pop(); continue; }
  const [dx, dz] = opts[Math.floor(rnd() * opts.length)];
  const nx = cx + dx, nz = cz + dz;
  g[cz * 2 + 1 + dz][cx * 2 + 1 + dx] = '.'; g[nz * 2 + 1][nx * 2 + 1] = '.';
  seen.add(nx + ',' + nz); stack.push([nx, nz]);
}
// A few loops, away from the start corner, so fights have somewhere to go.
let loops = 0;
while (loops < LOOPS) {
  const x = 1 + Math.floor(rnd() * (W - 2)), z = 1 + Math.floor(rnd() * (H - 2));
  if (g[z][x] !== '#' || (x + z) % 2 === 0 || x + z < 8) continue;
  const horiz = g[z][x - 1] === '.' && g[z][x + 1] === '.' && x % 2 === 0;
  const vert = g[z - 1][x] === '.' && g[z + 1][x] === '.' && z % 2 === 0;
  if (horiz || vert) { g[z][x] = '.'; loops++; }
}
// Rooms: open a 2 × 2 block of cells into one 3 × 3 room, away from the start corner and
// from each other. Only walls are removed, so every tile stays reachable.
const rooms = [];
for (let tries = 0; rooms.length < ROOMS && tries < 500; tries++) {
  const x = 1 + 2 * Math.floor(rnd() * (CW - 1)), z = 1 + 2 * Math.floor(rnd() * (CH - 1));
  if (x + z < 10 || rooms.some(([rx, rz]) => Math.abs(rx - x) < 6 && Math.abs(rz - z) < 6)) continue;
  for (let dz = 0; dz < 3; dz++) for (let dx = 0; dx < 3; dx++) g[z + dz][x + dx] = '.';
  rooms.push([x, z]);
}
const open = (x, z) => g[z]?.[x] !== undefined && g[z][x] !== '#';
const exits = (x, z) => D.filter(([dx, dz]) => open(x + dx, z + dz));
const bfs = (sx, sz) => { const d = new Map([[sx + ',' + sz, 0]]); const q = [[sx, sz]]; for (const [x, z] of q) for (const [dx, dz] of D) { const k = (x + dx) + ',' + (z + dz); if (open(x + dx, z + dz) && !d.has(k)) { d.set(k, d.get(x + ',' + z) + 1); q.push([x + dx, z + dz]); } } return d; };
const cells = []; for (let z = 1; z < H; z += 2) for (let x = 1; x < W; x += 2) cells.push([x, z]);
const deadEnds = cells.filter(([x, z]) => exits(x, z).length === 1);
// Start: the dead end nearest the top-left corner.
const [sx, sz] = deadEnds.sort((p, q) => p[0] + p[1] - q[0] - q[1])[0];
const [fdx, fdz] = exits(sx, sz)[0];
const facing = 'NESW'[D.findIndex(([dx, dz]) => dx === fdx && dz === fdz)];
const dist = bfs(sx, sz);
const d = (x, z) => dist.get(x + ',' + z);
const far = [...cells].sort((p, q) => d(...q) - d(...p));
const [tx, tz] = far[0];
g[sz][sx] = '@'; g[sz + fdz][sx + fdx] = 'V'; g[tz][tx] = '>';
const taken = new Set([sx + ',' + sz, tx + ',' + tz]);
const free = (x, z) => !taken.has(x + ',' + z);
// Chests: the three farthest dead ends that aren't the start or stairs.
const chestSpots = deadEnds.filter(([x, z]) => free(x, z) && d(x, z) > 6).sort((p, q) => d(...q) - d(...p)).slice(0, 3);
for (const [x, z] of chestSpots) { g[z][x] = 'C'; taken.add(x + ',' + z); }
// Enemies: alternate goblin and slime along the route, spaced apart and away from the start.
const route = cells.filter(([x, z]) => free(x, z) && d(x, z) >= 8).sort((p, q) => d(...p) - d(...q));
const enemies = [];
for (const c of route) {
  if (enemies.length >= 6) break;
  if (enemies.some(([x, z]) => Math.abs(x - c[0]) + Math.abs(z - c[1]) < 6)) continue;
  enemies.push(c);
}
enemies.forEach(([x, z], i) => { g[z][x] = i % 2 ? 'S' : 'G'; });
console.log(`name: The First Descent\nfacing: ${facing}\n; A classic maze, generated (seed ${seed}) and then left as plain text to edit by hand.\nmap:\n` + g.map((r) => r.join('')).join('\n'));
