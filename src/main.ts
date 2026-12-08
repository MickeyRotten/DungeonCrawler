// Entry point: wires the game rules, the 3D view, the HUD and the controls together.

import { Game } from './game/game';
import { parseLevel } from './puzzle/level';
import { View } from './render/view';
import { renderBars } from './ui/bars';
import { flash, pop, raiseShield, renderHud, showEnd, swing } from './ui/hud';
import levelText from './levels/01-first-descent.txt?raw';

const view = new View(document.getElementById('gl') as HTMLCanvasElement, document.getElementById('view')!);
let queued: string | null = null;

const game: Game = new Game(parseLevel(levelText), {
  moved: () => {
    const p = game.player;
    view.moveTo(p.x, p.z, game.s.yaw, 150);
  },
  bumped: (d, amt) => {
    const p = game.player;
    view.moveTo(p.x, p.z, game.s.yaw, 165, { d, amt });
  },
  swung: swing,
  enemyStruck: (id, countered) => {
    view.strike(id);
    if (countered) pop('Counter!');
  },
  blockRaised: (good) => raiseShield(good),
  dodged: () => pop('Dodge!'),
  bashed: (id, slammed) => {
    raiseShield(true);
    pop(slammed ? 'Stunned!' : 'Bash!');
    if (slammed) view.strike(id);
  },
  enemyAttacked: (id, dx, dz, blocked) => {
    view.lunge(id, dx, dz);
    if (blocked) pop('Block!');
    setTimeout(() => {
      if (game.s.over) return;
      if (blocked) {
        raiseShield(true);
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
  entitiesChanged: () => view.syncSprites(game.s.board),
  vanished: () => flash(true),
  pushed: (before, push, after) => view.startSlide(before, push, after),
  modeChanged: (mode) => {
    view.setMap(mode === 'map');
    if (mode === 'map') view.placeSpare(game.s.board, game.pushList[game.s.slot]);
    else {
      // The player may have ridden a push: glide back down to wherever they are now.
      const p = game.player;
      view.snap(p.x, p.z, game.s.yaw);
    }
  },
  ended: (win) => setTimeout(() => showEnd(win), win ? 250 : 500),
  hudChanged: () => renderHud(game.s),
});

function start() {
  game.reset();
  const p = game.player;
  showEnd(null);
  queued = null;
  view.setMap(false);
  view.buildBoard(game.s.board);
  view.clearSprites();
  view.syncSprites(game.s.board);
  view.snap(p.x, p.z, game.s.yaw);
  renderHud(game.s);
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
  if (k === 'r' && s.mode === 'map') {
    start();
    game.toggleMap();
    return;
  }
  if (view.busy) {
    queued = k;
    return;
  }
  if (k === 'm') return game.toggleMap();
  if (s.mode === 'map') {
    if (k === 'a' || k === 'w') game.selectSlot(-1);
    else if (k === 'd' || k === 's') game.selectSlot(1);
    else if (k === 'q' || k === 'e') game.rotateSpare(k === 'e');
    else if (k === 'f' || k === 'b') game.push();
    if (k !== 'f') view.placeSpare(game.s.board, game.pushList[game.s.slot]);
    return;
  }
  if (k === 'q' || k === 'e') game.turn(k === 'e');
  else if (k === 'w') game.step(0);
  else if (k === 'd') game.step(1);
  else if (k === 's') game.step(2);
  else if (k === 'a') game.step(3);
  else if (k === 'f') game.attack();
  else if (k === 'b') game.block();
}

const KEYS: Record<string, string> = {
  w: 'w', a: 'a', s: 's', d: 'd', q: 'q', e: 'e', f: 'f', m: 'm', r: 'r', tab: 'm', enter: 'f', ' ': 'b',
  arrowup: 'w', arrowdown: 's', arrowleft: 'q', arrowright: 'e',
};

addEventListener('keydown', (ev) => {
  if ((ev.target as HTMLElement).closest?.('button') && (ev.key === 'Enter' || ev.key === ' ')) return;
  let k = KEYS[ev.key.toLowerCase()];
  // In the map view, left and right arrows choose the slot instead of turning.
  if (game.s.mode === 'map' && ev.key === 'ArrowLeft') k = 'a';
  if (game.s.mode === 'map' && ev.key === 'ArrowRight') k = 'd';
  if (game.s.dialogue.length) {
    ev.preventDefault();
    act('any');
    return;
  }
  if (!k) return;
  ev.preventDefault();
  act(k);
});

for (const id of ['pad', 'mapbar']) {
  document.getElementById(id)!.addEventListener('click', (ev) => {
    const b = (ev.target as HTMLElement).closest('button');
    if (b?.dataset.k) act(b.dataset.k);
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
  sword.style.opacity = game.s.attackCd > 0 ? '0.55' : '1';
  sword.classList.toggle('counter', game.s.counter > 0);
  renderBars(game.s, view, bars);
  if (wasBusy && !view.busy && queued) {
    const k = queued;
    queued = null;
    act(k);
  }
  requestAnimationFrame(frame);
}

start();
requestAnimationFrame(frame);

// Development only: lets test scripts reach the game from the browser console.
if (import.meta.env.DEV) Object.assign(window, { game });
