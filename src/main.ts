// Entry point: wires the game rules, the 3D view, the HUD and the controls together.

import { Game } from './game/game';
import { blockErrors, firstFloor, parseLevel, type Level } from './world/level';
import { View } from './render/view';
import { renderBars } from './ui/bars';
import { damageNumber, renderDamage } from './ui/damage';
import { renderSlash, slash } from './ui/slash';
import { blockedPrompt, flash, kick, pop, raiseShield, renderHint, renderHud, showEnd, swing } from './ui/hud';
import { PLAYTEST_KEY } from './editor/playtest';
import { VARENA } from './game/content';

// Varena's name and picture in the dialogue box come from the data (src/data/npcs.json).
const dlgImg = document.querySelector<HTMLImageElement>('#dlg img')!;
dlgImg.src = VARENA.img;
dlgImg.alt = VARENA.name;
document.querySelector('#dlg .nm')!.textContent = VARENA.name;

// Every floor: each file in src/levels, by file name. The game starts on the first one.
const files = import.meta.glob<string>('./levels/*.txt', { query: '?raw', import: 'default', eager: true });
const texts: Record<string, string> = Object.fromEntries(Object.entries(files).map(([path, text]) => [path.split('/').pop()!, text]));
let startFloor = firstFloor(Object.keys(texts));

// The editor's Play button opens the game with ?play=editor to try the level it has open,
// saved or not, starting on that floor. The other floors are the saved ones.
if (import.meta.env.DEV && new URLSearchParams(location.search).get('play') === 'editor') {
  try {
    const test = JSON.parse(localStorage.getItem(PLAYTEST_KEY) ?? '') as { file: string; text: string };
    texts[test.file] = test.text;
    startFloor = test.file;
  } catch {
    // Nothing to try: play the dungeon as saved.
  }
}

const floors: Record<string, Level> = {};
const broken: string[] = [];
for (const [file, text] of Object.entries(texts)) {
  try {
    floors[file] = parseLevel(text);
  } catch (e) {
    // A broken floor is left out; stairs to it lead nowhere. Say so in the log.
    broken.push(`${file}: ${e instanceof Error ? e.message : e}`);
  }
}

const view = new View(document.getElementById('gl') as HTMLCanvasElement, document.getElementById('view')!);
let queued: string | null = null;

const game: Game = new Game(floors[startFloor], {
  moved: () => {
    const p = game.player;
    view.moveTo(p.x, p.z, game.s.yaw, 150);
  },
  bumped: (d, amt) => {
    const p = game.player;
    view.moveTo(p.x, p.z, game.s.yaw, 165, { d, amt });
  },
  swung: swing,
  enemyStruck: (id, how, damage) => {
    view.strike(id, how === 'glancing' ? 0.35 : 1);
    slash(view, id, how);
    damageNumber(view, id, damage, how);
    if (how === 'counter') pop('Counter!');
  },
  perfectBlock: () => raiseShield(),
  dodged: () => pop('Dodge!'),
  bashed: (id, slammed, damage) => {
    kick();
    if (damage > 0) damageNumber(view, id, damage, 'clean');
    pop(slammed ? 'Stunned!' : 'Kick!');
    if (slammed) view.strike(id);
  },
  enemyAttacked: (id, dx, dz, how, taken) => {
    view.lunge(id, dx, dz);
    const blocked = how !== 'hit';
    if (blocked) blockedPrompt(how === 'perfect', taken);
    setTimeout(() => {
      if (game.s.over) return;
      if (blocked) {
        raiseShield();
        return;
      }
      flash();
      // Recoil away from the attacker, unless the camera is already moving.
      const d = [0, 1, 2, 3].find((i) => [0, 1, 0, -1][i] === dx && [-1, 0, 1, 0][i] === dz);
      if (!view.busy && d !== undefined && game.s.mode === 'walk') {
        const p = game.player;
        view.moveTo(p.x, p.z, game.s.yaw, 180, { d: d as 0 | 1 | 2 | 3, amt: 0.07 });
      }
    }, 120);
  },
  entitiesChanged: () => view.syncSprites(game.s.entities),
  vanished: () => flash(true),
  ended: (win) => setTimeout(() => showEnd(win), win ? 250 : 500),
  hudChanged: () => renderHud(game.s),
  floorChanged: () => {
    showFloor();
    flash(true);
  },
}, { floors, start: startFloor });

/** Builds the view for the floor the player is on. */
function showFloor() {
  const p = game.player;
  queued = null;
  view.buildWorld(game.s.level, game.s.entities);
  view.clearSprites();
  view.syncSprites(game.s.entities);
  view.snap(p.x, p.z, game.s.yaw);
  renderHud(game.s);
}

function start() {
  game.reset();
  // A hand-built level that breaks the 3 × 3 block rules still plays, but says what's wrong.
  for (const problem of blockErrors(game.s.level)) {
    console.warn(`Level: ${problem}`);
    game.s.log.unshift(`Level problem: ${problem}`);
  }
  for (const b of broken) game.s.log.unshift(`Level problem: ${b}`);
  showEnd(null);
  showFloor();
}

/** One action key, already mapped to a letter. */
function act(k: string) {
  const s = game.s;
  if (s.dialogue.length) {
    game.nextDialogue();
    return;
  }
  if (s.over) {
    if (k === 'r') start();
    return;
  }
  // Space raises the shield at once, even mid-step: blocking must never wait.
  if (k === 'b' && s.mode === 'walk') return game.block();
  if (view.busy) {
    queued = k;
    return;
  }
  if (k === 'm' || (k === 'esc' && s.mode === 'map')) return game.toggleMap();
  if (s.mode === 'map') return;
  if (k === 'q' || k === 'e') game.turn(k === 'e');
  else if (k === 'w') game.step(0);
  else if (k === 'd') game.step(1);
  else if (k === 's') game.step(2);
  else if (k === 'a') game.step(3);
  else if (k === 'f') game.attack();
  else if (k === 'b') game.block();
}

const KEYS: Record<string, string> = {
  w: 'w', a: 'a', s: 's', d: 'd', q: 'q', e: 'e', f: 'f', m: 'm', r: 'r', tab: 'm', escape: 'esc', enter: 'f', ' ': 'b',
  arrowup: 'w', arrowdown: 's', arrowleft: 'q', arrowright: 'e',
};

addEventListener('keydown', (ev) => {
  if ((ev.target as HTMLElement).closest?.('button') && (ev.key === 'Enter' || ev.key === ' ')) return;
  const k = KEYS[ev.key.toLowerCase()];
  if (game.s.dialogue.length) {
    ev.preventDefault();
    act('any');
    return;
  }
  if (!k) return;
  ev.preventDefault();
  if (k === 'b' && ev.repeat) return; // holding Space keeps the shield up; only a fresh press counts
  act(k);
});
// Letting go of Space (or leaving the window) lowers the shield.
addEventListener('keyup', (ev) => {
  if (KEYS[ev.key.toLowerCase()] === 'b') game.release();
});
addEventListener('blur', () => game.release());

// The touch Block button works like Space: press and hold to keep the shield up.
const padBlock = document.querySelector<HTMLButtonElement>('#pad [data-k="b"]')!;
padBlock.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  padBlock.setPointerCapture(ev.pointerId);
  act('b');
});
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) padBlock.addEventListener(t, () => game.release());

for (const id of ['pad', 'mapbar']) {
  document.getElementById(id)!.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest('button');
    if (b?.dataset.k && b.dataset.k !== 'b') act(b.dataset.k);
  });
}
document.getElementById('dlg')!.addEventListener('click', () => act('any'));
document.getElementById('again')!.addEventListener('click', start);

const bars = document.getElementById('bars')!;
let last = 0;
function frame(ts: number) {
  const dt = Math.min(0.05, (ts - (last || ts)) / 1000);
  last = ts;
  const wasBusy = view.busy;
  game.tick(dt);
  view.frame(dt, ts, game.s);
  const sword = document.getElementById('sword')!;
  sword.style.opacity = game.s.attackCd > 0 ? '0.7' : '1';
  sword.classList.toggle('counter', game.s.counter > 0);
  renderBars(game.s, view, bars);
  renderHint(game.s);
  document.getElementById('shield')!.classList.toggle('held', game.s.guard && game.s.mode === 'walk');
  renderDamage(view, ts);
  renderSlash(view, ts);
  if (wasBusy && !view.busy && queued) {
    const k = queued;
    queued = null;
    act(k);
  }
  requestAnimationFrame(frame);
}

start();
requestAnimationFrame(frame);

// Development only: when the editor saves a level or data file, start again with it.
if (import.meta.hot) import.meta.hot.on('content-changed', () => location.reload());

// Development only: lets test scripts reach the game from the browser console.
if (import.meta.env.DEV) Object.assign(window, { game });
