// Enemy attack bars: a sword icon and a bar that fills as the enemy winds up a blow.
// A stunned enemy shows a star icon and a bar that drains until she recovers.
// The end of the bar is the block / safe dodge window. A bar sits above the enemy's
// head when she is on screen, and at the screen edge on her side when she is not, so an
// attack from behind is never a surprise.

import { ENEMIES, PLAYER, isEnemy } from '../game/content';
import { chargeOf, inWindow, type GameState } from '../game/game';
import type { View } from '../render/view';
import { DX, DZ } from '../puzzle/blocks';

const SWORD =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 2h3v3L9.5 17.5l-3-3z" fill="#fff" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 13l7 7M6.5 17.5 3 21" stroke="#000" stroke-width="3.4" stroke-linecap="round"/><path d="M4 13l7 7M6.5 17.5 3 21" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/></svg>';
const SHIELD =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 20 5v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" fill="#fff" stroke="#000" stroke-width="1.8" stroke-linejoin="round"/></svg>';
const STARS =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.6 6.2 6.7.6-5.1 4.4 1.5 6.5L12 16.3l-5.7 3.4 1.5-6.5L2.7 8.8l6.7-.6z" fill="#fff" stroke="#000" stroke-width="1.6" stroke-linejoin="round"/></svg>';
/** Edge arrows by direction relative to facing: 1 right, 2 behind, 3 left. */
const ARROW = ['', '▶', '▼', '◀'];

const bars = new Map<number, HTMLDivElement>();

export function renderBars(s: GameState, view: View, layer: HTMLElement) {
  const p = s.board.entities.find((e) => e.kind === 'player')!;
  const live = new Set<number>();
  const w = layer.clientWidth;
  const h = layer.clientHeight;
  for (const e of s.board.entities) {
    if (!isEnemy(e.kind) || s.mode !== 'walk') continue;
    const a = s.actors.get(e.id);
    const def = ENEMIES[e.kind];
    if (!a) continue;
    const stunned = a.stun > 0;
    const c = stunned ? a.stun / PLAYER.stunTime : chargeOf(a, def.attackTime);
    if (c === null) continue;
    live.add(e.id);
    let el = bars.get(e.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'ebar';
      el.innerHTML = `<span class="ico">${SWORD}</span><span class="track"><i class="win"></i><b class="fill"></b></span><span class="dir"></span>`;
      layer.append(el);
      bars.set(e.id, el);
    }
    (el.querySelector('.win') as HTMLElement).style.width = `${def.blockWindow * 100}%`;
    (el.querySelector('.fill') as HTMLElement).style.width = `${c * 100}%`;
    el.classList.toggle('hot', !stunned && inWindow(a, def.attackTime, def.blockWindow));
    const state = stunned ? 'stun' : a.blocked ? 'blocked' : 'charge';
    if (el.dataset.state !== state) {
      el.dataset.state = state;
      el.classList.toggle('blocked', state === 'blocked');
      el.classList.toggle('stun', stunned);
      el.querySelector('.ico')!.innerHTML = stunned ? STARS : a.blocked ? SHIELD : SWORD;
    }

    const head = view.headOnScreen(e.id);
    const dir = [0, 1, 2, 3].find((d) => DX[d] === Math.sign(e.x - p.x) && DZ[d] === Math.sign(e.z - p.z)) ?? 0;
    const rel = (dir - s.facing + 4) % 4;
    let x: number;
    let y: number;
    if (head) {
      [x, y] = [head.x, head.y];
      el.dataset.edge = '';
    } else {
      // Off screen: pin to the edge on her side (ahead while the camera is still turning: top).
      [x, y] = rel === 1 ? [w - 120, h * 0.45] : rel === 3 ? [120, h * 0.45] : rel === 2 ? [w / 2, h - 60] : [w / 2, 70];
      el.dataset.edge = String(rel);
    }
    (el.querySelector('.dir') as HTMLElement).textContent = head ? '' : ARROW[rel];
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
  }
  for (const [id, el] of bars) {
    if (!live.has(id)) {
      el.remove();
      bars.delete(id);
    }
  }
}
