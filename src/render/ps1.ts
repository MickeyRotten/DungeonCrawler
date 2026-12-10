// The PS1's way of drawing 3D, part of the retro look (brought over from unhomely's
// src/core/ps1.js). The PS1 could only place the corners of shapes on a coarse grid of whole
// pixels, so when the camera moved, corners hopped from point to point instead of gliding:
// the world wobbles. And it laid textures across each triangle "affinely": straight across
// the screen, ignoring depth, so textures bend and swim along big surfaces seen at an angle
// (which is why PS1 games, and this one's walls, are built from many small pieces).
// ps1(material) makes a three.js material do both. How much comes from the uniforms in
// `snapping`, shared by every such material, so the retro switch changes them all at once.

import * as THREE from 'three';

export const snapping = {
  /** 0 = smooth, 1 = every corner on the grid. */
  uSnap: { value: 0 },
  /** The grid, in points across and down. */
  uSnapGrid: { value: new THREE.Vector2(320, 240) },
  /** 0 = textures laid on correctly, 1 = the PS1's swimming textures. */
  uAffine: { value: 0 },
};

const SNAP = /* glsl */ `
#include <project_vertex>
// Onto the grid. Corners behind or right next to the eye are left alone: snapping them would
// make whole shapes leap about.
if (uSnap > 0.0 && gl_Position.w > 0.3) {
  vec2 cells = uSnapGrid * 0.5;
  vec2 at = gl_Position.xy / gl_Position.w;
  gl_Position.xy = mix(at, floor(at * cells + 0.5) / cells, uSnap) * gl_Position.w;
}
// The texture position, times depth: blended across the triangle and divided back in the
// fragment shader, the depth cancels out and the texture is laid on flat, as on the PS1.
#ifdef USE_MAP
  vAffineUv = vec3(vMapUv * gl_Position.w, gl_Position.w);
#endif`;

const AFFINE_MAP = /* glsl */ `
#ifdef USE_MAP
  diffuseColor *= texture2D(map, mix(vMapUv, vAffineUv.xy / vAffineUv.z, uAffine));
#endif`;

/**
 * Makes this material's corners snap to the grid and, with `affine`, its texture swim.
 * Call it after the material's own onBeforeCompile is set: it runs that first.
 */
export function ps1<M extends THREE.Material>(material: M, affine = true): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, snapping);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float uSnap;\nuniform vec2 uSnapGrid;\nvarying vec3 vAffineUv;\nvoid main() {')
      .replace('#include <project_vertex>', SNAP);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform float uAffine;\nvarying vec3 vAffineUv;\nvoid main() {');
    if (affine) shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', AFFINE_MAP);
  };
  material.customProgramCacheKey = () => `ps1${affine ? '-affine' : ''}:${key.call(material)}`;
  return material;
}
