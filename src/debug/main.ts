// Developer test page: a flat top-down board for trying the sliding rules by hand.
// The real game will use the same puzzle code with the first-person three.js view.

import { BLOCK, type Block, isFloorLocal } from '../puzzle/blocks';
import {
  type BoardState,
  type Push,
  allPushes,
  applyPush,
  cloneState,
  isFixedBlock,
  isFloor,
  player,
  pushLabel,
  rotateSpare,
} from '../puzzle/board';
import { parseLevel } from '../puzzle/level';
import { solve } from '../puzzle/solver';
import levelText from '../levels/01-first-descent.txt?raw';

const level = parseLevel(levelText);
let state: BoardState = cloneState(level.start);
let won = false;

const canvas = document.querySelector<HTMLCanvasElement>('#board')!;
const spareCanvas = document.querySelector<HTMLCanvasElement>('#spare')!;
const ctx = canvas.getContext('2d')!;
const sctx = spareCanvas.getContext('2d')!;
const statusEl = document.querySelector('#status')!;
const pushesEl = document.querySelector('#pushes')!;
document.querySelector('#title')!.textContent = level.name;

const tilesPerSide = state.size * BLOCK;
const margin = 1; // one tile of room around the board for the push arrows
const cell = Math.floor(canvas.width / (tilesPerSide + margin * 2));

const ENTITY_LETTER: Record<string, string> = { goblin: 'G', slime: 'S', chest: 'C', varena: 'V' };

function setStatus(text: string) {
  statusEl.textContent = text;
}

/** Screen tile position of each push arrow. */
function arrowTile(p: Push): [number, number] {
  const mid = p.index * BLOCK + 1 + margin;
  const far = tilesPerSide + margin;
  if (p.axis === 'row') return [p.fromStart ? 0 : far, mid];
  return [mid, p.fromStart ? 0 : far];
}

function drawBlockTiles(c: CanvasRenderingContext2D, block: Block, ox: number, oy: number, size: number, fixed: boolean) {
  for (let lz = 0; lz < BLOCK; lz++) {
    for (let lx = 0; lx < BLOCK; lx++) {
      c.fillStyle = isFloorLocal(block, lx, lz) ? (fixed ? '#bbb' : '#ddd') : '#333';
      c.fillRect(ox + lx * size, oy + lz * size, size, size);
    }
  }
}

function draw() {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let bz = 0; bz < state.size; bz++) {
    for (let bx = 0; bx < state.size; bx++) {
      const x = (bx * BLOCK + margin) * cell;
      const y = (bz * BLOCK + margin) * cell;
      drawBlockTiles(ctx, state.blocks[bz * state.size + bx], x, y, cell, isFixedBlock(bx, bz));
      ctx.strokeStyle = '#000';
      ctx.strokeRect(x, y, cell * BLOCK, cell * BLOCK);
    }
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${Math.floor(cell * 0.7)}px system-ui`;
  for (const e of state.entities) {
    const cx = (e.x + margin + 0.5) * cell;
    const cy = (e.z + margin + 0.5) * cell;
    if (e.kind === 'stairs') {
      ctx.fillStyle = '#000';
      ctx.fillRect(cx - cell * 0.35, cy - cell * 0.35, cell * 0.7, cell * 0.7);
    } else if (e.kind === 'player') {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(cx, cy, cell * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.lineWidth = 1;
    } else {
      ctx.fillStyle = '#000';
      ctx.fillText(ENTITY_LETTER[e.kind] ?? '?', cx, cy);
    }
  }
  // Push arrows
  for (const p of allPushes(state.size)) {
    const [tx, ty] = arrowTile(p);
    const cx = (tx + 0.5) * cell;
    const cy = (ty + 0.5) * cell;
    const angle = p.axis === 'row' ? (p.fromStart ? 0 : Math.PI) : p.fromStart ? Math.PI / 2 : -Math.PI / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = state.pushesLeft > 0 && !won ? '#fff' : '#555';
    ctx.beginPath();
    ctx.moveTo(cell * 0.4, 0);
    ctx.lineTo(-cell * 0.35, -cell * 0.35);
    ctx.lineTo(-cell * 0.35, cell * 0.35);
    ctx.fill();
    ctx.restore();
  }
  sctx.fillStyle = '#000';
  sctx.fillRect(0, 0, spareCanvas.width, spareCanvas.height);
  drawBlockTiles(sctx, state.spare, 0, 0, spareCanvas.width / BLOCK, false);
  pushesEl.textContent = `Pushes left: ${state.pushesLeft} of ${level.pushes}`;
}

function checkWin() {
  const p = player(state);
  const stairs = state.entities.find((e) => e.kind === 'stairs')!;
  if (p.x === stairs.x && p.z === stairs.z) {
    won = true;
    setStatus('You reached the stairs. Solved!');
  }
}

function walk(dx: number, dz: number) {
  if (won) return;
  const p = player(state);
  const nx = p.x + dx;
  const nz = p.z + dz;
  if (!isFloor(state, nx, nz)) return setStatus('You bump into the wall.');
  p.x = nx;
  p.z = nz;
  setStatus('');
  checkWin();
  draw();
}

function push(p: Push) {
  if (won) return;
  const next = applyPush(state, p);
  if (!next) return setStatus('No pushes left. Reset to try again.');
  state = next;
  setStatus(`Pushed ${pushLabel(p)}.`);
  checkWin();
  draw();
}

function reset() {
  state = cloneState(level.start);
  won = false;
  setStatus('Level reset.');
  draw();
}

function hint() {
  const solution = solve(state);
  if (!solution) return setStatus('No solution from here with the pushes left. Reset the level.');
  if (solution.moves.length === 0) return setStatus('The stairs are already reachable. Walk there!');
  setStatus(
    solution.moves
      .map((m, i) => {
        const turn = m.turns ? `turn the spare ${m.turns}× clockwise, ` : '';
        return `${i + 1}. Stand in the block at column ${m.standOn[0] + 1}, row ${m.standOn[1] + 1}, ${turn}push ${pushLabel(m.push)}.`;
      })
      .join(' '),
  );
}

canvas.addEventListener('click', (ev) => {
  const rect = canvas.getBoundingClientRect();
  const tx = Math.floor(((ev.clientX - rect.left) / rect.width) * canvas.width / cell);
  const ty = Math.floor(((ev.clientY - rect.top) / rect.height) * canvas.height / cell);
  const p = allPushes(state.size).find((q) => {
    const [ax, ay] = arrowTile(q);
    return ax === tx && ay === ty;
  });
  if (p) push(p);
});

window.addEventListener('keydown', (ev) => {
  const moves: Record<string, [number, number]> = {
    KeyW: [0, -1], ArrowUp: [0, -1],
    KeyS: [0, 1], ArrowDown: [0, 1],
    KeyA: [-1, 0], ArrowLeft: [-1, 0],
    KeyD: [1, 0], ArrowRight: [1, 0],
  };
  if (moves[ev.code]) {
    ev.preventDefault();
    walk(...moves[ev.code]);
  } else if (ev.code === 'KeyT') {
    state = rotateSpare(state);
    draw();
  } else if (ev.code === 'Backspace') {
    ev.preventDefault();
    reset();
  }
});

document.querySelector('#rotate')!.addEventListener('click', () => {
  state = rotateSpare(state);
  draw();
});
document.querySelector('#reset')!.addEventListener('click', reset);
document.querySelector('#hint')!.addEventListener('click', hint);

draw();
