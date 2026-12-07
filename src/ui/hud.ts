// The HTML layer over the 3D view: HP, message log, minimap, compass, dialogue,
// end screen and the map-view bar.

import { BLOCK, isFloorLocal } from '../puzzle/blocks';
import { isEnemy, TEXT } from '../game/content';
import type { GameState } from '../game/game';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const DIRS = ['N', 'E', 'S', 'W'];

const escape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function renderHud(s: GameState) {
  $('hpb').style.width = `${(s.hp / s.max) * 100}%`;
  $('hpt').textContent = `${s.hp} / ${s.max} HP`;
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

  drawMinimap(s);
}

function drawMinimap(s: GameState) {
  const mc = $<HTMLCanvasElement>('mini');
  const g = mc.getContext('2d')!;
  const { size } = s.board;
  const n = size * BLOCK;
  const c = mc.width / n;
  g.fillStyle = '#000';
  g.fillRect(0, 0, mc.width, mc.height);
  const seenAt = (x: number, z: number) => s.seen[Math.floor(z / BLOCK) * size + Math.floor(x / BLOCK)];
  for (let i = 0; i < s.board.blocks.length; i++) {
    if (!s.seen[i]) continue;
    const bx = (i % size) * BLOCK;
    const bz = Math.floor(i / size) * BLOCK;
    for (let lz = 0; lz < BLOCK; lz++) {
      for (let lx = 0; lx < BLOCK; lx++) {
        g.fillStyle = isFloorLocal(s.board.blocks[i], lx, lz) ? '#aaa' : '#555';
        g.fillRect((bx + lx) * c, (bz + lz) * c, c, c);
      }
    }
  }
  for (const e of s.board.entities) {
    if (e.kind === 'player' || !seenAt(e.x, e.z)) continue;
    if (e.kind === 'stairs') {
      g.fillStyle = '#000';
      g.fillRect(e.x * c + 1, e.z * c + 1, c - 2, c - 2);
      continue;
    }
    g.fillStyle = isEnemy(e.kind) ? '#000' : '#fff';
    g.beginPath();
    g.arc(e.x * c + c / 2, e.z * c + c / 2, c / 3, 0, Math.PI * 2);
    g.fill();
  }
  const p = s.board.entities.find((e) => e.kind === 'player')!;
  g.save();
  g.translate(p.x * c + c / 2, p.z * c + c / 2);
  g.rotate((s.facing * Math.PI) / 2);
  g.beginPath();
  g.moveTo(0, -c * 0.6);
  g.lineTo(c * 0.5, c * 0.45);
  g.lineTo(-c * 0.5, c * 0.45);
  g.closePath();
  g.fillStyle = '#fff';
  g.fill();
  g.strokeStyle = '#000';
  g.lineWidth = 1;
  g.stroke();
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
