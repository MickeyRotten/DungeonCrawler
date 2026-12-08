// The HTML layer over the 3D view: morale, message log, compass, dialogue,
// end screen and the map-view bar.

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
  $('sword').style.opacity = s.attackCd > 0 ? '0.55' : '1';

  const dlg = $('dlg');
  dlg.classList.toggle('on', s.dialogue.length > 0);
  if (s.dialogue.length) $('dtxt').textContent = s.dialogue[0];

  const map = s.mode === 'map';
  document.body.classList.toggle('map-open', map);
  $('mapbar').hidden = !map;
  $('pushes').textContent = s.pushCount === 1 ? '1 push made' : `${s.pushCount} pushes made`;
  const hidden = s.board.entities.filter((e) => e.kind === 'chest').length;
  $('treasure').textContent =
    hidden === 0 ? 'All treasure found' : hidden === 1 ? '1 treasure still hidden' : `${hidden} treasures still hidden`;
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
  const el = $('pop');
  el.textContent = word;
  el.classList.remove('on');
  void el.getBoundingClientRect();
  el.classList.add('on');
}

/** Raise the shield: a solid block, or a fumbled one that wobbles. */
export function raiseShield(good: boolean) {
  const sh = $('shield');
  sh.classList.remove('up', 'fumble');
  void sh.getBoundingClientRect();
  sh.classList.add(good ? 'up' : 'fumble');
  setTimeout(() => sh.classList.remove('up', 'fumble'), good ? 420 : 600);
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
