// The Levels page of the editor (editor.html, open it with `npm run editor`).
//
// A level is kept as its map letters, exactly as in the level file, so whatever the editor
// shows is what gets saved. Blocks and things come from the shared list in
// src/world/catalog.ts, enemies and people from the editor's working copy (store.ts), so a
// new enemy made on the Enemies page is in the palette at once.

import { blockCanvas } from './forms';
import { BLOCK, DEFAULT_LIGHT, DEFAULT_VISIBILITY, blockProblems, blockTiles, defaultTileset, distinctTurns, firstFloor, formatLevel, isExitKind, lampsOf, parseLevel, readBlock, stairsFoot, stairsWay, thingByChar, tileLight, toSrgb, linearColor, turnTiles, type BlockPiece, type Climb, type Dir, type Exit, type Light, type Thing } from './game-data';
import { PLAYTEST_KEY } from './playtest';
import { blocks, live, onChange, say, spriteOf, things, unsavedData, saveAllData } from './store';

// ---- The level being edited -------------------------------------------------------------

interface Doc {
  name: string;
  facing: Dir;
  notes: string[];
  /** Map letters, row by row. */
  rows: string[][];
  /** Where linked stairs lead (tiles counted from 0). */
  exits: Exit[];
  /** Its tileset's id ('' for none named: the first tileset). */
  tileset: string;
  /** Which way each staircase up climbs. */
  climbs: Climb[];
  /** How bright it is with no light on it, 0–1. */
  ambient: number;
  /** On a dark level: how many tiles away an unlit place fades to black. */
  visibility: number;
  lights: Light[];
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
    exits: [],
    tileset: '',
    climbs: [],
    ambient: 1,
    visibility: DEFAULT_VISIBILITY,
    lights: [],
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
  return { name: lvl.name, facing: lvl.facing, notes: lvl.notes, rows, exits: lvl.exits, tileset: lvl.tileset, climbs: lvl.climbs, ambient: lvl.ambient, visibility: lvl.visibility, lights: lvl.lights };
}

/** A level as file text. Links from tiles that no longer have stairs are dropped, and lights over walls. */
const docText = (d: Doc) =>
  formatLevel(d.name, d.facing, d.rows.map((r) => r.join('')), d.notes, d.exits.filter((e) => isStairs(d.rows[e.z]?.[e.x])), d.tileset,
    d.climbs.filter((c) => d.rows[c.z]?.[c.x] === STAIRS_UP),
    { ambient: d.ambient ?? 1, visibility: d.visibility ?? DEFAULT_VISIBILITY, lights: (d.lights ?? []).filter((l) => !isWall(d.rows[l.z]?.[l.x] ?? '#')) });
/** A level being edited, as the game's stairs helpers read it. */
const asLevel = (d: Doc) => ({ width: d.rows[0].length, height: d.rows.length, floor: d.rows.flat().map((c) => !isWall(c)), climbs: d.climbs });
/** The way the stairs on a tile go (stairs up: the way they climb). */
const wayOf = (d: Doc, x: number, z: number) => stairsWay(asLevel(d), x, z);
/** Sets which way the stairs up on a tile climb; without `dir`, away from an open side. */
function setClimb(d: Doc, x: number, z: number, dir?: Dir) {
  const way = dir ?? stairsWay({ ...asLevel(d), climbs: [] }, x, z);
  d.climbs = [...d.climbs.filter((c) => !(c.x === x && c.z === z)), { x, z, dir: way }];
}
const toText = () => docText(doc);
const STAIRS_DOWN = '>';
const STAIRS_UP = '<';
const isStairs = (ch: string | undefined) => ch === STAIRS_DOWN || ch === STAIRS_UP;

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

type Tool = { kind: 'block'; piece: BlockPiece } | { kind: 'thing'; thing: Thing } | { kind: 'light' };
let tool: Tool = { kind: 'block', piece: blocks().find((b) => b.id === 'straight') ?? blocks()[0] };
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
  if (tool.kind === 'light') {
    if (lightOn(x, z)) {
      remember();
      removeLight(x, z);
    }
    return;
  }
  const ch = doc.rows[z][x];
  if (thingByChar(ch, things())) {
    remember();
    doc.rows[z][x] = '.';
    return;
  }
  const bx = Math.floor(x / BLOCK);
  const bz = Math.floor(z / BLOCK);
  const found = readBlock(tilesOf(bx, bz), blocks());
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
    // Three steps, getting shorter going down.
    c.fillStyle = '#000';
    for (let i = 0; i < 3; i++) c.fillRect(x + size * (0.18 + i * 0.2), y + size * (0.22 + i * 0.2), size * (0.64 - i * 0.2), size * 0.13);
    return;
  }
  if (thing.kind === 'upstairs') {
    // Steps climbing the way the stairs go (`facing`), with an arrow at the top.
    c.save();
    c.translate(cx, cy);
    c.rotate((facing * Math.PI) / 2);
    c.fillStyle = '#000';
    for (let i = 0; i < 3; i++) c.fillRect(-size * 0.3, size * (0.3 - i * 0.17), size * 0.6, size * 0.1);
    c.beginPath();
    c.moveTo(0, -size * 0.44);
    c.lineTo(size * 0.2, -size * 0.2);
    c.lineTo(-size * 0.2, -size * 0.2);
    c.closePath();
    c.fill();
    c.restore();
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
      ctx.fillStyle = isWall(ch) ? '#151515' : shade(x, z);
      ctx.fillRect(x * ts, z * ts, ts, ts);
      const thing = thingByChar(ch, things());
      if (thing) drawThing(ctx, thing, x * ts, z * ts, ts, thing.char === STAIRS_UP ? wayOf(doc, x, z) : doc.facing);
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

  // Linked stairs get a small white dot; the picked stairs a frame.
  for (const e of doc.exits) {
    if (!isStairs(doc.rows[e.z]?.[e.x])) continue;
    ctx.beginPath();
    ctx.arc((e.x + 0.82) * ts, (e.z + 0.2) * ts, Math.max(3, ts * 0.14), 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000';
    ctx.stroke();
  }
  if (picked) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000';
    ctx.strokeRect(picked.x * ts + 1.5, picked.z * ts + 1.5, ts - 3, ts - 3);
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = '#fff';
    ctx.strokeRect(picked.x * ts - 2, picked.z * ts - 2, ts + 4, ts + 4);
    ctx.setLineDash([]);
  }

  drawLights();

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
    } else if (tool.kind === 'light') {
      if (!lightOn(hover.x, hover.z)) drawLight(hover.x, hover.z, lightColor(), lightRadius(), true);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = isWall(doc.rows[hover.z][hover.x]) ? '#ff5b5b' : '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(hover.x * ts + 1, hover.z * ts + 1, ts - 2, ts - 2);
    } else {
      drawThing(ctx, tool.thing, hover.x * ts, hover.z * ts, ts, tool.thing.char === STAIRS_UP ? stairsWay({ ...asLevel(doc), climbs: [] }, hover.x, hover.z) : doc.facing);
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
  const stairs = (counts.get(STAIRS_DOWN) ?? 0) + (counts.get(STAIRS_UP) ?? 0);
  const start = counts.get('@') ?? 0;
  if (isFirstFloor() && !start) missing.push('This is the first floor (first in name order): it needs a player start, where the game begins.');
  if (!start && !stairs) missing.push('The level needs stairs, or a player start.');
  if (doc.tileset && !live.tilesets[doc.tileset]) missing.push(`Its tileset "${doc.tileset}" doesn't exist any more: pick one under Level.`);
  problems = { blocks: blockProblems(level, blocks()), missing };
  const list = $('problems');
  list.replaceChildren();
  for (const text of missing) list.append(Object.assign(document.createElement('li'), { textContent: text }));
  for (const l of linkProblems()) {
    const li = Object.assign(document.createElement('li'), { textContent: l.text });
    li.onclick = () => pick(l.x, l.z);
    list.append(li);
  }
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
  // The game can start on a floor with a player start, or (when tried from here) on its stairs.
  const cant = !start && !stairs;
  $<HTMLButtonElement>('play').disabled = cant;
  $<HTMLButtonElement>('play').title = cant ? 'Place a player start or stairs first.' : 'Try this level in the game (opens a new tab)';
  stairsPanel();
}

// ---- Panels -----------------------------------------------------------------------------

const previewBlock = (piece: BlockPiece, t: number) => blockCanvas(blockTiles(piece, t));

function previewThing(thing: Thing): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 42;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e8e8e8';
  g.fillRect(0, 0, 42, 42);
  drawThing(g, thing, 1, 1, 40, thing.char === STAIRS_UP ? 0 : doc.facing);
  return c;
}

function panels() {
  const palette = $('blocks');
  palette.replaceChildren();
  for (const piece of blocks()) {
    const b = document.createElement('button');
    b.type = 'button';
    const on = tool.kind === 'block' && tool.piece.id === piece.id;
    b.setAttribute('aria-pressed', String(on));
    b.append(previewBlock(piece, on ? turns : 0), piece.name);
    b.onclick = () => {
      tool = { kind: 'block', piece };
      turns %= distinctTurns(piece);
      panels();
    };
    palette.append(b);
  }
  const thingBox = $('things');
  thingBox.replaceChildren();
  for (const thing of things()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(tool.kind === 'thing' && tool.thing.kind === thing.kind));
    b.append(previewThing(thing), thing.label);
    b.onclick = () => {
      tool = { kind: 'thing', thing };
      panels();
    };
    thingBox.append(b);
  }
  $('light-tool').setAttribute('aria-pressed', String(tool.kind === 'light'));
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
  const sets = $<HTMLSelectElement>('tileset');
  sets.replaceChildren(...Object.entries(live.tilesets).map(([id, t]) => new Option(t.name || id, id)));
  if (doc.tileset && !live.tilesets[doc.tileset]) sets.append(new Option(`${doc.tileset} (missing)`, doc.tileset));
  sets.value = doc.tileset || defaultTileset(live.tilesets);
  $<HTMLInputElement>('ambient').value = String(doc.ambient);
  $('ambient-val').textContent = doc.ambient >= 1 ? '1 (no darkness)' : String(doc.ambient);
  doc.visibility ??= DEFAULT_VISIBILITY;
  $<HTMLInputElement>('visibility').value = String(doc.visibility);
  $('visibility-val').textContent = `${doc.visibility} tiles`;
  $('visibility-row').hidden = doc.ambient >= 1;
  lightPanel();
}

function refresh() {
  fields();
  panels();
  check();
  fit();
  draw();
}

function turn(by: number) {
  if (picked && doc.rows[picked.z][picked.x] === STAIRS_UP && tool.kind === 'thing') {
    remember();
    setClimb(doc, picked.x, picked.z, ((wayOf(doc, picked.x, picked.z) + by + 4) % 4) as Dir);
    refresh();
    return;
  }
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
  if (tool.kind === 'light') {
    if (changedThisStroke) return;
    changedThisStroke = true;
    if (lightOn(at.x, at.z)) {
      pickLight(at.x, at.z);
      return;
    }
    if (isWall(doc.rows[at.z][at.x])) {
      say('A light needs a floor tile.');
      return;
    }
    remember();
    doc.lights = [...doc.lights, { x: at.x, z: at.z, color: lightColor(), radius: lightRadius() }];
    pickLight(at.x, at.z);
    return;
  }
  if (tool.kind === 'block') {
    const bx = Math.floor(at.x / BLOCK);
    const bz = Math.floor(at.z / BLOCK);
    if (sameBlock(bx, bz, tool.piece, turns)) return;
    if (!changedThisStroke) remember();
    changedThisStroke = true;
    placeBlock(bx, bz, tool.piece, turns);
  } else {
    // Clicking stairs with a stairs tool picks them, to set where they lead.
    if (isExitKind(tool.thing.kind) && isStairs(doc.rows[at.z][at.x]) && !changedThisStroke) {
      pick(at.x, at.z);
      return;
    }
    if (doc.rows[at.z][at.x] === tool.thing.char) return;
    if (isWall(doc.rows[at.z][at.x])) {
      say(`${tool.thing.label} needs a floor tile.`);
      return;
    }
    if (!changedThisStroke) remember();
    changedThisStroke = true;
    placeThing(at.x, at.z, tool.thing);
    if (tool.thing.char === STAIRS_UP) setClimb(doc, at.x, at.z);
    if (isExitKind(tool.thing.kind)) picked = { x: at.x, z: at.z };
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
  showCoords(ev, at);
  // Only things you can have many of are painted by dragging.
  if (painting && at && (tool.kind === 'block' || (tool.kind === 'thing' && !tool.thing.once))) paint(at);
  draw();
});
canvas.addEventListener('pointerup', () => (painting = false));
canvas.addEventListener('pointerleave', () => {
  hover = null;
  showCoords(null, null);
  draw();
});

/** The label by the mouse: the tile's place (counted from 1, across then down), and where stairs lead. */
function showCoords(ev: PointerEvent | null, at: { x: number; z: number } | null) {
  const box = $('coords');
  if (!ev || !at) {
    box.hidden = true;
    return;
  }
  let text = `${at.x + 1}, ${at.z + 1}`;
  const light = lightOn(at.x, at.z);
  if (light) text += ` · light ${light.color}, reaches ${light.radius}`;
  if (isStairs(doc.rows[at.z][at.x])) {
    const link = doc.exits.find((e) => e.x === at.x && e.z === at.z);
    text += link ? ` → ${link.to} ${link.tx + 1}, ${link.tz + 1}` : doc.rows[at.z][at.x] === STAIRS_DOWN ? ' → out (ends the game)' : ' → nowhere';
  }
  box.textContent = text;
  box.hidden = false;
  box.style.left = `${ev.clientX + 16}px`;
  box.style.top = `${ev.clientY + 18}px`;
}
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
  } else if (!typing && (ev.key === 'Delete' || ev.key === 'Backspace') && pickedLight && lightOn(pickedLight.x, pickedLight.z)) {
    ev.preventDefault();
    remember();
    removeLight(pickedLight.x, pickedLight.z);
    refresh();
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

// ---- Lights -----------------------------------------------------------------------------

/** The light picked on the map, to change its colour and reach. */
let pickedLight: { x: number; z: number } | null = null;

const lightOn = (x: number, z: number) => doc.lights.find((l) => l.x === x && l.z === z);
const lightColor = () => $<HTMLInputElement>('light-color').value || DEFAULT_LIGHT.color;
const lightRadius = () => Math.max(1, Math.min(12, Number($<HTMLInputElement>('light-radius').value) || DEFAULT_LIGHT.radius));

function removeLight(x: number, z: number) {
  doc.lights = doc.lights.filter((l) => !(l.x === x && l.z === z));
  if (pickedLight?.x === x && pickedLight.z === z) pickedLight = null;
}

function pickLight(x: number, z: number) {
  pickedLight = { x, z };
  const l = lightOn(x, z)!;
  $<HTMLInputElement>('light-color').value = l.color;
  $<HTMLInputElement>('light-radius').value = String(l.radius);
  refresh();
}

/** The Lights box: which light is picked. */
function lightPanel() {
  const l = pickedLight && lightOn(pickedLight.x, pickedLight.z);
  if (!l) pickedLight = null;
  $('light-picked').hidden = !l;
  $('light-remove').hidden = !l;
  if (l) $('light-picked').textContent = `Light at ${l.x + 1}, ${l.z + 1}: colour and reach change it.`;
}

/** Colour or reach changed: the picked light takes it (new lights will too). */
function lightInput() {
  const l = pickedLight && lightOn(pickedLight.x, pickedLight.z);
  if (!l) return draw();
  const color = lightColor();
  const radius = lightRadius();
  if (l.color === color && l.radius === radius) return;
  if (!lightEditing) remember();
  lightEditing = true;
  doc.lights = doc.lights.map((o) => (o === l ? { ...o, color, radius } : o));
  draw();
}
/** True while one drag of a colour or slider is going on, so it is undone in one go. */
let lightEditing = false;
for (const id of ['light-color', 'light-radius']) {
  $(id).addEventListener('input', lightInput);
  $(id).addEventListener('change', () => (lightEditing = false));
}
$('light-tool').onclick = () => {
  tool = { kind: 'light' };
  panels();
  draw();
};
$('light-remove').onclick = () => {
  if (!pickedLight) return;
  remember();
  removeLight(pickedLight.x, pickedLight.z);
  refresh();
};
$('light-show').addEventListener('change', () => draw());
$<HTMLInputElement>('ambient').addEventListener('input', (ev) => {
  const v = Number((ev.target as HTMLInputElement).value);
  if (v === doc.ambient) return;
  if (!lightEditing) remember();
  lightEditing = true;
  doc.ambient = v;
  fields();
  draw();
});
$('ambient').addEventListener('change', () => (lightEditing = false));
$<HTMLInputElement>('visibility').addEventListener('input', (ev) => {
  const v = Number((ev.target as HTMLInputElement).value);
  if (v === doc.visibility) return;
  if (!lightEditing) remember();
  lightEditing = true;
  doc.visibility = v;
  fields();
});
$('visibility').addEventListener('change', () => (lightEditing = false));

/** How each floor tile is lit, worked out again only when the map or its lights change. */
let shadeKey = '';
let shades = new Map<string, string>();
const FLOOR_LINEAR = linearColor('#e8e8e8');

/** The colour a floor tile is drawn: plain, or lit as in the game when Show lighting is on. */
function shade(x: number, z: number): string {
  if (!$<HTMLInputElement>('light-show').checked || (doc.ambient >= 1 && !doc.lights.length)) return '#e8e8e8';
  const key = JSON.stringify([doc.ambient, doc.lights, doc.rows.length, doc.rows[0].length]) + doc.rows.map((r) => r.join('')).join('');
  if (key !== shadeKey) {
    shadeKey = key;
    shades = new Map();
    const level = { ...asLevel(doc), ambient: doc.ambient };
    const lamps = lampsOf(doc.lights);
    for (let tz = 0; tz < H(); tz++) {
      for (let tx = 0; tx < W(); tx++) {
        if (isWall(doc.rows[tz][tx])) continue;
        const l = tileLight(level, lamps, tx, tz);
        const [r, g, b] = toSrgb([FLOOR_LINEAR[0] * l[0], FLOOR_LINEAR[1] * l[1], FLOOR_LINEAR[2] * l[2]]);
        shades.set(`${tx},${tz}`, `rgb(${r},${g},${b})`);
      }
    }
  }
  return shades.get(`${x},${z}`) ?? '#e8e8e8';
}

/** A light on the map: a dot of its colour, with its reach drawn round the picked one. */
function drawLight(x: number, z: number, color: string, radius: number, ring: boolean) {
  const cx = (x + 0.5) * ts;
  const cy = (z + 0.5) * ts;
  if (ring) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * ts, 0, Math.PI * 2);
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(4, ts * 0.22), 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#000';
  ctx.stroke();
}

function drawLights() {
  for (const l of doc.lights) {
    if (isWall(doc.rows[l.z]?.[l.x] ?? '#')) continue;
    drawLight(l.x, l.z, l.color, l.radius, pickedLight?.x === l.x && pickedLight.z === l.z);
  }
}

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
    picked = null;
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

$<HTMLSelectElement>('tileset').addEventListener('change', (ev) => {
  remember();
  doc.tileset = (ev.target as HTMLSelectElement).value;
  refresh();
});
$<HTMLSelectElement>('open').addEventListener('change', (ev) => {
  const sel = ev.target as HTMLSelectElement;
  const f = saved.find((s) => s.file === sel.value);
  if (f && !load(f.text, f.file)) sel.value = '';
});
$('new').onclick = () => {
  if (dirty && !confirm('Throw away your unsaved changes?')) return;
  doc = blank(8, 6);
  picked = null;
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
    // Links this floor had when last saved and has no more: the stairs at the other end go too.
    const before = saved.find((f) => f.file === file);
    const was = before ? safeParse(before.text)?.exits ?? [] : [];
    const now = parseLevel(toText(), things()).exits;
    const gone = was.filter((e) => !now.some((n) => n.x === e.x && n.z === e.z && n.to === e.to && n.tx === e.tx && n.tz === e.tz));
    await writeLevel(file, toText());
    dirty = false;
    const cleaned: string[] = [];
    for (const e of gone) if (await dropPartner(e)) cleaned.push(`${e.to} (${e.tx + 1}, ${e.tz + 1})`);
    await loadList(file);
    say(cleaned.length ? `Saved to src/levels/${file}, and took away the stairs they led to on ${cleaned.join(', ')}.` : `Saved to src/levels/${file}.`);
    return true;
  } catch (e) {
    say(`Couldn't save into the project (${e instanceof Error ? e.message : e}). Use Download instead.`);
    return false;
  }
}

async function writeLevel(name: string, text: string) {
  const res = await fetch(`/__editor/levels?file=${encodeURIComponent(name)}`, { method: 'POST', body: text });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  const f = saved.find((s) => s.file === name);
  if (f) f.text = text;
}

function safeParse(text: string) {
  try {
    return parseLevel(text, things());
  } catch {
    return null;
  }
}

/** Another saved floor, ready to change (null if it can't be read). */
function otherFloor(name: string): Doc | null {
  const f = saved.find((s) => s.file === name);
  if (!f) return null;
  try {
    return fromText(f.text);
  } catch {
    return null;
  }
}

/**
 * Takes away the far end of a link: the stairs on the other floor that lead back to these.
 * Returns true if it changed that floor.
 */
async function dropPartner(link: Exit): Promise<boolean> {
  if (link.to === file) {
    const back = doc.exits.findIndex((e) => e.x === link.tx && e.z === link.tz && e.to === file && e.tx === link.x && e.tz === link.z);
    if (back < 0) return false;
    doc.exits.splice(back, 1);
    if (isStairs(doc.rows[link.tz]?.[link.tx])) doc.rows[link.tz][link.tx] = '.';
    await writeLevel(file, toText());
    return true;
  }
  const other = otherFloor(link.to);
  if (!other) return false;
  const back = other.exits.findIndex((e) => e.x === link.tx && e.z === link.tz && e.to === file && e.tx === link.x && e.tz === link.z);
  if (back < 0) return false;
  other.exits.splice(back, 1);
  if (isStairs(other.rows[link.tz]?.[link.tx])) other.rows[link.tz][link.tx] = '.';
  await writeLevel(link.to, docText(other));
  return true;
}

// ---- Stairs between floors --------------------------------------------------------------

/** The stairs picked on the map, to set where they lead. */
let picked: { x: number; z: number } | null = null;

function pick(x: number, z: number) {
  picked = { x, z };
  stairsPanel();
  draw();
}

/** Is the open level the one the game starts on? */
function isFirstFloor() {
  return firstFloor([...new Set([...saved.map((f) => f.file), file])]) === file;
}

/** Links of this level that don't work, in plain words. */
function linkProblems(): { x: number; z: number; text: string }[] {
  const out: { x: number; z: number; text: string }[] = [];
  doc.rows.forEach((row, z) =>
    row.forEach((ch, x) => {
      if (ch !== STAIRS_UP) return;
      const foot = stairsFoot(asLevel(doc), x, z);
      if (doc.rows[foot.z]?.[foot.x] !== '.') {
        out.push({ x, z, text: `The stairs up at ${x + 1}, ${z + 1} are climbed from ${foot.x + 1}, ${foot.z + 1}, which must be an empty floor tile: you arrive there. Turn the stairs (Stairs box, or R) or clear that tile.` });
      }
    }),
  );
  for (const e of doc.exits) {
    if (!isStairs(doc.rows[e.z]?.[e.x])) continue;
    const here = `The stairs at ${e.x + 1}, ${e.z + 1} lead to ${e.to} at ${e.tx + 1}, ${e.tz + 1}`;
    const other = e.to === file ? doc : otherFloor(e.to);
    if (!other) {
      out.push({ x: e.x, z: e.z, text: `${here}, but there is no such floor.` });
      continue;
    }
    if (!isStairs(other.rows[e.tz]?.[e.tx])) {
      out.push({ x: e.x, z: e.z, text: `${here}, but there are no stairs there.` });
      continue;
    }
    if (!other.exits.some((b) => b.x === e.tx && b.z === e.tz && b.to === file && b.tx === e.x && b.tz === e.z)) {
      out.push({ x: e.x, z: e.z, text: `${here}, but those stairs don't lead back here. Link them again.` });
    }
  }
  return out;
}

/** The Stairs box in the sidebar: where the picked stairs lead, and the link buttons. */
function stairsPanel() {
  const panel = $('stairs-panel');
  if (picked && !isStairs(doc.rows[picked.z]?.[picked.x])) picked = null;
  panel.hidden = !picked;
  if (!picked) return;
  const { x, z } = picked;
  const down = doc.rows[z][x] === STAIRS_DOWN;
  const link = doc.exits.find((e) => e.x === x && e.z === z);
  $('stairs-where').textContent = `Stairs ${down ? 'down' : 'up'} at ${x + 1}, ${z + 1}`;
  $('stairs-now').textContent = link
    ? `They lead to ${link.to} at ${link.tx + 1}, ${link.tz + 1}.`
    : down
      ? 'They lead out of the dungeon: taking them wins the game.'
      : 'They lead nowhere: the way up is blocked.';
  $('stairs-climb-row').hidden = down;
  if (!down) {
    const way = wayOf(doc, x, z);
    $('stairs-climb').replaceChildren(
      ...'NESW'.split('').map((letter, d) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = letter;
        b.title = ['North (up)', 'East (right)', 'South (down)', 'West (left)'][d];
        b.setAttribute('aria-pressed', String(way === d));
        b.onclick = () => {
          if (way === d) return;
          remember();
          setClimb(doc, x, z, d as Dir);
          refresh();
        };
        return b;
      }),
    );
  }
  const floors = $<HTMLSelectElement>('stairs-to');
  const keep = floors.value;
  floors.replaceChildren(...saved.filter((f) => f.file !== file).map((f) => new Option(f.file, f.file)));
  floors.value = link?.to ?? (saved.some((f) => f.file === keep) ? keep : floors.options[0]?.value ?? '');
  if (link) {
    $<HTMLInputElement>('stairs-x').value = String(link.tx + 1);
    $<HTMLInputElement>('stairs-y').value = String(link.tz + 1);
  }
  const none = floors.options.length === 0;
  $('stairs-none').hidden = !none;
  $<HTMLButtonElement>('stairs-link').disabled = none;
  $<HTMLButtonElement>('stairs-unlink').disabled = !link;
}

/**
 * Links the picked stairs both ways: they lead to the tile on the other floor, and stairs
 * (the other way: up for down) are put there, leading back. Both floors are saved.
 */
async function linkStairs() {
  if (!picked) return;
  const { x, z } = picked;
  const to = $<HTMLSelectElement>('stairs-to').value;
  const tx = Number($<HTMLInputElement>('stairs-x').value) - 1;
  const tz = Number($<HTMLInputElement>('stairs-y').value) - 1;
  const other = otherFloor(to);
  if (!other) return say(`Couldn't read ${to}.`);
  const ch = other.rows[tz]?.[tx];
  if (ch === undefined || !Number.isInteger(tx) || !Number.isInteger(tz)) {
    return say(`${to} is ${other.rows[0].length} tiles across and ${other.rows.length} down: ${tx + 1}, ${tz + 1} isn't on it.`);
  }
  if (ch === '#') return say(`${tx + 1}, ${tz + 1} on ${to} is a wall. Pick a floor tile.`);
  const thing = thingByChar(ch, things());
  if (thing && !isStairs(ch)) return say(`There's a ${thing.label.toLowerCase()} on ${tx + 1}, ${tz + 1} on ${to}. Pick an empty tile.`);
  const theirs = other.exits.find((e) => e.x === tx && e.z === tz);
  if (theirs && !(theirs.to === file && theirs.tx === x && theirs.tz === z)) {
    return say(`The stairs at ${tx + 1}, ${tz + 1} on ${to} already lead to ${theirs.to}. Unlink them there first.`);
  }
  // This end.
  const old = doc.exits.find((e) => e.x === x && e.z === z);
  remember();
  doc.exits = doc.exits.filter((e) => !(e.x === x && e.z === z));
  doc.exits.push({ x, z, to, tx, tz });
  if (!(await save())) return;
  if (old && !(old.to === to && old.tx === tx && old.tz === tz)) await dropPartner(old);
  // The other end: stairs the other way, leading back.
  other.rows[tz][tx] = doc.rows[z][x] === STAIRS_DOWN ? STAIRS_UP : STAIRS_DOWN;
  if (other.rows[tz][tx] === STAIRS_UP && !other.climbs.some((c) => c.x === tx && c.z === tz)) setClimb(other, tx, tz);
  other.exits = other.exits.filter((e) => !(e.x === tx && e.z === tz));
  other.exits.push({ x: tx, z: tz, to: file, tx: x, tz: z });
  try {
    await writeLevel(to, docText(other));
  } catch (e) {
    return say(`Couldn't save ${to}: ${e instanceof Error ? e.message : e}`);
  }
  await loadList(file);
  refresh();
  say(`Linked: these stairs lead to ${to} at ${tx + 1}, ${tz + 1}, and stairs ${other.rows[tz][tx] === STAIRS_UP ? 'up' : 'down'} there lead back. Both floors are saved.`);
}

/** Unlinks the picked stairs, and takes away the stairs at the other end. Saves both floors. */
async function unlinkStairs() {
  if (!picked) return;
  const link = doc.exits.find((e) => e.x === picked!.x && e.z === picked!.z);
  if (!link) return;
  remember();
  doc.exits = doc.exits.filter((e) => e !== link);
  if (!(await save())) return;
  refresh();
}

$('stairs-link').onclick = () => void linkStairs();
$('stairs-unlink').onclick = () => void unlinkStairs();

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
  localStorage.setItem(PLAYTEST_KEY, JSON.stringify({ file, text: toText() }));
  window.open('./?play=editor', 'monochrome-playtest');
};

window.addEventListener('resize', () => {
  fit();
  draw();
});

// ---- Uses of blocks and tilesets, for the Blocks and Tiles pages -----------------------

/** The saved level files and the open level, as map lines. */
function allMaps(): { file: string; rows: string[] }[] {
  const out = saved.filter((f) => f.file !== file).map((f) => ({ file: f.file, rows: mapLines(f.text).filter((l) => l.trim()) }));
  out.push({ file: dirty ? `${file} (open, not saved)` : file, rows: doc.rows.map((r) => r.join('')) });
  return out;
}

/** The levels with a block of these nine tiles on them, turned any way. */
export function levelsUsingBlock(tiles: boolean[]): string[] {
  const shapes = [0, 1, 2, 3].map((t) => turnTiles(tiles, t).join());
  return allMaps()
    .filter(({ rows }) => {
      for (let bz = 0; bz + BLOCK <= rows.length; bz += BLOCK) {
        for (let bx = 0; bx + BLOCK <= (rows[0]?.length ?? 0); bx += BLOCK) {
          const t: boolean[] = [];
          for (let z = 0; z < BLOCK; z++) for (let x = 0; x < BLOCK; x++) t.push(!isWall(rows[bz + z][bx + x] ?? '#'));
          if (shapes.includes(t.join())) return true;
        }
      }
      return false;
    })
    .map((m) => m.file);
}

/** The levels that use a tileset (a level naming none uses the first). */
export function levelsUsingTileset(id: string): string[] {
  const uses = (named: string) => (named || defaultTileset(live.tilesets)) === id;
  const out = saved.filter((f) => f.file !== file && uses(/^tileset:\s*(\S+)/m.exec(f.text.split(/^map:/m)[0])?.[1] ?? '')).map((f) => f.file);
  if (uses(doc.tileset)) out.push(dirty ? `${file} (open, not saved)` : file);
  return out;
}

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
  if (tool.kind === 'block') {
    const id = tool.piece.id;
    tool = { kind: 'block', piece: blocks().find((b) => b.id === id) ?? blocks()[0] };
    turns %= distinctTurns(tool.piece);
  }
  fields();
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
