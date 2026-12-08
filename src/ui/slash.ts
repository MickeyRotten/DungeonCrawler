// A quick slash mark drawn across an enemy when the sword hits her. The sword itself only
// nudges, so this is what sells the attack:
//   glancing  short, grey
//   clean     white
//   counter   long and white, with a glow
// Driven here frame by frame, so it also shows with "reduce motion" on.

import type { View } from '../render/view';
import type { HitKind } from './damage';

const SECONDS = 0.3;
/** Share of the time spent drawing the cut from one end to the other. */
const DRAW = 0.35;

interface Cut {
  el: HTMLDivElement;
  id: number;
  born: number;
  x: number;
  y: number;
  /** Length on screen, in CSS px. */
  len: number;
}

const cuts: Cut[] = [];
const layer = () => document.getElementById('dmgs')!;
let flip = false;

export function slash(view: View, id: number, kind: HitKind) {
  const mid = view.bodyOnScreen(id, 0.5);
  const top = view.bodyOnScreen(id, 1);
  const box = layer().getBoundingClientRect();
  const height = mid && top ? 2 * (mid.y - top.y) : box.height * 0.4;
  const len = height * (kind === 'glancing' ? 0.75 : kind === 'counter' ? 1.4 : 1.1);
  // Alternate the direction, so a flurry of hits reads as separate cuts.
  flip = !flip;
  const angle = (flip ? -32 : 212) + (Math.random() - 0.5) * 16;

  const el = document.createElement('div');
  el.className = `slash ${kind}`;
  el.innerHTML =
    '<svg viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="M2 30 Q96 -4 198 8 Q110 38 2 30Z"/></svg>';
  el.style.width = `${Math.round(len)}px`;
  el.style.setProperty('--a', `${angle.toFixed(1)}deg`);
  layer().append(el);
  cuts.push({ el, id, born: performance.now(), x: mid?.x ?? box.width / 2, y: mid?.y ?? box.height * 0.45, len });
}

export function renderSlash(view: View, now: number) {
  for (let i = cuts.length - 1; i >= 0; i--) {
    const c = cuts[i];
    const t = (now - c.born) / 1000 / SECONDS;
    if (t >= 1) {
      c.el.remove();
      cuts.splice(i, 1);
      continue;
    }
    const at = view.bodyOnScreen(c.id, 0.5);
    if (at) [c.x, c.y] = [at.x, at.y];
    // Draw the cut from one end, then let it thin out and fade.
    const drawn = Math.min(1, t / DRAW);
    const fade = t < DRAW ? 1 : 1 - (t - DRAW) / (1 - DRAW);
    c.el.style.clipPath = `inset(0 ${((1 - drawn) * 100).toFixed(1)}% 0 0)`;
    c.el.style.opacity = fade.toFixed(3);
    c.el.style.transform =
      `translate(${Math.round(c.x)}px, ${Math.round(c.y)}px) translate(-50%, -50%) ` +
      `rotate(var(--a)) scaleY(${(0.4 + 0.6 * fade).toFixed(3)})`;
  }
}
