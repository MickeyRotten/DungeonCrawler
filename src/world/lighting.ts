// Grid-baked lighting: how much light from a level's lights falls on a point, worked out once
// when a floor is built (the view stores it in the corners of the walls, floor and ceiling).
// Walls block light: a light only reaches a point it can see in a straight line. Light is
// worked out in linear colour (what the GPU mixes), from the sRGB colours in the level file.

import { isFloor, type Level, type Light } from './level';

export type RGB = [number, number, number];
type P3 = { x: number; y: number; z: number };

/** How high over its tile a light hangs (the ceiling is at 1). */
export const LIGHT_HEIGHT = 0.75;
/** How bright a light is right under it. */
const STRENGTH = 1.4;
/** Steps per tile when looking for a wall between a light and a point. */
const LOS_STEPS = 10;

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgbOne = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** A colour like #ffb060 as linear RGB, 0–1. */
export function linearColor(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [toLinear(((n >> 16) & 255) / 255), toLinear(((n >> 8) & 255) / 255), toLinear((n & 255) / 255)];
}

/** Linear RGB back to sRGB 0–255 (clamped), for drawing on a 2D canvas. */
export const toSrgb = (c: RGB): RGB => c.map((v) => Math.round(255 * toSrgbOne(Math.min(1, Math.max(0, v))))) as RGB;

/** True if nothing but floor lies on the straight line between two points of the map (seen from above). */
export function clearLine(level: Pick<Level, 'width' | 'height' | 'floor'>, ax: number, az: number, bx: number, bz: number): boolean {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) * LOS_STEPS);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!isFloor(level, Math.round(ax + (bx - ax) * t), Math.round(az + (bz - az) * t))) return false;
  }
  return true;
}

/** A level's lights, ready to shine: colours in linear RGB. */
export interface Lamp {
  x: number;
  z: number;
  radius: number;
  rgb: RGB;
}
export const lampsOf = (lights: Light[]): Lamp[] => lights.map((l) => ({ x: l.x, z: l.z, radius: l.radius, rgb: linearColor(l.color) }));

/**
 * The light from `lamps` on a point `p` of a surface that belongs to the floor tile `tile`
 * and faces `normal` (null: faces every way, like a sprite). Ambient light isn't included.
 * The line is checked from the light to a point a little in from `p` toward the tile's
 * middle, so a wall's edge doesn't block the light on its own face.
 */
export function lightAt(level: Pick<Level, 'width' | 'height' | 'floor'>, lamps: Lamp[], p: P3, tile: { x: number; z: number }, normal: P3 | null): RGB {
  const out: RGB = [0, 0, 0];
  const qx = p.x + (tile.x - p.x) * 0.06;
  const qz = p.z + (tile.z - p.z) * 0.06;
  for (const l of lamps) {
    const dx = l.x - p.x;
    const dy = LIGHT_HEIGHT - p.y;
    const dz = l.z - p.z;
    const d = Math.hypot(dx, dy, dz);
    if (d >= l.radius) continue;
    if (!clearLine(level, l.x, l.z, qx, qz)) continue;
    const fall = (1 - d / l.radius) ** 2;
    // Surfaces turned toward the light get more of it.
    const facing = normal && d > 0 ? 0.35 + 0.65 * Math.max(0, (normal.x * dx + normal.y * dy + normal.z * dz) / d) : 1;
    const k = STRENGTH * fall * facing;
    out[0] += l.rgb[0] * k;
    out[1] += l.rgb[1] * k;
    out[2] += l.rgb[2] * k;
  }
  return out;
}

/** The light on a floor tile at chest height, ambient included: how bright a sprite there is drawn. */
export function tileLight(level: Pick<Level, 'width' | 'height' | 'floor' | 'ambient'>, lamps: Lamp[], x: number, z: number): RGB {
  const c = lightAt(level, lamps, { x, y: 0.5, z }, { x, z }, null);
  return [c[0] + level.ambient, c[1] + level.ambient, c[2] + level.ambient];
}
