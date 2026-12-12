// The 3D view: first-person stone corridors with paper-doll sprites.
// It reads the game state and never changes it.
// With the retro look on (setRetro), the 3D is drawn the PS1's way (ps1.ts) on a small
// "virtual screen", which a simulated CRT (crt/) then turns into what reaches the real screen.

import * as THREE from 'three';
import { SPRITES } from '../game/content';
import { TILESET_DATA, TILE_SLOTS, defaultTileset, type TileSlot } from '../data/data';
import { cellUV } from './atlas';
import { BREATH_GLSL, BREATH_UNIFORMS, Jiggle, MAX_AREAS, breathAt, tuningOf } from './breath';
import type { BreathTuning } from '../data/data';
import { DX, DZ, type Dir, type Entity, type Level, isFloor, stairsWay } from '../world/level';
import { lampsOf, lightAt, tileLight, type Lamp, type RGB } from '../world/lighting';
import { Crt } from './crt/crt';
import { PICTURE_HEIGHT, PS1 } from './crt/settings';
import { ps1, snapping } from './ps1';

const EYE = 0.5;
const FOV = 72;
const FOG_NEAR = 0.5;
const FOG_FAR = 5.2;
/**
 * On a dark level the fog depends on light: unlit places fade to black `visibility` tiles
 * away (see Level), lit ones only this far, so a lit room shows down a dark corridor.
 */
const LIT_FOG_FAR = 13;
/** Light (beyond the ambient) at which a place counts as fully lit for the fog. */
const LIT_FULL = 0.35;
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** The player's torch on a dark level: its colour (linear) and reach in tiles. Lit levels have none. */
const TORCH = new THREE.Color('#ffd8a8');
const TORCH_RADIUS = 3.2;
const TORCH_STRENGTH = 0.9;

/**
 * The world's material reads its light from the vertex colours (baked from the level's
 * lights and ambient, see buildWorld) and adds the player's torch, by distance from the eye.
 */
const WORLD_VERTEX = /* glsl */ `
#include <begin_vertex>
vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`;
const WORLD_FRAGMENT = /* glsl */ `
float litAmount = 1.0;
#ifdef USE_COLOR
  float torchFall = clamp(1.0 - distance(vWorld, cameraPosition) / uTorchRadius, 0.0, 1.0);
  vec3 torchLight = uTorch * torchFall * torchFall;
  diffuseColor.rgb *= min(vColor.rgb + torchLight, vec3(1.6));
  vec3 extraLight = max(vColor.rgb - uAmbient, 0.0) + torchLight;
  litAmount = clamp(max(extraLight.r, max(extraLight.g, extraLight.b)) / ${LIT_FULL.toFixed(3)}, 0.0, 1.0);
#endif`;
/** The fog, reaching black at uDarkFar where unlit and at fogFar where fully lit. */
const WORLD_FOG = /* glsl */ `
#ifdef USE_FOG
  float fogFactor = smoothstep(fogNear, mix(uDarkFar, fogFar, litAmount), vFogDepth);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
#endif`;
/** Stairs up: this many steps across the tile, each this high, so the top ones go past the ceiling. */
const STEPS = 6;
const STEP_RISE = 1.3 / STEPS;
/**
 * Faces are built from pieces at most this big (in tiles), so the PS1's swimming textures
 * (see ps1.ts) bend gently instead of tearing across a whole wall.
 */
const PIECE = 0.25;

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

interface SpriteData {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  kind: keyof typeof SPRITES;
  bx: number;
  bz: number;
  shake: number;
  lunge: { t: number; dx: number; dz: number } | null;
  /**
   * Her breathing shader's values (see BREATH_UNIFORMS), where in the breath she starts,
   * her jiggle, and where she was and how fast she went last frame (to feel her speed change).
   */
  breath: {
    u: Record<string, { value: unknown }>;
    phase: number;
    tune: BreathTuning;
    jiggle: Jiggle;
    last: { x: number; z: number; vx: number; vz: number } | null;
  } | null;
}

interface CamAnim {
  t: number;
  dur: number;
  from: { x: number; z: number; yaw: number };
  to: { x: number; z: number; yaw: number };
  bonk?: { d: Dir; amt: number };
}

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 100);
  private world = new THREE.Group();
  private sprites = new Map<number, SpriteData>();
  private aspects = new Map<string, number>();
  private spriteTex = new Map<string, THREE.Texture>();
  private loader = new THREE.TextureLoader();
  /** One material per tileset atlas, made when a floor first needs it. */
  private atlases = new Map<string, THREE.MeshBasicMaterial>();
  /** The torch's values, shared by every world material. */
  private torch = {
    uTorch: { value: new THREE.Color(0, 0, 0) },
    uTorchRadius: { value: TORCH_RADIUS },
    uAmbient: { value: 1 },
    uDarkFar: { value: FOG_FAR },
  };
  /** How bright each floor tile is at chest height (key "x,z"), ambient in, torch not: for sprites. */
  private tileLights = new Map<string, RGB>();
  private ambient = 1;
  private anim: CamAnim | null = null;
  /** Every sprite is drawn this many times her size (bigger in a fight). */
  private spriteScale = 1;
  /** While set, every other sprite is dimmed: the one being aimed at. */
  private highlighted: number | null = null;
  private pose = { x: 0, z: 0, yaw: 0 };
  /** How far the camera looks down, in radians (0: straight ahead, as in the corridors). */
  pitch = 0;
  /** The CRT the retro look is shown through, and the virtual screen the 3D is drawn on for it. */
  readonly crt: Crt;
  private picture: THREE.WebGLRenderTarget;
  private retroOn = false;

  constructor(canvas: HTMLCanvasElement, container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    // Linear light at half-float precision, so dark corridors don't band before the tube.
    this.picture = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true });
    this.picture.texture.generateMipmaps = false;
    this.crt = new Crt(this.renderer);
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = new THREE.Fog(0x000000, FOG_NEAR, FOG_FAR);

    const loader = this.loader;
    for (const [kind, def] of Object.entries(SPRITES)) {
      const t = loader.load(def.img, (tex) => {
        const img = tex.image as HTMLImageElement;
        this.aspects.set(kind, img.width / img.height);
        this.sizeSprites();
      });
      t.colorSpace = THREE.SRGBColorSpace;
      this.spriteTex.set(kind, t);
    }

    this.scene.add(this.world);

    const resize = () => {
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      // The virtual screen: always PICTURE_HEIGHT tall, as wide as the view's shape needs.
      const pw = Math.max(1, Math.round(PICTURE_HEIGHT * (w / h)));
      this.picture.setSize(pw, PICTURE_HEIGHT);
      this.crt.setSize(pw, PICTURE_HEIGHT);
      snapping.uSnapGrid.value.set(Math.round(PS1.snapGrid * (w / h)), PS1.snapGrid);
    };
    new ResizeObserver(resize).observe(container);
    resize();
  }

  /**
   * Where an enemy's head is on screen, in CSS pixels of the view, or null when it is
   * behind the camera or off screen.
   */
  headOnScreen(id: number): { x: number; y: number } | null {
    const s = this.sprites.get(id);
    return s ? this.onScreen(s, this.heightOf(s.kind) + 0.06) : null;
  }

  /** Where a point on an enemy is on screen, as a share of her height (0 feet, 1 head top). */
  bodyOnScreen(id: number, share: number): { x: number; y: number } | null {
    const s = this.sprites.get(id);
    return s ? this.onScreen(s, this.heightOf(s.kind) * share) : null;
  }

  private onScreen(s: SpriteData, y: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(s.mesh.position.x, y, s.mesh.position.z).project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 0.92 || Math.abs(v.y) > 0.95) return null;
    const el = this.renderer.domElement;
    // Through the tube, the picture bulges: find where this point shows on the glass.
    const [u, w] = this.retroOn ? this.crt.unwarp((v.x + 1) / 2, (1 - v.y) / 2) : [(v.x + 1) / 2, (1 - v.y) / 2];
    return { x: u * el.clientWidth, y: w * el.clientHeight };
  }

  get busy(): boolean {
    return this.anim !== null;
  }

  // ---------- building ----------

  /** The material for a tileset's atlas. */
  private atlas(path: string): THREE.MeshBasicMaterial {
    let m = this.atlases.get(path);
    if (!m) {
      const t = this.loader.load(path);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      m = new THREE.MeshBasicMaterial({ map: t, vertexColors: true });
      const torch = this.torch;
      m.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, torch);
        shader.vertexShader = shader.vertexShader
          .replace('void main() {', 'varying vec3 vWorld;\nvoid main() {')
          .replace('#include <begin_vertex>', WORLD_VERTEX);
        shader.fragmentShader = shader.fragmentShader
          .replace('void main() {', 'varying vec3 vWorld;\nuniform vec3 uTorch;\nuniform float uTorchRadius;\nuniform float uAmbient;\nuniform float uDarkFar;\nvoid main() {')
          .replace('#include <color_fragment>', WORLD_FRAGMENT)
          .replace('#include <fog_fragment>', WORLD_FOG);
      };
      m.customProgramCacheKey = () => 'lit-world';
      ps1(m);
      this.filterAtlas(t, false);
      this.atlases.set(path, m);
    }
    return m;
  }

  /**
   * Build the walls, floor and ceiling of a level as one mesh, every face cut from the
   * level's tileset atlas, so the whole floor is drawn in one go. Only wall sides that face
   * floor are made: the rest can never be seen. Stairs down are a picture on their floor
   * tile; stairs up are steps filling their tile, rising into a dark hole in the ceiling.
   * Every corner gets its light (the level's ambient and lights, walls blocking) as its colour.
   */
  buildWorld(level: Level, entities: Entity[]) {
    for (const m of this.world.children) (m as THREE.Mesh).geometry.dispose();
    this.world.clear();
    const set = TILESET_DATA[level.tileset] ?? TILESET_DATA[defaultTileset()];
    const lamps = lampsOf(level.lights);
    this.lightLevel(level, lamps);
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    type P = [number, number, number];
    /** The tile the faces being made belong to, for their light. */
    let tile = { x: 0, z: 0 };
    /**
     * A square from four corners as seen from its front (bottom left, bottom right, top
     * right, top left), facing `normal` (null: lit as if it faced the light).
     */
    const quad = (c: [P, P, P, P], slot: TileSlot, s0: number, s1: number, t0: number, t1: number, normal: P | null = null) => {
      const r = cellUV(TILE_SLOTS.length, TILE_SLOTS.findIndex((k) => k.key === slot));
      const u = (s: number) => r.u0 + (r.u1 - r.u0) * s;
      const v = (t: number) => r.v0 + (r.v1 - r.v0) * t;
      const uvs = [[u(s0), v(t0)], [u(s1), v(t0)], [u(s1), v(t1)], [u(s0), v(t1)]];
      const n = normal && { x: normal[0], y: normal[1], z: normal[2] };
      const lights = c.map(([x, y, z]) => {
        const l = lamps.length ? lightAt(level, lamps, { x, y, z }, tile, n) : [0, 0, 0];
        return [l[0] + level.ambient, l[1] + level.ambient, l[2] + level.ambient];
      });
      // Cut into pieces no bigger than PIECE each way; every piece's corners take their place,
      // picture and light from the four corners, blended.
      const len = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      const ns = Math.max(1, Math.ceil(Math.max(len(c[0], c[1]), len(c[3], c[2])) / PIECE - 1e-6));
      const nt = Math.max(1, Math.ceil(Math.max(len(c[0], c[3]), len(c[1], c[2])) / PIECE - 1e-6));
      const mix = (q: number[][], a: number, b: number) =>
        q[0].map((_, k) => (q[0][k] * (1 - a) + q[1][k] * a) * (1 - b) + (q[3][k] * (1 - a) + q[2][k] * a) * b);
      const corner = (a: number, b: number) => ({ p: mix(c, a, b), t: mix(uvs, a, b), l: mix(lights, a, b) });
      for (let j = 0; j < nt; j++) {
        for (let i = 0; i < ns; i++) {
          const k = [corner(i / ns, j / nt), corner((i + 1) / ns, j / nt), corner((i + 1) / ns, (j + 1) / nt), corner(i / ns, (j + 1) / nt)];
          for (const q of [0, 1, 2, 0, 2, 3]) {
            pos.push(...k[q].p);
            uv.push(...k[q].t);
            col.push(...k[q].l);
          }
        }
      }
    };
    const stairsOn = (x: number, z: number) => entities.find((e) => e.x === x && e.z === z && (e.kind === 'stairs' || e.kind === 'upstairs'))?.kind;
    for (let z = 0; z < level.height; z++) {
      for (let x = 0; x < level.width; x++) {
        if (!isFloor(level, x, z)) continue;
        tile = { x, z };
        const [l, r, n, s] = [x - 0.5, x + 0.5, z - 0.5, z + 0.5];
        const stairs = stairsOn(x, z);
        if (stairs) {
          // A point on the tile: `a` from the near edge (0) to the far edge (1) the way the
          // stairs go, `b` across from left (-0.5) to right (0.5), at height y.
          const way = stairsWay(level, x, z);
          const fx = DX[way];
          const fz = DZ[way];
          const rx = DX[(way + 1) % 4];
          const rz = DZ[(way + 1) % 4];
          const at = (a: number, b: number, y: number): P => [x + fx * (a - 0.5) + rx * b, y, z + fz * (a - 0.5) + rz * b];
          if (stairs === 'stairs') {
            quad([at(0, -0.5, 0), at(0, 0.5, 0), at(1, 0.5, 0), at(1, -0.5, 0)], 'stairsDown', 0, 1, 0, 1);
          } else {
            const side = (dir: number) => isFloor(level, x + DX[dir % 4], z + DZ[dir % 4]);
            for (let k = 0; k < STEPS; k++) {
              const a0 = k / STEPS;
              const a1 = (k + 1) / STEPS;
              const y0 = k * STEP_RISE;
              const y1 = y0 + STEP_RISE;
              quad([at(a0, -0.5, y0), at(a0, 0.5, y0), at(a0, 0.5, y1), at(a0, -0.5, y1)], 'steps', 0, 1, a0, a1); // front
              quad([at(a0, -0.5, y1), at(a0, 0.5, y1), at(a1, 0.5, y1), at(a1, -0.5, y1)], 'steps', 0, 1, a0, a1); // top
              // The sides, where the stairs aren't against a wall (up to the ceiling).
              const h = Math.min(y1, 1);
              if (side(way + 3)) quad([at(a1, -0.5, 0), at(a0, -0.5, 0), at(a0, -0.5, h), at(a1, -0.5, h)], 'steps', a1, a0, 0, h);
              if (side(way + 1)) quad([at(a0, 0.5, 0), at(a1, 0.5, 0), at(a1, 0.5, h), at(a0, 0.5, h)], 'steps', a0, a1, 0, h);
            }
            // The back, if there is floor behind the stairs.
            if (side(way)) quad([at(1, 0.5, 0), at(1, -0.5, 0), at(1, -0.5, 1), at(1, 0.5, 1)], 'wall', 0, 1, 0, 1);
          }
        } else {
          quad([[l, 0, s], [r, 0, s], [r, 0, n], [l, 0, n]], 'floor', 0, 1, 0, 1, [0, 1, 0]);
        }
        // No ceiling over stairs up: they climb into the dark.
        if (stairs !== 'upstairs') quad([[r, 1, s], [l, 1, s], [l, 1, n], [r, 1, n]], 'ceiling', 0, 1, 0, 1, [0, -1, 0]);
        for (let d = 0; d < 4; d++) {
          if (isFloor(level, x + DX[d], z + DZ[d])) continue;
          // The wall side seen from this tile, looking its way: "right" is the next way round.
          const cx = x + DX[d] / 2;
          const cz = z + DZ[d] / 2;
          const rx = DX[(d + 1) % 4] / 2;
          const rz = DZ[(d + 1) % 4] / 2;
          quad([[cx - rx, 0, cz - rz], [cx + rx, 0, cz + rz], [cx + rx, 1, cz + rz], [cx - rx, 1, cz - rz]], 'wall', 0, 1, 0, 1, [-DX[d], 0, -DZ[d]]);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.world.add(new THREE.Mesh(geo, this.atlas(set.atlas)));
  }

  /** The level's darkness: the torch, the fog, and the light on each tile for sprites. */
  private lightLevel(level: Level, lamps: Lamp[]) {
    this.ambient = level.ambient;
    const dark = level.ambient < 1;
    this.torch.uTorch.value.copy(TORCH).multiplyScalar(dark ? TORCH_STRENGTH : 0);
    const fog = this.scene.fog as THREE.Fog;
    fog.far = dark ? LIT_FOG_FAR : FOG_FAR;
    this.torch.uAmbient.value = level.ambient;
    this.torch.uDarkFar.value = dark ? Math.max(FOG_NEAR + 0.5, level.visibility) : FOG_FAR;
    this.tileLights.clear();
    if (!lamps.length) return;
    for (let z = 0; z < level.height; z++) {
      for (let x = 0; x < level.width; x++) if (isFloor(level, x, z)) this.tileLights.set(`${x},${z}`, tileLight(level, lamps, x, z));
    }
  }

  /**
   * The light on a sprite standing at (x, z), the torch included, and faded by the fog as
   * the world is (sprites draw no fog of their own: it would not know how lit they are).
   */
  private spriteLight(x: number, z: number): RGB {
    const a = this.ambient;
    const l = this.tileLights.get(`${Math.round(x)},${Math.round(z)}`) ?? [a, a, a];
    const t = this.torch.uTorch.value;
    const dist = Math.hypot(x - this.camera.position.x, z - this.camera.position.z);
    const fall = Math.max(0, 1 - dist / TORCH_RADIUS) ** 2;
    const c: RGB = [l[0] + t.r * fall, l[1] + t.g * fall, l[2] + t.b * fall];
    const lit = Math.min(1, Math.max(0, ...c.map((v) => v - a)) / LIT_FULL);
    const fog = this.scene.fog as THREE.Fog;
    const see = 1 - smoothstep(fog.near, this.torch.uDarkFar.value + (fog.far - this.torch.uDarkFar.value) * lit, dist);
    return [Math.min(1.6, c[0]) * see, Math.min(1.6, c[1]) * see, Math.min(1.6, c[2]) * see];
  }

  // ---------- sprites ----------

  syncSprites(entities: Entity[]) {
    const live = new Set<number>();
    for (const e of entities) {
      const kind = e.kind as keyof typeof SPRITES;
      const tex = this.spriteTex.get(kind);
      if (!tex) continue;
      live.add(e.id);
      if (this.sprites.has(e.id)) continue;
      const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.45, fog: false });
      const def = SPRITES[kind]!.breath;
      let breath: SpriteData['breath'] = null;
      if (def && (def.amount > 0 || def.jiggle > 0) && def.areas.length) {
        const areas = def.areas.slice(0, MAX_AREAS);
        const tune = tuningOf(def);
        // Each one starts at her own point in the breath, so they don't breathe in step.
        breath = {
          u: {
            uAreas: { value: Array.from({ length: MAX_AREAS }, (_, i) => (areas[i] ? new THREE.Vector4(areas[i].x, areas[i].y, areas[i].w, areas[i].h) : new THREE.Vector4())) },
            uAreaCount: { value: areas.length },
            uAspect: { value: 1 },
            uBreathAmt: { value: 0 },
            uJiggle: { value: new THREE.Vector2() },
            uTune: { value: new THREE.Vector3(tune.swell, tune.lift, tune.reach) },
          },
          phase: Math.random(),
          tune,
          jiggle: new Jiggle(),
          last: null,
        };
        const u = breath.u;
        material.onBeforeCompile = (shader) => {
          Object.assign(shader.uniforms, u);
          shader.fragmentShader = shader.fragmentShader
            .replace('void main() {', `${BREATH_UNIFORMS}\nvoid main() {`)
            .replace('#include <map_fragment>', BREATH_GLSL);
        };
        material.customProgramCacheKey = () => 'breath';
      }
      // Sprites wobble with the world, but keep their pictures steady (no swimming).
      ps1(material, false);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
      this.scene.add(mesh);
      this.sprites.set(e.id, { mesh, kind, bx: e.x, bz: e.z, shake: 0, lunge: null, breath });
    }
    for (const [id, s] of this.sprites) {
      if (!live.has(id)) {
        this.scene.remove(s.mesh);
        this.sprites.delete(id);
      }
    }
    this.sizeSprites();
  }

  private sizeSprites() {
    for (const s of this.sprites.values()) {
      const h = this.heightOf(s.kind);
      const a = this.aspects.get(s.kind) ?? 1;
      s.mesh.scale.set(h * a, h, 1);
      if (s.breath) s.breath.u.uAspect.value = a;
    }
  }

  clearSprites() {
    for (const s of this.sprites.values()) this.scene.remove(s.mesh);
    this.sprites.clear();
  }

  /** How tall a sprite stands, in tiles, as drawn now. */
  private heightOf(kind: string): number {
    return SPRITES[kind]!.height * this.spriteScale;
  }

  /** Draw every sprite `k` times her size (1 on the map). */
  setSpriteScale(k: number) {
    this.spriteScale = k;
    this.sizeSprites();
  }

  /** Dim every sprite but this one (null: none dimmed). */
  highlight(id: number | null) {
    this.highlighted = id;
  }

  /** How bright a sprite is drawn now: the one aimed at pulses brighter, the rest dim. */
  private lit(id: number, now: number): number {
    if (this.highlighted === null) return 1;
    return this.highlighted === id ? 1.15 + 0.2 * Math.sin(now / 160) : 0.25;
  }

  /** The sprite under a point of the view (CSS pixels from its top left), if any. */
  spriteAt(x: number, y: number): number | null {
    const el = this.renderer.domElement;
    const ray = new THREE.Raycaster();
    // Through the tube, a point on the glass shows a slightly different point of the picture.
    const [u, v] = this.retroOn ? this.crt.warp(x / el.clientWidth, y / el.clientHeight) : [x / el.clientWidth, y / el.clientHeight];
    ray.setFromCamera(new THREE.Vector2(u * 2 - 1, 1 - v * 2), this.camera);
    const hits = ray.intersectObjects([...this.sprites.values()].map((s) => s.mesh));
    if (!hits.length) return null;
    for (const [id, s] of this.sprites) if (s.mesh === hits[0].object) return id;
    return null;
  }

  /** Flash and shake a sprite that was hit; strength 0–1 (a parry is a small one). */
  strike(id: number, strength = 1) {
    const s = this.sprites.get(id);
    if (!s) return;
    s.shake = strength;
    // A blow jolts her: her chest bounces, a little to one side or the other.
    const j = SPRITES[s.kind]!.breath?.jiggle ?? 0;
    if (s.breath && j > 0) s.breath.jiggle.kick((Math.random() - 0.5) * 6 * strength, 6 * strength, j, s.breath.tune);
  }

  lunge(id: number, dx: number, dz: number) {
    const s = this.sprites.get(id);
    if (s) s.lunge = { t: 0, dx, dz };
  }

  /** Her breath and jiggle this frame, now that she stands at (x, z). */
  private breathe(s: SpriteData, x: number, z: number, dt: number, now: number) {
    const b = s.breath!;
    const def = SPRITES[s.kind]!.breath!;
    b.u.uBreathAmt.value = breathAt(now / 1000, b.phase, b.tune) * def.amount;
    if (dt <= 0) return;
    const vx = b.last ? (x - b.last.x) / dt : 0;
    const vz = b.last ? (z - b.last.z) / dt : 0;
    if (b.last && def.jiggle > 0) {
      const dvx = vx - b.last.vx;
      const dvz = vz - b.last.vz;
      // The camera's right, so a step to her side sways her chest across the screen.
      const side = dvx * Math.cos(this.pose.yaw) - dvz * Math.sin(this.pose.yaw);
      b.jiggle.kick(side, Math.hypot(dvx, dvz), def.jiggle, b.tune);
    }
    b.last = { x, z, vx, vz };
    b.jiggle.step(dt, b.tune);
    (b.u.uJiggle.value as THREE.Vector2).set(b.jiggle.x, b.jiggle.y);
  }

  // ---------- camera ----------

  /** Jump the camera to a pose with no animation. */
  snap(x: number, z: number, yaw: number) {
    this.anim = null;
    this.pose = { x, z, yaw };
  }

  /** Animate the camera to a pose, optionally with a bump toward direction d. */
  moveTo(x: number, z: number, yaw: number, ms: number, bonk?: { d: Dir; amt: number }) {
    this.anim = { t: 0, dur: ms / 1000, from: { ...this.pose }, to: { x, z, yaw }, bonk };
  }

  // ---------- frame ----------

  /** Draw a frame, with `entities` (the map's, or the enemies in a fight) where they stand. */
  frame(dt: number, now: number, entities: Entity[]) {
    if (this.anim) {
      const a = this.anim;
      a.t += dt;
      const u = Math.min(1, a.t / a.dur);
      const e = ease(u);
      this.pose = {
        x: a.from.x + (a.to.x - a.from.x) * e,
        z: a.from.z + (a.to.z - a.from.z) * e,
        yaw: a.from.yaw + (a.to.yaw - a.from.yaw) * e,
      };
      if (a.bonk) {
        const b = Math.sin(u * Math.PI) * a.bonk.amt;
        this.pose.x += DX[a.bonk.d] * b;
        this.pose.z += DZ[a.bonk.d] * b;
      }
      if (u >= 1) {
        this.anim = null;
        this.pose = { ...a.to };
      }
    }
    this.camera.position.set(this.pose.x, EYE, this.pose.z);
    this.camera.rotation.set(-this.pitch, this.pose.yaw, 0, 'YXZ');

    for (const e of entities) {
      const s = this.sprites.get(e.id);
      if (!s) continue;
      const k = Math.min(1, dt * 14);
      s.bx += (e.x - s.bx) * k;
      s.bz += (e.z - s.bz) * k;
      let ox = 0;
      let oz = 0;
      if (s.lunge) {
        s.lunge.t += dt;
        const q = s.lunge.t / 0.26;
        if (q >= 1) s.lunge = null;
        else {
          const b = Math.sin(q * Math.PI) * 0.42;
          ox = s.lunge.dx * b;
          oz = s.lunge.dz * b;
        }
      }
      const h = this.heightOf(s.kind);
      if (s.breath) this.breathe(s, s.bx + ox, s.bz + oz, dt, now);
      s.mesh.rotation.set(0, this.pose.yaw, 0);
      s.mesh.position.set(s.bx + ox, h / 2, s.bz + oz);
      const bright = this.lit(e.id, now);
      if (s.shake > 0) {
        s.shake = Math.max(0, s.shake - dt * 5);
        s.mesh.position.x += Math.sin(now / 18) * 0.025 * s.shake;
      }
      const [lr, lg, lb] = this.spriteLight(s.mesh.position.x, s.mesh.position.z);
      // A hit flashes her white even in the dark.
      s.mesh.material.color.setRGB(lr * bright + s.shake, lg * bright + s.shake, lb * bright + s.shake);
    }

    if (!this.retroOn) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.crt.update(dt);
    this.renderer.setRenderTarget(this.picture);
    this.renderer.render(this.scene, this.camera);
    this.crt.render(this.picture.texture);
  }

  // ---------- the retro look ----------

  get retro(): boolean {
    return this.retroOn;
  }

  /** Switch the retro look (the PS1's 3D, shown through a CRT) on or off. */
  setRetro(on: boolean) {
    this.retroOn = on;
    snapping.uSnap.value = on ? PS1.snap : 0;
    snapping.uAffine.value = on ? PS1.affine : 0;
    for (const m of this.atlases.values()) this.filterAtlas(m.map!);
    if (on) this.crt.clear();
  }

  /** An atlas's texels: hard squares with the retro look on (as on the PS1), smooth with it off. */
  private filterAtlas(t: THREE.Texture, upload = true) {
    const hard = this.retroOn;
    const mag = hard ? THREE.NearestFilter : THREE.LinearFilter;
    const min = hard ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
    if (t.magFilter === mag && t.minFilter === min) return;
    t.magFilter = mag;
    t.minFilter = min;
    t.generateMipmaps = !hard;
    if (upload) t.needsUpdate = true;
  }
}
