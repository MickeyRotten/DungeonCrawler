import { describe, expect, it } from 'vitest';
import { breathSource, tuningOf } from '../src/render/breath';

const t = tuningOf(undefined);
const left = { x: 0.45, y: 0.4, w: 0.07, h: 0.07 };
const right = { x: 0.55, y: 0.4, w: 0.07, h: 0.07 };
/** How far the picture at (u, v) is moved, at full breath and with a jiggle of (jx, jy). */
const shift = (areas: (typeof left)[], u: number, v: number, jx = 0, jy = 0) => {
  const [su, sv] = breathSource(u, v, areas, 1, t, 1, jx, jy);
  return [u - su, v - sv];
};

describe('breathing', () => {
  it('leaves everything beyond an oval’s reach alone', () => {
    expect(shift([left], 0.9, 0.9)).toEqual([0, 0]);
  });

  it('moves an oval the same whether or not another oval is far away', () => {
    const far = { x: 0.9, y: 0.9, w: 0.05, h: 0.05 };
    expect(shift([left, far], 0.45, 0.4)).toEqual(shift([left], 0.45, 0.4));
  });

  it('does not stack where ovals overlap: no point moves more than one oval would', () => {
    const most = Math.abs(shift([left], 0.45, 0.4, 0, 0.2)[1]);
    for (let u = 0.35; u <= 0.65; u += 0.01) {
      expect(Math.abs(shift([left, right], u, 0.4, 0, 0.2)[1])).toBeLessThanOrEqual(most + 1e-9);
    }
  });
});
