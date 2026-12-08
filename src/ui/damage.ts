// Damage numbers that float up from an enemy's head when she is hit, so the player can tell
// a good hit from a poor one at a glance:
//   glancing (hit her guard)  small and grey
//   clean (she was stunned)   white, normal size
//   counter (after a block)   white, big
// Each number sits on the enemy's body, follows her while it rises a little, and stays where
// she was if she runs off.
// Movement is driven here, frame by frame, so it also shows with "reduce motion" on.

import type { View } from '../render/view';

export type HitKind = 'glancing' | 'clean' | 'counter';

const RISE_PX = 28;
/** Where on the enemy the number starts: a share of her height (0 feet, 1 head top). */
const ON_BODY = 0.6;
const SECONDS = 0.9;

interface Num {
  el: HTMLDivElement;
  id: number;
  born: number;
  /** Last place the enemy's body was seen on screen. */
  x: number;
  y: number;
  /** A little sideways offset, so quick hits don't stack on top of each other. */
  dx: number;
}

const nums: Num[] = [];
const layer = () => document.getElementById('dmgs')!;

export function damageNumber(view: View, id: number, damage: number, kind: HitKind) {
  const head = view.bodyOnScreen(id, ON_BODY);
  const box = layer().getBoundingClientRect();
  const el = document.createElement('div');
  el.className = `dmg ${kind}`;
  el.textContent = kind === 'counter' ? `${damage}!` : String(damage);
  layer().append(el);
  nums.push({
    el,
    id,
    born: performance.now(),
    x: head?.x ?? box.width / 2,
    y: head?.y ?? box.height * 0.35,
    dx: (Math.random() - 0.5) * 36,
  });
}

export function renderDamage(view: View, now: number) {
  for (let i = nums.length - 1; i >= 0; i--) {
    const n = nums[i];
    const t = (now - n.born) / 1000 / SECONDS;
    if (t >= 1) {
      n.el.remove();
      nums.splice(i, 1);
      continue;
    }
    const at = view.bodyOnScreen(n.id, ON_BODY);
    if (at) [n.x, n.y] = [at.x, at.y];
    // Pop in, rise, then fade over the last third.
    const scale = t < 0.12 ? 0.6 + (t / 0.12) * 0.55 : t < 0.22 ? 1.15 - ((t - 0.12) / 0.1) * 0.15 : 1;
    const y = n.y - RISE_PX * Math.sqrt(t);
    n.el.style.opacity = String(t < 0.66 ? 1 : 1 - (t - 0.66) / 0.34);
    n.el.style.transform = `translate(${Math.round(n.x + n.dx)}px, ${Math.round(y)}px) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
  }
}
