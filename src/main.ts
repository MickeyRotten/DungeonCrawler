// Entry point: wires the game rules, the 3D view, the HUD and the controls together.

import { Game } from './game/game';
import { blockErrors, firstFloor, parseLevel, type Level } from './world/level';
import { View } from './render/view';
import { damageNumber, renderDamage } from './ui/damage';
import { renderSlash, slash } from './ui/slash';
import { flash, pop, renderHud, showEnd } from './ui/hud';
import { clearFightUi, fightKey, renderFight, resetFightUi, wireFightUi } from './ui/fight';
import { FIGHT_PLAYER, FIGHT_SCALE, fightRoom, foeEntities } from './game/fight';
import { PLAYTEST_KEY } from './editor/playtest';
import { VARENA } from './game/content';
import { RETRO_DEFAULT } from './render/crt/settings';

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

// The retro look (the PS1's 3D on a CRT): C, or the CRT button on a touch screen, switches it.
// The choice is remembered.
const RETRO_KEY = 'crawler-retro';
function setRetro(on: boolean) {
  view.setRetro(on);
  document.body.classList.toggle('retro', on);
  try {
    localStorage.setItem(RETRO_KEY, on ? '1' : '0');
  } catch {
    // Can't remember it (private browsing): it's still switched for now.
  }
}
let savedRetro: string | null = null;
try {
  savedRetro = localStorage.getItem(RETRO_KEY);
} catch {
  // Nothing remembered.
}
setRetro(savedRetro === null ? RETRO_DEFAULT : savedRetro === '1');

const game: Game = new Game(floors[startFloor], {
  moved: () => {
    const p = game.player;
    view.moveTo(p.x, p.z, game.s.yaw, 150);
  },
  bumped: (d, amt) => {
    const p = game.player;
    view.moveTo(p.x, p.z, game.s.yaw, 165, { d, amt });
  },
  // ---- fights ----
  fightStarted: () => showFight(),
  fightEnded: (end) => {
    // A lost fight stays on screen under the end screen.
    if (end === 'lost') return;
    showFloor();
    flash(true);
  },
  struck: (id, damage) => {
    view.strike(id);
    slash(view, id, 'hit');
    damageNumber(view, id, damage, 'hit');
  },
  attacked: (id, damage, blocked) => {
    // She lunges at the player (who stands south of the enemies), and the screen flashes.
    view.lunge(id, 0, 1);
    setTimeout(() => {
      // The blow knocks the picture about (with the retro look on, the TV's signal tears),
      // less if block soaked some of it up, and not at all if block took the lot.
      if (damage === 0) return pop('Blocked!');
      if (view.retro) view.crt.kick(blocked ? 0.35 : 0.7);
      flash();
      if (blocked) pop(`${blocked} blocked`);
    }, 120);
  },
  routed: () => {
    const f = game.s.fight;
    if (f) view.syncSprites(foeEntities(f));
  },
  defended: (n) => pop(`Block +${n}`),
  stunned: () => pop('Stunned!'),
  skipped: () => pop('Seeing stars'),
  turn: (phase) => pop(phase === 'player' ? 'Your turn' : 'Their turn'),
  fled: (ok) => pop(ok ? 'Got away!' : 'No escape!'),
  entitiesChanged: () => view.syncSprites(game.s.entities),
  vanished: () => flash(true),
  ended: (win) => setTimeout(() => showEnd(win), win ? 250 : 500),
  hudChanged: () => renderHud(game.s),
  floorChanged: () => {
    showFloor();
    flash(true);
  },
}, { floors, start: startFloor });

/** Builds the fight room (in this floor's tileset) with the enemies across the far side. */
function showFight() {
  const f = game.s.fight!;
  queued = null;
  resetFightUi();
  view.buildWorld(fightRoom(game.s.level.tileset, game.s.level.ambient, game.s.level.visibility), []);
  view.clearSprites();
  view.setSpriteScale(FIGHT_SCALE);
  view.syncSprites(foeEntities(f));
  // Stand a little back from the middle of the near row, to see the whole room.
  view.snap(FIGHT_PLAYER.x, FIGHT_PLAYER.z + 0.3, 0);
  flash(true);
  renderHud(game.s);
}

/** Builds the view for the floor the player is on. */
function showFloor() {
  const p = game.player;
  queued = null;
  clearFightUi();
  view.buildWorld(game.s.level, game.s.entities);
  view.clearSprites();
  view.setSpriteScale(1);
  view.highlight(null);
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
  if (s.fight) return fightKey(s.fight, k);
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
}

const KEYS: Record<string, string> = {
  w: 'w', a: 'a', s: 's', d: 'd', q: 'q', e: 'e', f: 'f', m: 'm', r: 'r', tab: 'm', escape: 'esc', enter: 'f', ' ': 'b',
  arrowup: 'w', arrowdown: 's', arrowleft: 'q', arrowright: 'e',
  1: '1', 2: '2', 3: '3', 4: '4',
};

addEventListener('keydown', (ev) => {
  if ((ev.target as HTMLElement).closest?.('button') && (ev.key === 'Enter' || ev.key === ' ')) return;
  if (ev.key.toLowerCase() === 'c' && !ev.repeat && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    ev.preventDefault();
    setRetro(!view.retro);
    return;
  }
  const k = KEYS[ev.key.toLowerCase()];
  if (game.s.dialogue.length) {
    ev.preventDefault();
    act('any');
    return;
  }
  if (!k) return;
  ev.preventDefault();
  if (ev.repeat && game.s.fight) return; // holding a key doesn't race through the menu
  act(k);
});

for (const id of ['pad', 'mapbar']) {
  document.getElementById(id)!.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest('button');
    if (b?.dataset.k === 'crt') setRetro(!view.retro);
    else if (b?.dataset.k) act(b.dataset.k);
  });
}
document.getElementById('dlg')!.addEventListener('click', () => act('any'));
document.getElementById('again')!.addEventListener('click', start);

wireFightUi(() => game.s.fight, view, document.getElementById('gl')!);

let last = 0;
function frame(ts: number) {
  const dt = Math.min(0.05, (ts - (last || ts)) / 1000);
  last = ts;
  const wasBusy = view.busy;
  game.tick(dt);
  const f = game.s.fight;
  view.frame(dt, ts, f ? foeEntities(f) : game.s.entities);
  if (f) renderFight(f, view);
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
if (import.meta.env.DEV) Object.assign(window, { game, view });
