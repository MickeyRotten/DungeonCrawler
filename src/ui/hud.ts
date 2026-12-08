// The HTML layer over the 3D view: morale, message log, compass, dialogue,
// end screen and the map of explored tiles.

import { TEXT } from '../game/content';
import type { GameState } from '../game/game';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const DIRS = ['N', 'E', 'S', 'W'];

const escape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function renderHud(s: GameState) {
  $('hpb').style.width = `${(s.morale / s.maxMorale) * 100}%`;
  $('hpt').textContent = `${s.morale} / ${s.maxMorale} morale`;
  $('comp').textContent = DIRS[s.facing];
  $('log').innerHTML = s.log
    .slice(0, 5)
    .map((t) => `<li>${escape(t)}</li>`)
    .join('');
  $('sword').style.opacity = s.attackCd > 0 ? '0.7' : '1';

  const dlg = $('dlg');
  dlg.classList.toggle('on', s.dialogue.length > 0);
  if (s.dialogue.length) $('dtxt').textContent = s.dialogue[0];

  const map = s.mode === 'map';
  document.body.classList.toggle('map-open', map);
  $('mapview').hidden = !map;
  if (map) {
    const hidden = s.entities.filter((e) => e.kind === 'chest').length;
    $('treasure').textContent =
      hidden === 0 ? 'All treasure found' : hidden === 1 ? '1 treasure still hidden' : `${hidden} treasures still hidden`;
    drawMap(s);
  }
}

/**
 * The map: a black-and-white plan of every tile the player has seen. Unseen tiles stay
 * black. Only the player, stairs (up and down) and Varena get symbols; enemies and treasure don't.
 */
function drawMap(s: GameState) {
  const canvas = $<HTMLCanvasElement>('mapc');
  const box = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(box.width * dpr));
  canvas.height = Math.max(1, Math.round(box.height * dpr));
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#000';
  g.fillRect(0, 0, box.width, box.height);

  const { width: w, height: h, floor } = s.level;
  const c = Math.floor(Math.min((box.width - 24) / w, (box.height - 24) / h));
  const ox = Math.round((box.width - c * w) / 2);
  const oz = Math.round((box.height - c * h) / 2);
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const i = z * w + x;
      if (!s.seen[i]) continue;
      g.fillStyle = floor[i] ? '#fff' : '#555';
      g.fillRect(ox + x * c, oz + z * c, c, c);
    }
  }
  const seenAt = (x: number, z: number) => s.seen[z * w + x];
  for (const e of s.entities) {
    if (!seenAt(e.x, e.z)) continue;
    const cx = ox + e.x * c + c / 2;
    const cz = oz + e.z * c + c / 2;
    if (e.kind === 'stairs' || e.kind === 'upstairs') {
      // Stairs down: black with steps shrinking away. Stairs up: steps growing.
      const up = e.kind === 'upstairs';
      g.fillStyle = '#000';
      g.fillRect(cx - c * 0.38, cz - c * 0.38, c * 0.76, c * 0.76);
      g.fillStyle = '#fff';
      for (let k = 0; k < 3; k++) {
        const n = up ? 2 - k : k;
        g.fillRect(cx - c * 0.3 + n * c * 0.1, cz - c * 0.26 + k * c * 0.2, c * (0.6 - n * 0.2), c * 0.1);
      }
    } else if (e.kind === 'varena') {
      g.fillStyle = '#000';
      g.beginPath();
      g.moveTo(cx, cz - c * 0.4);
      g.lineTo(cx + c * 0.4, cz);
      g.lineTo(cx, cz + c * 0.4);
      g.lineTo(cx - c * 0.4, cz);
      g.closePath();
      g.fill();
    }
  }
  const p = s.entities.find((e) => e.kind === 'player')!;
  g.save();
  g.translate(ox + p.x * c + c / 2, oz + p.z * c + c / 2);
  g.rotate((s.facing * Math.PI) / 2);
  g.beginPath();
  g.moveTo(0, -c * 0.42);
  g.lineTo(c * 0.34, c * 0.32);
  g.lineTo(0, c * 0.16);
  g.lineTo(-c * 0.34, c * 0.32);
  g.closePath();
  g.fillStyle = '#000';
  g.fill();
  g.restore();
}

/** Flash the screen white: a quick hit flash, or a big slow one for magic. */
export function flash(big = false) {
  const f = $('flash');
  const cls = big ? 'big' : 'on';
  f.classList.add(cls);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      f.style.transition = big ? 'opacity .9s' : '';
      f.classList.remove(cls);
    }),
  );
}

/** A comic-style word that pops up in the middle of the screen: BLOCK!, COUNTER! and so on. */
export function pop(word: string) {
  show($('pop'), word, 800);
}

const timers = new WeakMap<HTMLElement, number>();
/**
 * Show a pop-up for a while. The timer, not the animation, decides when it hides, so it
 * still shows for players who have turned animations off (reduce motion).
 */
function show(el: HTMLElement, text: string, ms: number) {
  el.textContent = text;
  el.classList.remove('on');
  void el.getBoundingClientRect();
  el.classList.add('on');
  clearTimeout(timers.get(el));
  timers.set(el, window.setTimeout(() => el.classList.remove('on'), ms));
}

/** "Block! (2 damage)" or "Perfect Block! (0 damage)" rising from the shield: how much got through. */
export function blockedPrompt(perfect: boolean, taken: number) {
  $('blockpop').classList.toggle('perfect', perfect);
  show($('blockpop'), `${perfect ? 'Perfect Block!' : 'Block!'} (${taken} damage)`, 1100);
}

/** Jolt the shield up high: a perfect block, or a blow taken on it. */
export function raiseShield() {
  const sh = $('shield');
  sh.classList.remove('up');
  void sh.getBoundingClientRect();
  sh.classList.add('up');
  setTimeout(() => sh.classList.remove('up'), 420);
}

/** The key helper at the bottom of the view: counter and kick right after a good block, else attack and block. */
export function renderHint(s: GameState) {
  const el = $('hint');
  const hot = s.counter > 0;
  const text = hot
    ? '<span><kbd>F</kbd>Counter-Attack!</span><span><kbd>Space</kbd>Kick!</span>'
    : s.guard
      ? '<span class="off"><kbd>F</kbd>Attack</span><span><kbd>Space</kbd>Blocking</span>'
      : '<span><kbd>F</kbd>Attack</span><span><kbd>Space</kbd>Block</span>';
  const hide = s.mode !== 'walk' || s.dialogue.length > 0 || s.over !== null;
  if (el.hidden !== hide) el.hidden = hide;
  if (el.dataset.t !== text) {
    el.dataset.t = text;
    el.innerHTML = text;
    el.classList.toggle('hot', hot);
  }
}

/** Kick the enemy back: a boot thrusts up from the bottom of the view and drops away. */
export function kick() {
  const k = $('kick');
  k.classList.remove('on');
  void k.getBoundingClientRect();
  k.classList.add('on');
  setTimeout(() => k.classList.remove('on'), 260);
}

export function swing() {
  const sw = $('sword');
  sw.classList.remove('swing');
  void sw.getBoundingClientRect();
  sw.classList.add('swing');
  setTimeout(() => sw.classList.remove('swing'), 180);
}

export function showEnd(win: boolean | null) {
  const over = $('over');
  if (win === null) {
    over.classList.remove('on');
    return;
  }
  $('otitle').textContent = win ? TEXT.winTitle : TEXT.loseTitle;
  $('otext').textContent = win ? TEXT.win : TEXT.lose;
  over.classList.add('on');
  $('again').focus();
}
