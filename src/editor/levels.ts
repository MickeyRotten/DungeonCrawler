// The Levels page of the editor (editor.html, open it with `npm run editor`).
//
// A level is kept as its map letters, exactly as in the level file, so whatever the editor
// shows is what gets saved. Blocks and things come from the shared list in
// src/world/catalog.ts, enemies and people from the editor's working copy (store.ts), so a
// new enemy made on the Enemies page is in the palette at once.

import { BLOCK, BLOCKS, blockProblems, blockTiles, distinctTurns, formatLevel, parseLevel, readBlock, thingByChar, type BlockPiece, type Dir, type Thing } from './game-data';
import { PLAYTEST_KEY } from './playtest';
import { onChange, say, spriteOf, things, unsavedData, saveAllData } from './store';

// ---- The level being edited -------------------------------------------------------------

interface Doc {
  name: string;
  facing: Dir;
  notes: string[];
  /** Map letters, row by row. */
  rows: string[][];
}

let doc: Doc = blank(8, 6);
let file = '02-new-level.txt';
let dirty = false;

const W = () => doc.rows[0].length;
const H = () => doc.rows.length;
const isWall = (ch: string) => ch === '#';

function blank(bw: number, bh: number): Doc {
  return {
    name: 'A New Level',
    facing: 2,
    notes: ['Made in the level editor.'],
    rows: Array.from({ length: bh * BLOCK }, () => Array(bw * BLOCK).fill('#')),
  };
}

/** Reads a level file into the editor, padding it to whole blocks if it isn't. */
function fromText(text: string): Doc {
  const lvl = parseLevel(text, things());
  const w = Math.ceil(lvl.width / BLOCK) * BLOCK;
  const h = Math.ceil(lvl.height / BLOCK) * BLOCK;
  const rows: string[][] = Array.from({ length: h }, (_, z) =>
    Array.from({ length: w }, (_, x) => (x < lvl.width && z < lvl.height && lvl.floor[z * lvl.width + x] ? '.' : '#')),
  );
  for (const e of lvl.entities) rows[e.z][e.x] = things().find((t) => t.kind === e.kind)!.char;
  return { name: lvl.name, facing: lvl.facing, notes: lvl.notes, rows };
}

const toText = () => formatLevel(doc.name, doc.facing, doc.rows.map((r) => r.join('')), doc.notes);

// ---- Undo -------------------------------------------------------------------------------

const undoStack: string[] = [];
const redoStack: string[] = [];
const snapshot = () => JSON.stringify(doc);

/** Call before every change, so it can be undone. */
function remember() {
  undoStack.push(snapshot());
  if (undoStack.length > 300) undoStack.shift();
  redoStack.length = 0;
  dirty = true;
}
function undo() {
  const s = undoStack.pop();
  if (!s) return;
  redoStack.push(snapshot());
  doc = JSON.parse(s);
  dirty = true;
  refresh();
}
function redo() {
  const s = redoStack.pop();
  if (!s) return;
  undoStack.push(snapshot());
  doc = JSON.parse(s);
  dirty = true;
  refresh();
}

// ---- Tools ------------------------------------------------------------------------------

type Tool = { kind: 'block'; piece: BlockPiece } | { kind: 'thing'; thing: Thing };
let tool: Tool = { kind: 'block', piece: BLOCKS.find((b) => b.id === 'straight')! };
/** Quarter turns clockwise for the block being placed. */
let turns = 0;

/** The block (bx, bz) as nine floor flags. */
function tilesOf(bx: number, bz: number): boolean[] {
  const t: boolean[] = [];
  for (let z = 0; z < BLOCK; z++) for (let x = 0; x < BLOCK; x++) t.push(!isWall(doc.rows[bz * BLOCK + z][bx * BLOCK + x]));
  return t;
}

/** Puts a block down. Things on tiles that stay floor stay; the rest go. */
function placeBlock(bx: number, bz: number, piece: BlockPiece, t: number) {
  const tiles = blockTiles(piece, t);
  for (let z = 0; z < BLOCK; z++) {
    for (let x = 0; x < BLOCK; x++) {
      const row = doc.rows[bz * BLOCK + z];
      const was = row[bx * BLOCK + x];
      row[bx * BLOCK + x] = tiles[z * BLOCK + x] ? (isWall(was) ? '.' : was) : '#';
    }
  }
}

function sameBlock(bx: number, bz: number, piece: BlockPiece, t: number) {
  const want = blockTiles(piece, t);
  return tilesOf(bx, bz).every((v, i) => v === want[i]);
}

/** Puts a thing on a floor tile. A thing there can be only one of moves instead. */
function placeThing(x: number, z: number, thing: Thing): string | null {
  const ch = doc.rows[z][x];
  if (isWall(ch)) return `${thing.label} needs a floor tile.`;
  if (ch === thing.char) return null;
  if (thing.once) for (const row of doc.rows) for (let i = 0; i < row.length; i++) if (row[i] === thing.char) row[i] = '.';
  doc.rows[z][x] = thing.char;
  return null;
}

/** Right click: take a thing away, or else turn the block a quarter. */
function altAction(x: number, z: number) {
  const ch = doc.rows[z][x];
  if (thingByChar(ch, things())) {
    remember();
    doc.rows[z][x] = '.';
    return;
  }
  const bx = Math.floor(x / BLOCK);
  const bz = Math.floor(z / BLOCK);
  const found = readBlock(tilesOf(bx, bz));
  if (!found || distinctTurns(found.piece) === 1) return;
  remember();
  placeBlock(bx, bz, found.piece, (found.turns + 1) % distinctTurns(found.piece));
}

function resize(bw: number, bh: number) {
  bw = Math.max(1, Math.min(40, Math.round(bw) || 1));
  bh = Math.max(1, Math.min(40, Math.round(bh) || 1));
  if (bw * BLOCK === W() && bh * BLOCK === H()) return;
  remember();
  doc.rows = Array.from({ length: bh * BLOCK }, (_, z) =>
    Array.from({ length: bw * BLOCK }, (_, x) => doc.rows[z]?.[x] ?? '#'),
  );
}

// ---- Drawing ----------------------------------------------------------------------------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('map');
const ctx = canvas.getContext('2d')!;
const stage = $('stage');
let ts = 24; // tile size in CSS px
let hover: { x: number; z: number } | null = null;
let flashBlock: { bx: number; bz: number; until: number } | null = null;

/** Pictures by path, loaded once each. */
const images = new Map<string, HTMLImageElement>();
function imageFor(kind: string): HTMLImageElement | undefined {
  const src = spriteOf(kind)?.img;
  if (!src) return undefined;
  let img = images.get(src);
  if (!img) {
    img = new Image();
    img.src = src;
    img.onload = () => {
      draw();
      panels();
    };
    images.set(src, img);
  }
  return img;
}

function fit() {
  const box = stage.getBoundingClientRect();
  ts = Math.max(10, Math.min(40, Math.floor(Math.min((box.width - 32) / W(), (box.height - 32) / H()))));
  const dpr = window.devicePixelRatio || 1;
  canvas.style.width = `${W() * ts}px`;
  canvas.style.height = `${H() * ts}px`;
  canvas.width = W() * ts * dpr;
  canvas.height = H() * ts * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawThing(c: CanvasRenderingContext2D, thing: Thing, x: number, y: number, size: number, facing: Dir) {
  const img = imageFor(thing.kind);
  if (img?.complete && img.naturalWidth) {
    const s = Math.min(size / img.naturalWidth, size / img.naturalHeight) * 0.9;
    const w = img.naturalWidth * s;
    const h = img.naturalHeight * s;
    c.drawImage(img, x + (size - w) / 2, y + (size - h) / 2, w, h);
    return;
  }
  const cx = x + size / 2;
  const cy = y + size / 2;
  if (thing.kind === 'player') {
    // An arrow pointing the way the player starts facing.
    c.save();
    c.translate(cx, cy);
    c.rotate((facing * Math.PI) / 2);
    c.beginPath();
    c.moveTo(0, -size * 0.38);
    c.lineTo(size * 0.32, size * 0.3);
    c.lineTo(0, size * 0.14);
    c.lineTo(-size * 0.32, size * 0.3);
    c.closePath();
    c.fillStyle = '#000';
    c.fill();
    c.restore();
    return;
  }
  if (thing.kind === 'stairs') {
    // Three steps going down.
    c.fillStyle = '#000';
    for (let i = 0; i < 3; i++) c.fillRect(x + size * (0.18 + i * 0.2), y + size * (0.22 + i * 0.2), size * (0.64 - i * 0.2), size * 0.13);
    return;
  }
  c.fillStyle = '#000';
  c.font = `${Math.round(size * 0.7)}px Bangers, Impact, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(thing.char, cx, cy + size * 0.04);
}

function draw() {
  const w = W();
  const h = H();
  ctx.clearRect(0, 0, w * ts, h * ts);
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const ch = doc.rows[z][x];
      ctx.fillStyle = isWall(ch) ? '#151515' : '#e8e8e8';
      ctx.fillRect(x * ts, z * ts, ts, ts);
      const thing = thingByChar(ch, things());
      if (thing) drawThing(ctx, thing, x * ts, z * ts, ts, doc.facing);
    }
  }
  // Tile lines, then heavier block lines.
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(128,128,128,0.25)';
  ctx.beginPath();
  for (let x = 1; x < w; x++) if (x % BLOCK) { ctx.moveTo(x * ts + 0.5, 0); ctx.lineTo(x * ts + 0.5, h * ts); }
  for (let z = 1; z < h; z++) if (z % BLOCK) { ctx.moveTo(0, z * ts + 0.5); ctx.lineTo(w * ts, z * ts + 0.5); }
  ctx.stroke();
  ctx.strokeStyle = '#777';
  ctx.beginPath();
  for (let x = 0; x <= w; x += BLOCK) { ctx.moveTo(x * ts + 0.5, 0); ctx.lineTo(x * ts + 0.5, h * ts); }
  for (let z = 0; z <= h; z += BLOCK) { ctx.moveTo(0, z * ts + 0.5); ctx.lineTo(w * ts, z * ts + 0.5); }
  ctx.stroke();

  // Blocks with a problem get a red frame.
  ctx.strokeStyle = '#ff5b5b';
  ctx.lineWidth = 3;
  for (const p of problems.blocks) if (p.bx >= 0) ctx.strokeRect(p.bx * BLOCK * ts + 2, p.bz * BLOCK * ts + 2, BLOCK * ts - 4, BLOCK * ts - 4);
  if (flashBlock && performance.now() < flashBlock.until) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 5;
    ctx.strokeRect(flashBlock.bx * BLOCK * ts, flashBlock.bz * BLOCK * ts, BLOCK * ts, BLOCK * ts);
  }

  // What the tool would do under the mouse.
  if (hover) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    if (tool.kind === 'block') {
      const bx = Math.floor(hover.x / BLOCK);
      const bz = Math.floor(hover.z / BLOCK);
      const tiles = blockTiles(tool.piece, turns);
      for (let i = 0; i < 9; i++) {
        ctx.fillStyle = tiles[i] ? '#fff' : '#000';
        ctx.fillRect((bx * BLOCK + (i % 3)) * ts, (bz * BLOCK + Math.floor(i / 3)) * ts, ts, ts);
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(bx * BLOCK * ts + 1, bz * BLOCK * ts + 1, BLOCK * ts - 2, BLOCK * ts - 2);
    } else {
      drawThing(ctx, tool.thing, hover.x * ts, hover.z * ts, ts, doc.facing);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = isWall(doc.rows[hover.z][hover.x]) ? '#ff5b5b' : '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(hover.x * ts + 1, hover.z * ts + 1, ts - 2, ts - 2);
    }
    ctx.restore();
  }
}

// ---- Problems ---------------------------------------------------------------------------

let problems: { blocks: { bx: number; bz: number; text: string }[]; missing: string[] } = { blocks: [], missing: [] };

function check() {
  const level = { width: W(), height: H(), floor: doc.rows.flat().map((c) => !isWall(c)) };
  const counts = new Map<string, number>();
  for (const c of doc.rows.flat()) counts.set(c, (counts.get(c) ?? 0) + 1);
  const missing: string[] = [];
  for (const t of things()) {
    if ((t.kind === 'player' || t.kind === 'stairs') && !counts.get(t.char)) missing.push(`The level needs ${t.label.toLowerCase()}.`);
  }
  problems = { blocks: blockProblems(level), missing };
  const list = $('problems');
  list.replaceChildren();
  for (const text of missing) list.append(Object.assign(document.createElement('li'), { textContent: text }));
  for (const p of problems.blocks) {
    const li = Object.assign(document.createElement('li'), { textContent: p.text.replace(/^./, (c) => c.toUpperCase()) });
    li.onclick = () => {
      if (p.bx < 0) return;
      flashBlock = { bx: p.bx, bz: p.bz, until: performance.now() + 900 };
      draw();
      setTimeout(draw, 950);
    };
    list.append(li);
  }
  if (!list.children.length) list.append(Object.assign(document.createElement('li'), { className: 'ok', textContent: 'No problems: the level is ready to play.' }));
  $<HTMLButtonElement>('play').disabled = missing.length > 0;
  $<HTMLButtonElement>('play').title = missing.length ? missing.join(' ') : 'Try this level in the game (opens a new tab)';
}

// ---- Panels -----------------------------------------------------------------------------

function previewBlock(piece: BlockPiece, t: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 42;
  const g = c.getContext('2d')!;
  const tiles = blockTiles(piece, t);
  for (let i = 0; i < 9; i++) {
    g.fillStyle = tiles[i] ? '#e8e8e8' : '#151515';
    g.fillRect((i % 3) * 14, Math.floor(i / 3) * 14, 14, 14);
  }
  g.strokeStyle = '#777';
  g.strokeRect(0.5, 0.5, 41, 41);
  return c;
}

function previewThing(thing: Thing): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 42;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e8e8e8';
  g.fillRect(0, 0, 42, 42);
  drawThing(g, thing, 1, 1, 40, doc.facing);
  return c;
}

function panels() {
  const blocks = $('blocks');
  blocks.replaceChildren();
  for (const piece of BLOCKS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(tool.kind === 'block' && tool.piece === piece));
    b.append(previewBlock(piece, tool.kind === 'block' && tool.piece === piece ? turns : 0), piece.name);
    b.onclick = () => {
      tool = { kind: 'block', piece };
      turns %= distinctTurns(piece);
      panels();
    };
    blocks.append(b);
  }
  const thingBox = $('things');
  thingBox.replaceChildren();
  for (const thing of things()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(tool.kind === 'thing' && tool.thing === thing));
    b.append(previewThing(thing), thing.label);
    b.onclick = () => {
      tool = { kind: 'thing', thing };
      panels();
    };
    thingBox.append(b);
  }
  $<HTMLButtonElement>('turn').disabled = tool.kind !== 'block' || distinctTurns(tool.piece) === 1;
  const facing = $('facing');
  facing.replaceChildren();
  'NESW'.split('').forEach((letter, d) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = letter;
    b.title = ['North (up)', 'East (right)', 'South (down)', 'West (left)'][d];
    b.setAttribute('aria-pressed', String(doc.facing === d));
    b.onclick = () => {
      if (doc.facing === d) return;
      remember();
      doc.facing = d as Dir;
      refresh();
    };
    facing.append(b);
  });
}

function fields() {
  $<HTMLInputElement>('name').value = doc.name;
  $<HTMLInputElement>('bw').value = String(W() / BLOCK);
  $<HTMLInputElement>('bh').value = String(H() / BLOCK);
  $<HTMLInputElement>('file').value = file;
}

function refresh() {
  fields();
  panels();
  check();
  fit();
  draw();
}

function turn(by: number) {
  if (tool.kind !== 'block') return;
  const n = distinctTurns(tool.piece);
  turns = (((turns + by) % n) + n) % n;
  panels();
  draw();
}


// ---- Mouse ------------------------------------------------------------------------------

function cellAt(ev: PointerEvent) {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor((ev.clientX - r.left) / ts);
  const z = Math.floor((ev.clientY - r.top) / ts);
  return x >= 0 && z >= 0 && x < W() && z < H() ? { x, z } : null;
}

let painting = false;
let changedThisStroke = false;

function paint(at: { x: number; z: number }) {
  if (tool.kind === 'block') {
    const bx = Math.floor(at.x / BLOCK);
    const bz = Math.floor(at.z / BLOCK);
    if (sameBlock(bx, bz, tool.piece, turns)) return;
    if (!changedThisStroke) remember();
    changedThisStroke = true;
    placeBlock(bx, bz, tool.piece, turns);
  } else {
    if (doc.rows[at.z][at.x] === tool.thing.char) return;
    if (isWall(doc.rows[at.z][at.x])) {
      say(`${tool.thing.label} needs a floor tile.`);
      return;
    }
    if (!changedThisStroke) remember();
    changedThisStroke = true;
    placeThing(at.x, at.z, tool.thing);
  }
  check();
  draw();
}

canvas.addEventListener('pointerdown', (ev) => {
  const at = cellAt(ev);
  if (!at) return;
  ev.preventDefault();
  if (ev.button === 2) {
    altAction(at.x, at.z);
    check();
    draw();
    return;
  }
  if (ev.button !== 0) return;
  canvas.setPointerCapture(ev.pointerId);
  painting = true;
  changedThisStroke = false;
  paint(at);
});
canvas.addEventListener('pointermove', (ev) => {
  const at = cellAt(ev);
  hover = at;
  if (at) $('status').textContent = `Tile ${at.x + 1} across, ${at.z + 1} down · block ${Math.floor(at.x / BLOCK) + 1}, ${Math.floor(at.z / BLOCK) + 1}`;
  // Only things you can have many of are painted by dragging.
  if (painting && at && (tool.kind === 'block' || !tool.thing.once)) paint(at);
  draw();
});
canvas.addEventListener('pointerup', () => (painting = false));
canvas.addEventListener('pointerleave', () => {
  hover = null;
  draw();
});
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

// ---- Keys -------------------------------------------------------------------------------

window.addEventListener('keydown', (ev) => {
  if ($('page-levels').hidden) return;
  const typing = ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement;
  const mod = ev.ctrlKey || ev.metaKey;
  if (mod && ev.key.toLowerCase() === 'z' && !typing) {
    ev.preventDefault();
    if (ev.shiftKey) redo();
    else undo();
  } else if (mod && ev.key.toLowerCase() === 'y' && !typing) {
    ev.preventDefault();
    redo();
  } else if (mod && ev.key.toLowerCase() === 's') {
    ev.preventDefault();
    void save();
  } else if (!typing && !mod && ev.key.toLowerCase() === 'r') {
    turn(ev.shiftKey ? -1 : 1);
  }
});

// ---- Fields -----------------------------------------------------------------------------

$<HTMLInputElement>('name').addEventListener('change', (ev) => {
  const v = (ev.target as HTMLInputElement).value.trim() || 'Untitled';
  if (v === doc.name) return;
  remember();
  doc.name = v;
  refresh();
});
for (const id of ['bw', 'bh']) {
  $<HTMLInputElement>(id).addEventListener('change', () => {
    resize(Number($<HTMLInputElement>('bw').value), Number($<HTMLInputElement>('bh').value));
    refresh();
  });
}
$<HTMLInputElement>('file').addEventListener('change', (ev) => {
  file = cleanFileName((ev.target as HTMLInputElement).value);
  fields();
});
$('turn').onclick = () => turn(1);

/** File names the dev server will save: letters, digits, - and _, ending in .txt. */
function cleanFileName(name: string): string {
  const base = name.trim().replace(/\.txt$/i, '').replace(/\s+/g, '-').replace(/[^\w-]/g, '') || 'level';
  return `${base}.txt`;
}

// ---- Files ------------------------------------------------------------------------------

let saved: { file: string; text: string }[] = [];

async function loadList(select?: string) {
  const open = $<HTMLSelectElement>('open');
  try {
    const res = await fetch('/__editor/levels');
    if (!res.ok) throw new Error(res.statusText);
    saved = await res.json();
  } catch {
    saved = [];
  }
  open.replaceChildren(new Option('Choose a level…', ''));
  for (const f of saved) open.append(new Option(f.file, f.file));
  open.value = select && saved.some((f) => f.file === select) ? select : '';
}

function load(text: string, name: string) {
  try {
    const next = fromText(text);
    if (dirty && !confirm('Throw away your unsaved changes?')) return false;
    doc = next;
    file = cleanFileName(name);
    undoStack.length = redoStack.length = 0;
    dirty = false;
    refresh();
    say(`Opened ${file}.`);
    return true;
  } catch (e) {
    say(`Couldn't open ${name}: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

$<HTMLSelectElement>('open').addEventListener('change', (ev) => {
  const sel = ev.target as HTMLSelectElement;
  const f = saved.find((s) => s.file === sel.value);
  if (f && !load(f.text, f.file)) sel.value = '';
});
$('new').onclick = () => {
  if (dirty && !confirm('Throw away your unsaved changes?')) return;
  doc = blank(8, 6);
  file = nextFreeName();
  undoStack.length = redoStack.length = 0;
  dirty = false;
  $<HTMLSelectElement>('open').value = '';
  refresh();
};
$('fromdisk').onclick = () => $<HTMLInputElement>('diskfile').click();
$<HTMLInputElement>('diskfile').addEventListener('change', async (ev) => {
  const input = ev.target as HTMLInputElement;
  const f = input.files?.[0];
  if (f) load(await f.text(), f.name);
  input.value = '';
});

function nextFreeName(): string {
  for (let n = 1; n < 100; n++) {
    const name = `${String(n).padStart(2, '0')}-new-level.txt`;
    if (!saved.some((s) => s.file.startsWith(String(n).padStart(2, '0')))) return name;
  }
  return 'new-level.txt';
}

async function save() {
  file = cleanFileName($<HTMLInputElement>('file').value);
  fields();
  const exists = saved.some((s) => s.file === file);
  const opened = $<HTMLSelectElement>('open').value;
  if (exists && opened !== file && !confirm(`${file} already exists. Save over it?`)) return;
  try {
    const res = await fetch(`/__editor/levels?file=${encodeURIComponent(file)}`, { method: 'POST', body: toText() });
    if (!res.ok) throw new Error(await res.text());
    dirty = false;
    await loadList(file);
    say(`Saved to src/levels/${file}.`);
  } catch (e) {
    say(`Couldn't save into the project (${e instanceof Error ? e.message : e}). Use Download instead.`);
  }
}

$('save').onclick = () => void save();
$('download').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toText()], { type: 'text/plain' }));
  a.download = cleanFileName($<HTMLInputElement>('file').value);
  a.click();
  URL.revokeObjectURL(a.href);
};
$('play').onclick = async () => {
  // The game reads enemies and people from the saved data files, so save those first.
  const unsaved = unsavedData();
  if (unsaved.length) {
    if (!confirm(`The game uses the saved ${unsaved.join(' and ')}. Save your changes there first?`)) return;
    if (!(await saveAllData())) return;
  }
  localStorage.setItem(PLAYTEST_KEY, toText());
  window.open('./?play=editor', 'monochrome-playtest');
};

window.addEventListener('resize', () => {
  fit();
  draw();
});

// ---- Start ------------------------------------------------------------------------------

/** True while the open level has changes that aren't saved. */
export const levelUnsaved = () => dirty;

/** The level files (and the open level) that use a map letter. */
export function levelsUsing(char: string): string[] {
  const out = saved.filter((f) => mapLines(f.text).some((l) => l.includes(char))).map((f) => f.file);
  if (doc.rows.some((r) => r.includes(char)) && !out.includes(file)) out.push(`${file} (open, not saved)`);
  return out;
}

/** The lines of a level file's map. */
function mapLines(text: string): string[] {
  const lines = text.replace(/\r/g, '').split('\n');
  const at = lines.findIndex((l) => /^map:/.test(l.trim()));
  return at < 0 ? [] : lines.slice(at + 1);
}

/**
 * Changes map letters everywhere: in every saved level file and in the open level. Used when
 * an enemy or person gets a new letter, so the levels keep her. All letters change at once,
 * so two of them can swap.
 */
export async function renameLetters(map: Map<string, string>): Promise<string[]> {
  const swap = (line: string) => [...line].map((c) => map.get(c) ?? c).join('');
  for (const row of doc.rows) for (let i = 0; i < row.length; i++) row[i] = map.get(row[i]) ?? row[i];
  const touched: string[] = [];
  for (const f of saved) {
    const lines = f.text.split('\n');
    const at = lines.findIndex((l) => /^map:/.test(l.trim()));
    if (at < 0) continue;
    const next = [...lines.slice(0, at + 1), ...lines.slice(at + 1).map(swap)].join('\n');
    if (next === f.text) continue;
    const res = await fetch(`/__editor/levels?file=${encodeURIComponent(f.file)}`, { method: 'POST', body: next });
    if (!res.ok) throw new Error(`couldn't update ${f.file}`);
    f.text = next;
    touched.push(f.file);
  }
  refresh();
  return touched;
}

/** Redraws the page, for when it is shown again. */
export function showLevels() {
  refresh();
}

// The palette and pictures follow the Enemies and NPCs pages.
onChange(() => {
  panels();
  check();
  draw();
});

void loadList().then(() => {
  const first = saved[0];
  if (first) {
    load(first.text, first.file);
    $<HTMLSelectElement>('open').value = first.file;
  } else refresh();
});
refresh();
