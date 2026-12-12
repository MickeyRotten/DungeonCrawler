// The monster-battle prototype's page (battle.html): your goblin, seen from behind in the
// foreground, against a wild enemy across the game's fight room. The 3D, the retro look,
// breathing, slashes and damage numbers are the game's own; the menus and the turn-by-turn
// playing out are here. Try another enemy with ?foe=goblin.

import { View } from '../render/view';
import { fightRoom, FIGHT_SCALE } from '../game/fight';
import { SPRITES } from '../game/content';
import { defaultTileset, ENEMY_DATA } from '../data/data';
import { damageNumber, renderDamage } from '../ui/damage';
import { renderSlash, slash } from '../ui/slash';
import { flash, pop } from '../ui/hud';
import { RETRO_DEFAULT } from '../render/crt/settings';
import type { Entity } from '../world/level';
import { Battle, statOf, type Action, type Beat, type Fighter, type Side } from './battle';
import { BACK_SPRITES, BATTLE, BTEXT, ITEMS, MONSTERS, MOVE_DEFS, PARTNER, type ItemId, type MoveId, type Stat } from './content';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- the stage ----------

/** Your fighter's back view, as a sprite kind of its own. Added before the view loads its pictures. */
const BACK_KIND = `${PARTNER}-back`;
SPRITES[BACK_KIND] = BACK_SPRITES[PARTNER];

const ID: Record<Side, number> = { you: 1, foe: 2 };
/**
 * Where everyone stands in the fight room (tiles; the camera looks north from CAMERA).
 * Yours close and to the left, so she's big and cut off by the text box; the wild one
 * further off to the right. `off` is where each slides in from and runs off to.
 */
const CAMERA = { x: 2, z: 3.35, pitch: 0.14 };
const SPOT: Record<Side, { x: number; z: number }> = { you: { x: 1.5, z: 2.5 }, foe: { x: 2.35, z: 1.45 } };
const OFF: Record<Side, { x: number; z: number }> = { you: { x: -0.6, z: 2.5 }, foe: { x: 4.8, z: 1.45 } };

const view = new View($<HTMLCanvasElement>('gl'), $('view'));
view.buildWorld(fightRoom(defaultTileset(), 1), []);
view.setSpriteScale(FIGHT_SCALE);
view.snap(CAMERA.x, CAMERA.z, 0);
view.pitch = CAMERA.pitch;

/** Who is on stage now, and where they're headed (the view glides them there). */
const stage = new Map<Side, Entity>();
function place(side: Side, at: { x: number; z: number } | null, kind?: string) {
  if (!at) stage.delete(side);
  else stage.set(side, { id: ID[side], kind: kind ?? stage.get(side)!.kind, ...at });
  view.syncSprites([...stage.values()]);
}

// ---------- the retro look (C), remembered with the game's ----------

const RETRO_KEY = 'crawler-retro';
function setRetro(on: boolean) {
  view.setRetro(on);
  document.body.classList.toggle('retro', on);
  try {
    localStorage.setItem(RETRO_KEY, on ? '1' : '0');
  } catch {
    // Not remembered (private browsing): still switched for now.
  }
}
let saved: string | null = null;
try {
  saved = localStorage.getItem(RETRO_KEY);
} catch {
  // Nothing remembered.
}
setRetro(saved === null ? RETRO_DEFAULT : saved === '1');
$('crt').addEventListener('click', () => setRetro(!view.retro));

// ---------- the info boxes ----------

/** The morale each box shows now: it runs down (or up) to the real number. */
const shown: Record<Side, number> = { you: 0, foe: 0 };
const target: Record<Side, number> = { you: 0, foe: 0 };
const SHORT: Record<Stat, string> = { attack: 'Atk', defence: 'Grd', speed: 'Spd' };

function infoBox(side: Side) {
  return $(`${side}-info`);
}

function drawInfo(f: Fighter) {
  const box = infoBox(f.side);
  box.querySelector('.bname')!.textContent = f.name;
  box.querySelector('.bstages')!.innerHTML = (Object.keys(f.stages) as Stat[])
    .filter((s) => f.stages[s] !== 0)
    .map((s) => `<span>${SHORT[s]} ${(f.stages[s] > 0 ? '▲' : '▼').repeat(Math.abs(f.stages[s]))}</span>`)
    .join('');
}

function drawBars(dt: number) {
  for (const side of ['you', 'foe'] as Side[]) {
    const f = battle[side];
    // A full bar drains in about a second and a half.
    const step = (f.maxMorale / 1.5) * dt;
    const d = target[side] - shown[side];
    shown[side] += Math.sign(d) * Math.min(Math.abs(d), step);
    const share = shown[side] / f.maxMorale;
    const box = infoBox(side);
    (box.querySelector('.mbar i') as HTMLElement).style.width = `${(share * 100).toFixed(1)}%`;
    box.querySelector('.mbar')!.classList.toggle('low', share > 0 && share <= 0.25);
    const num = box.querySelector('.bnum');
    if (num) num.textContent = `${Math.round(shown[side])} / ${f.maxMorale}`;
  }
}

// ---------- the text box ----------

const tbox = $('tbox');
const msg = $('msg');
const menu = $('menu');

/** Whoever is waiting for the player to press on: a line being typed or held. */
let advance: (() => void) | null = null;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Type a line out letter by letter; it stays a moment once shown. A key or click hurries it.
 * The letters go by the clock, not by timer ticks, so a slow computer doesn't drag it out.
 */
function say(text: string): Promise<void> {
  return new Promise((done) => {
    const started = performance.now();
    let typed = false;
    let hold = 0;
    msg.textContent = '';
    const finish = () => {
      clearInterval(timer);
      clearTimeout(hold);
      tbox.classList.remove('waiting');
      advance = null;
      done();
    };
    const showAll = () => {
      typed = true;
      clearInterval(timer);
      msg.textContent = text;
      tbox.classList.add('waiting');
      hold = window.setTimeout(finish, BATTLE.lineHold * 1000);
    };
    const timer = window.setInterval(() => {
      const letters = Math.floor((performance.now() - started) / 1000 / BATTLE.letterTime);
      if (letters >= text.length) showAll();
      else msg.textContent = text.slice(0, letters);
    }, 16);
    advance = () => (typed ? finish() : showAll());
  });
}

// ---------- the menus ----------

type Mode = 'busy' | 'command' | 'moves' | 'bag' | 'over';
let mode: Mode = 'busy';
/** The highlighted button in the menu showing now. */
let cursor = 0;
/** Where the cursor was in the command menu, to come back to it. */
let commandCursor = 0;

interface Choice {
  label: string;
  sub?: string;
  off?: boolean;
  /** For the info panel beside moves and items. */
  info?: string;
  pick(): void;
}

let choices: Choice[] = [];

const COMMANDS = ['Fight', 'Bag', 'Talk', 'Run'] as const;

function setMode(m: Mode) {
  mode = m;
  tbox.dataset.mode = m;
  if (m === 'command') {
    msg.textContent = BTEXT.prompt(battle.you.name);
    choices = COMMANDS.map((c) => ({
      label: c,
      pick: () => {
        commandCursor = COMMANDS.indexOf(c);
        if (c === 'Fight') setMode('moves');
        else if (c === 'Bag') setMode('bag');
        else if (c === 'Talk') act({ type: 'talk' });
        else act({ type: 'run' });
      },
    }));
    cursor = commandCursor;
  } else if (m === 'moves') {
    choices = battle.you.moves.map((id: MoveId) => {
      const d = MOVE_DEFS[id];
      const left = battle.you.uses[id] ?? 0;
      return {
        label: d.name,
        sub: `${left}/${d.uses} uses`,
        off: left <= 0,
        info: `<b>${d.name}</b>${d.text}${d.power ? `<br>Power ${d.power}` : ''} · ${Math.round(d.accuracy * 100)}% to land`,
        pick: () => act({ type: 'move', move: id }),
      };
    });
    cursor = 0;
  } else if (m === 'bag') {
    choices = (Object.keys(ITEMS) as ItemId[]).map((id) => ({
      label: ITEMS[id].name,
      sub: `× ${battle.bag[id]}`,
      off: battle.bag[id] <= 0,
      info: `<b>${ITEMS[id].name}</b>${ITEMS[id].text}`,
      pick: () => act({ type: 'item', item: id }),
    }));
    cursor = 0;
  } else choices = [];
  drawMenu();
}

function drawMenu() {
  menu.innerHTML = '';
  choices.forEach((c, i) => {
    const b = document.createElement('button');
    b.innerHTML = `${c.label}${c.sub ? `<small>${c.sub}</small>` : ''}`;
    b.classList.toggle('sel', i === cursor);
    b.classList.toggle('off', !!c.off);
    b.addEventListener('click', () => {
      cursor = i;
      choose();
    });
    b.addEventListener('mouseenter', () => {
      cursor = i;
      drawSelection();
    });
    menu.append(b);
  });
  if (mode === 'moves' || mode === 'bag') {
    const info = document.createElement('div');
    info.className = 'info';
    menu.append(info);
    const back = document.createElement('button');
    back.className = 'back';
    back.textContent = 'Back';
    back.addEventListener('click', () => setMode('command'));
    menu.append(back);
  }
  drawSelection();
}

function drawSelection() {
  menu.querySelectorAll<HTMLButtonElement>('button:not(.back)').forEach((b, i) => b.classList.toggle('sel', i === cursor));
  const info = menu.querySelector('.info');
  if (info) info.innerHTML = choices[cursor]?.info ?? '';
}

function choose() {
  const c = choices[cursor];
  if (c && !c.off) c.pick();
}

/** Move the cursor round the 2 × 2 grid. */
function moveCursor(dx: number, dy: number) {
  const n = choices.length;
  if (!n) return;
  let col = cursor % 2;
  let row = Math.floor(cursor / 2);
  col = Math.max(0, Math.min(1, col + dx));
  row = Math.max(0, Math.min(Math.ceil(n / 2) - 1, row + dy));
  cursor = Math.min(n - 1, row * 2 + col);
  drawSelection();
}

// ---------- playing a turn out ----------

let battle: Battle;

async function act(action: Action) {
  setMode('busy');
  await playBeats(battle.turn(action));
  if (!battle.over) setMode('command');
}

/** From one side toward the other, so a lunge goes the right way. */
function toward(side: Side): { dx: number; dz: number } {
  const a = SPOT[side];
  const b = SPOT[side === 'you' ? 'foe' : 'you'];
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  return { dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
}

async function playBeats(beats: Beat[]) {
  for (const b of beats) {
    switch (b.type) {
      case 'say':
        await say(b.text);
        break;
      case 'move': {
        const d = MOVE_DEFS[b.move];
        // A move that hurts or bothers the other lunges at her; one for herself, a little hop.
        const { dx, dz } = toward(b.side);
        if (d.power || d.stat?.who === 'foe') view.lunge(ID[b.side], dx * 0.6, dz * 0.6);
        else view.strike(ID[b.side], 0.25);
        await sleep(260);
        break;
      }
      case 'hit': {
        const id = ID[b.side];
        view.strike(id);
        slash(view, id, b.crit ? 'staggered' : 'hit');
        damageNumber(view, id, b.damage, b.crit ? 'staggered' : 'hit');
        target[b.side] = b.morale;
        if (b.side === 'you') {
          flash();
          if (view.retro) view.crt.kick(0.6);
        }
        await sleep(650);
        break;
      }
      case 'miss':
        pop('Miss!');
        await sleep(400);
        break;
      case 'stat':
        drawInfo(battle[b.side]);
        if (b.by) pop(`${{ attack: 'Attack', defence: 'Guard', speed: 'Speed' }[b.stat]} ${b.by > 0 ? '▲' : '▼'}`);
        await sleep(350);
        break;
      case 'heal':
        target[b.side] = b.morale;
        pop(`+${b.amount}`);
        await sleep(600);
        break;
      case 'faint':
        // She loses her nerve and bolts off stage.
        view.strike(ID[b.side]);
        place(b.side, OFF[b.side]);
        await sleep(450);
        place(b.side, null);
        infoBox(b.side).hidden = true;
        break;
      case 'run':
        if (b.ok) {
          place('you', OFF.you);
          await sleep(400);
        }
        break;
      case 'end':
        end(b.result);
        break;
    }
  }
}

function end(result: 'won' | 'lost' | 'fled') {
  setMode('over');
  $('otitle').textContent = { won: 'Victory!', lost: 'Defeat', fled: 'Got away' }[result];
  $('otext').textContent =
    result === 'won' ? `${battle.foe.name} is gone. ${battle.you.name} grins.` : result === 'lost' ? `${battle.foe.name} wins this one.` : 'Live to bonk another day.';
  $('over').classList.add('on');
  $('again').focus();
}

// ---------- starting a battle ----------

/** The wild one: ?foe=… in the address, or any enemy with battle numbers but your own kind. */
function pickFoe(): string {
  const asked = new URLSearchParams(location.search).get('foe');
  if (asked && MONSTERS[asked] && ENEMY_DATA[asked]) return asked;
  const pool = Object.keys(MONSTERS).filter((k) => ENEMY_DATA[k] && k !== PARTNER);
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : PARTNER;
}

async function start() {
  $('over').classList.remove('on');
  setMode('busy');
  battle = new Battle(PARTNER, pickFoe());
  for (const side of ['you', 'foe'] as Side[]) {
    shown[side] = target[side] = battle[side].morale;
    drawInfo(battle[side]);
    infoBox(side).hidden = true;
  }
  drawBars(0);
  stage.clear();
  view.clearSprites();
  msg.textContent = '';

  // The wild one slides in, then yours.
  flash(true);
  place('foe', OFF.foe, battle.foe.kind);
  await sleep(60);
  place('foe', SPOT.foe);
  await sleep(500);
  infoBox('foe').hidden = false;
  const [appear, sendOut] = battle.intro();
  await playBeats([appear]);
  place('you', OFF.you, BACK_KIND);
  await sleep(60);
  place('you', SPOT.you);
  await playBeats([sendOut]);
  infoBox('you').hidden = false;
  await sleep(300);
  setMode('command');
}

$('again').addEventListener('click', () => void start());

// ---------- keys and clicks ----------

addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if (k === 'c' && !ev.repeat && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    ev.preventDefault();
    setRetro(!view.retro);
    return;
  }
  if (mode === 'over') return; // the "Fight again" button has the focus
  const confirm = k === 'enter' || k === ' ' || k === 'f' || k === 'z';
  const back = k === 'escape' || k === 'backspace' || k === 'x';
  if (advance) {
    if (confirm) {
      ev.preventDefault();
      if (!ev.repeat) advance();
    }
    return;
  }
  if (mode === 'busy') return;
  const dir: Record<string, [number, number]> = {
    arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
  };
  if (dir[k]) {
    ev.preventDefault();
    moveCursor(...dir[k]);
  } else if (confirm) {
    ev.preventDefault();
    if (!ev.repeat) choose();
  } else if (back && (mode === 'moves' || mode === 'bag')) {
    ev.preventDefault();
    setMode('command');
  }
});
// A click on the text box hurries the line along.
tbox.addEventListener('click', (ev) => {
  if (advance && !(ev.target as HTMLElement).closest('button')) advance();
});

// ---------- every frame ----------

let last = 0;
function frame(ts: number) {
  const dt = Math.min(0.05, (ts - (last || ts)) / 1000);
  last = ts;
  view.frame(dt, ts, [...stage.values()]);
  if (battle) drawBars(dt);
  renderDamage(view, ts);
  renderSlash(view, ts);
  requestAnimationFrame(frame);
}

void start();
requestAnimationFrame(frame);

// Development only: lets test scripts reach the battle from the browser console.
if (import.meta.env.DEV) {
  Object.defineProperties(window, {
    view: { value: view },
    statOf: { value: statOf },
    battle: { get: () => battle },
    mode: { get: () => mode },
  });
}
