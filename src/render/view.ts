// The 3D view: first-person stone corridors with paper-doll sprites.
// It reads the game state and never changes it.

import * as THREE from 'three';
import { SPRITES } from '../game/content';
import { TILESET_DATA, TILE_SLOTS, defaultTileset, type TileSlot } from '../data/data';
import { cellUV } from './atlas';
import type { GameState } from '../game/game';
import { DX, DZ, type Dir, type Entity, type Level, isFloor } from '../world/level';

const EYE = 0.5;
const FOV = 72;
const FOG_NEAR = 0.5;
const FOG_FAR = 5.2;
/** Floor and ceiling textures repeat once every this many tiles. */
const TEXTURE_TILES = 3;

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

interface SpriteData {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  kind: keyof typeof SPRITES;
  bx: number;
  bz: number;
  shake: number;
  lunge: { t: number; dx: number; dz: number } | null;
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
  /** Every staircase on the floor; rebuilt with the floor. */
  private stairs = new THREE.Group();
  private stairsGeo = new THREE.PlaneGeometry(0.9, 0.9);
  private stairsDown = new THREE.MeshBasicMaterial({ map: canvasTexture(64, (g, s) => drawStairs(g, s, false)) });
  private stairsUp = new THREE.MeshBasicMaterial({ map: canvasTexture(64, (g, s) => drawStairs(g, s, true)) });
  private sprites = new Map<number, SpriteData>();
  private aspects = new Map<string, number>();
  private spriteTex = new Map<string, THREE.Texture>();
  private loader = new THREE.TextureLoader();
  /** One material per tileset atlas, made when a floor first needs it. */
  private atlases = new Map<string, THREE.MeshBasicMaterial>();
  private anim: CamAnim | null = null;
  private pose = { x: 0, z: 0, yaw: 0 };

  constructor(canvas: HTMLCanvasElement, container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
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

    this.scene.add(this.world, this.stairs);

    const resize = () => {
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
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
    return s ? this.onScreen(s, SPRITES[s.kind]!.height + 0.06) : null;
  }

  /** Where a point on an enemy is on screen, as a share of her height (0 feet, 1 head top). */
  bodyOnScreen(id: number, share: number): { x: number; y: number } | null {
    const s = this.sprites.get(id);
    return s ? this.onScreen(s, SPRITES[s.kind]!.height * share) : null;
  }

  private onScreen(s: SpriteData, y: number): { x: number; y: number } | null {
    const v = new THREE.Vector3(s.mesh.position.x, y, s.mesh.position.z).project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 0.92 || Math.abs(v.y) > 0.95) return null;
    const el = this.renderer.domElement;
    return { x: ((v.x + 1) / 2) * el.clientWidth, y: ((1 - v.y) / 2) * el.clientHeight };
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
      m = new THREE.MeshBasicMaterial({ map: t });
      this.atlases.set(path, m);
    }
    return m;
  }

  /**
   * Build the walls, floor and ceiling of a level as one mesh, every face cut from the
   * level's tileset atlas, so the whole floor is drawn in one go. Only wall sides that face
   * floor are made: the rest can never be seen.
   */
  buildWorld(level: Level, entities: Entity[]) {
    for (const m of this.world.children) (m as THREE.Mesh).geometry.dispose();
    this.world.clear();
    const set = TILESET_DATA[level.tileset] ?? TILESET_DATA[defaultTileset()];
    const pos: number[] = [];
    const uv: number[] = [];
    type P = [number, number, number];
    /** A square from four corners as seen from its front (bottom left, bottom right, top right, top left). */
    const quad = (c: [P, P, P, P], slot: TileSlot, s0: number, s1: number, t0: number, t1: number) => {
      const r = cellUV(TILE_SLOTS.length, TILE_SLOTS.findIndex((k) => k.key === slot));
      const u = (s: number) => r.u0 + (r.u1 - r.u0) * s;
      const v = (t: number) => r.v0 + (r.v1 - r.v0) * t;
      const uvs = [[u(s0), v(t0)], [u(s1), v(t0)], [u(s1), v(t1)], [u(s0), v(t1)]];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(...c[i]);
        uv.push(...uvs[i]);
      }
    };
    // Floor and ceiling pictures each stretch over 3 × 3 tiles: which third of it a tile shows.
    const third = (n: number) => (((n % TEXTURE_TILES) + TEXTURE_TILES) % TEXTURE_TILES) / TEXTURE_TILES;
    const T = 1 / TEXTURE_TILES;
    for (let z = 0; z < level.height; z++) {
      for (let x = 0; x < level.width; x++) {
        if (!isFloor(level, x, z)) continue;
        const [l, r, n, s] = [x - 0.5, x + 0.5, z - 0.5, z + 0.5];
        quad([[l, 0, s], [r, 0, s], [r, 0, n], [l, 0, n]], 'floor', third(x), third(x) + T, third(-z), third(-z) + T);
        quad([[r, 1, s], [l, 1, s], [l, 1, n], [r, 1, n]], 'ceiling', third(-x), third(-x) + T, third(-z), third(-z) + T);
        for (let d = 0; d < 4; d++) {
          if (isFloor(level, x + DX[d], z + DZ[d])) continue;
          // The wall side seen from this tile, looking its way: "right" is the next way round.
          const cx = x + DX[d] / 2;
          const cz = z + DZ[d] / 2;
          const rx = DX[(d + 1) % 4] / 2;
          const rz = DZ[(d + 1) % 4] / 2;
          quad([[cx - rx, 0, cz - rz], [cx + rx, 0, cz + rz], [cx + rx, 1, cz + rz], [cx - rx, 1, cz - rz]], 'wall', 0, 1, 0, 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.world.add(new THREE.Mesh(geo, this.atlas(set.atlas)));
    this.stairs.clear();
    for (const e of entities) {
      if (e.kind !== 'stairs' && e.kind !== 'upstairs') continue;
      const m = new THREE.Mesh(this.stairsGeo, e.kind === 'stairs' ? this.stairsDown : this.stairsUp);
      m.rotation.x = -Math.PI / 2;
      m.position.set(e.x, 0.005, e.z);
      this.stairs.add(m);
    }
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
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.45 }),
      );
      this.scene.add(mesh);
      this.sprites.set(e.id, { mesh, kind, bx: e.x, bz: e.z, shake: 0, lunge: null });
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
      const h = SPRITES[s.kind]!.height;
      const a = this.aspects.get(s.kind) ?? 1;
      s.mesh.scale.set(h * a, h, 1);
    }
  }

  clearSprites() {
    for (const s of this.sprites.values()) this.scene.remove(s.mesh);
    this.sprites.clear();
  }

  /** Flash and shake a sprite that was hit; strength 0–1 (a glancing blow is a small one). */
  strike(id: number, strength = 1) {
    const s = this.sprites.get(id);
    if (s) s.shake = strength;
  }

  lunge(id: number, dx: number, dz: number) {
    const s = this.sprites.get(id);
    if (s) s.lunge = { t: 0, dx, dz };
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

  frame(dt: number, now: number, state: GameState) {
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
    this.camera.rotation.set(0, this.pose.yaw, 0);

    for (const e of state.entities) {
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
      const h = SPRITES[s.kind]!.height;
      s.mesh.rotation.set(0, this.pose.yaw, 0);
      s.mesh.position.set(s.bx + ox, h / 2, s.bz + oz);
      if (s.shake > 0) {
        s.shake = Math.max(0, s.shake - dt * 5);
        s.mesh.position.x += Math.sin(now / 18) * 0.025 * s.shake;
        s.mesh.material.color.setScalar(1 + s.shake);
      } else {
        s.mesh.material.color.setScalar(1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }
}

// ---------- drawn textures ----------

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, size: number) => void): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A hatch in the floor: steps going down into the dark, or (up) light steps climbing out. */
function drawStairs(g: CanvasRenderingContext2D, s: number, up: boolean) {
  const k = s / 128;
  g.fillStyle = '#555';
  g.fillRect(0, 0, s, s);
  g.fillStyle = up ? '#ddd' : '#000';
  g.fillRect(14 * k, 14 * k, 100 * k, 100 * k);
  for (let i = 0; i < 5; i++) {
    g.fillStyle = up ? (i % 2 ? '#777' : '#333') : i % 2 ? '#555' : '#aaa';
    const w = (100 - (up ? 4 - i : i) * 12) * k;
    g.fillRect(14 * k, (14 + i * 16) * k, w, 12 * k);
  }
  g.strokeStyle = '#fff';
  g.lineWidth = 4 * k;
  g.strokeRect(14 * k, 14 * k, 100 * k, 100 * k);
}
