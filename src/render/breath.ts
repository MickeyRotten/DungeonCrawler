// Breathing: a soft warp of a sprite's picture around her chest, so it rises and falls.
// Her chest is one or more ovals ("areas"). As she breathes in, everything inside an oval
// grows evenly from its middle and lifts a little, spilling past the oval's edge; a ring
// around it, out to `reach` times its size, gives way (squeezed outward, not covered),
// and nothing beyond that ring moves. When she moves, the ovals' insides also jiggle: a
// springy wobble (Jiggle below) that shifts them the same soft way. Where ovals (or their
// rings) overlap, their pushes are averaged, not added, so an overlap never moves more
// than one oval would. How much of each is
// her fine-tuning (BREATH_TUNING in data.ts). The same math runs in the game's shader and
// in the editor's preview, so what you tune in the editor is what you see in the corridor.
// No three.js here: the editor uses it too.

import { BREATH_TUNING, type BreathArea, type BreathDef, type BreathTuning, type BreathTuningKey } from '../data/data';

/** The most areas a picture can have (the shader has room for this many). */
export const MAX_AREAS = 4;

/** Used when a picture has no breath setting of her own. */
export const DEFAULT_BREATH: BreathDef = { amount: 1, jiggle: 1, areas: [{ x: 0.5, y: 0.4, w: 0.15, h: 0.12 }] };

/** Her fine-tuning: her own values, and the defaults for the rest. */
export function tuningOf(def: BreathDef | undefined): BreathTuning {
  const out = {} as BreathTuning;
  for (const key of Object.keys(BREATH_TUNING) as BreathTuningKey[]) out[key] = def?.tuning?.[key] ?? BREATH_TUNING[key].def;
  return out;
}

/**
 * A character's jiggle: a damped spring. Kick it with a change of speed; step it every
 * frame; x and y are how far the ovals' insides are shifted now, in oval heights (x to
 * the right on screen, y down).
 */
export class Jiggle {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;

  /**
   * She changed speed by `side` tiles a second to the right on screen and `total` tiles a
   * second in all. Her chest lags behind: it swings the other way and bounces.
   */
  kick(side: number, total: number, strength: number, t: BreathTuning) {
    this.vx -= side * t.kick * strength;
    this.vy += total * t.kick * 0.6 * strength;
  }

  step(dt: number, t: BreathTuning) {
    const w = 2 * Math.PI * t.jiggleHz;
    const c = 2 * t.damping * w;
    const n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    const max = t.jiggleMax;
    for (let i = 0; i < n; i++) {
      this.vx += (-w * w * this.x - c * this.vx) * h;
      this.vy += (-w * w * this.y - c * this.vy) * h;
      this.x = Math.max(-max, Math.min(max, this.x + this.vx * h));
      this.y = Math.max(-max, Math.min(max, this.y + this.vy * h));
    }
  }
}

/** How far into a breath she is, 0 (out) to 1 (in), at time t seconds, offset by phase 0–1. */
export function breathAt(time: number, phase: number, t: BreathTuning): number {
  return 0.5 - 0.5 * Math.cos(2 * Math.PI * (time / t.period + phase));
}

/**
 * Where in the picture to read the colour for point (u, v), with u from left and v from
 * top (0–1). `aspect` is the picture's width over height; `b` is the breath times its
 * amount; `jx`, `jy` the jiggle (Jiggle's x and y).
 */
export function breathSource(u: number, v: number, areas: BreathArea[], aspect: number, t: BreathTuning, b: number, jx = 0, jy = 0): [number, number] {
  let du = 0;
  let dv = 0;
  let total = 0;
  for (const a of areas) {
    const qx = ((u - a.x) * aspect) / a.w;
    const qy = (v - a.y) / a.h;
    const r = Math.hypot(qx, qy);
    if (r >= t.reach) continue;
    // All of the oval moves fully; the ring round it eases from full to nothing.
    const s = Math.min(1, Math.max(0, (r - 1) / (t.reach - 1)));
    const w = 1 - s * s * (3 - 2 * s);
    total += w;
    du += (u - a.x) * t.swell * b * w;
    dv += (v - a.y) * t.swell * b * w - t.lift * a.h * b * w;
    du += ((jx * a.h) / aspect) * w;
    dv += jy * a.h * w;
  }
  // Each push is already weighted by its oval's hold on this point: where the holds add
  // up to more than one, share them out instead (a lone oval's hold is never more than one).
  const k = Math.max(1, total);
  return [u - du / k, v - dv / k];
}

/**
 * GLSL for the same warp, replacing three.js's `#include <map_fragment>`. Its uniforms
 * are BREATH_UNIFORMS: the areas (x, y, w, h), how many there are, the picture's aspect,
 * the breath times its amount, the jiggle, and her growth, lift and reach.
 */
export const BREATH_UNIFORMS = /* glsl */ `
uniform vec4 uAreas[${MAX_AREAS}];
uniform int uAreaCount;
uniform float uAspect;
uniform float uBreathAmt;
uniform vec2 uJiggle;
uniform vec3 uTune;
`;

export const BREATH_GLSL = /* glsl */ `
#ifdef USE_MAP
  vec2 bp = vec2(vMapUv.x, 1.0 - vMapUv.y);
  vec2 bdisp = vec2(0.0);
  float btotal = 0.0;
  for (int i = 0; i < ${MAX_AREAS}; i++) {
    if (i >= uAreaCount) break;
    vec4 a = uAreas[i];
    vec2 bq = vec2((bp.x - a.x) * uAspect / a.z, (bp.y - a.y) / a.w);
    float br = length(bq);
    if (br >= uTune.z) continue;
    float bw = 1.0 - smoothstep(1.0, uTune.z, br);
    btotal += bw;
    bdisp += (bp - a.xy) * uTune.x * uBreathAmt * bw;
    bdisp.y -= uTune.y * a.w * uBreathAmt * bw;
    bdisp += vec2(uJiggle.x / uAspect, uJiggle.y) * a.w * bw;
  }
  vec2 bs = bp - bdisp / max(1.0, btotal);
  vec4 sampledDiffuseColor = texture2D(map, vec2(bs.x, 1.0 - bs.y));
  if (bs.x < 0.0 || bs.x > 1.0 || bs.y < 0.0 || bs.y > 1.0) sampledDiffuseColor.a = 0.0;
  diffuseColor *= sampledDiffuseColor;
#endif
`;
