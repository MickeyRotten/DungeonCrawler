// The 3D view: first-person corridors with paper-doll sprites, and the top-down map view.
// The map view is a flat black-and-white diagram (camera layer MAP) drawn over the same
// block groups, so blocks slide in both. It reads the game state and never changes it.

import * as THREE from 'three';
import { BLOCK, DX, DZ, type Block, type Dir, isFloorLocal, isOpen } from '../puzzle/blocks';
import { type BoardState, type Push, allPushes, isFixedBlock, moveBlockPos } from '../puzzle/board';
import { SPRITES } from '../game/content';
import type { GameState } from '../game/game';

const EYE = 0.5;
const FOV = 72;
const FOG_NEAR = 0.5;
const FOG_FAR = 5.2;
const MAP_SECONDS = 0.45;
const SLIDE_SECONDS = 0.45;
/** Gap in tiles between the board and the spare block in the map view. */
const SPARE_GAP = 1.4;
/** Gap in tiles between neighbouring blocks in the map diagram. */
const BLOCK_GAP = 0.35;

/** Camera layers: the textured world, and the flat map diagram. */
const WORLD = 0;
const MAP = 1;

const ease = (u: number) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

interface SpriteData {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  kind: string;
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

interface Slide {
  t: number;
  push: Push;
  after: BoardState;
  dir: [number, number];
  groups: THREE.Group[];
  spareFrom: THREE.Vector3;
  spareTo: THREE.Vector3;
  /** Entity id → tile position before the push, for entities riding the line. */
  riders: Map<number, [number, number]>;
}

function pushDir(p: Push): [number, number] {
  const s = p.fromStart ? 1 : -1;
  return p.axis === 'row' ? [s, 0] : [0, s];
}

/** Tile origin of the block where the spare goes in. */
function insertOrigin(p: Push, size: number): [number, number] {
  const end = p.fromStart ? 0 : size - 1;
  const [bx, bz] = p.axis === 'row' ? [end, p.index] : [p.index, end];
  return [bx * BLOCK, bz * BLOCK];
}

const samePush = (a: Push | null, b: Push) =>
  !!a && a.axis === b.axis && a.index === b.index && a.fromStart === b.fromStart;

function onMapLayer<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => c.layers.set(MAP));
  return o;
}

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 200);

  private fog = new THREE.Fog(0x000000, FOG_NEAR, FOG_FAR);
  private boardRoot = new THREE.Group();
  private border = new THREE.Group();
  private blockGroups: THREE.Group[] = [];
  private spareGroup: THREE.Group | null = null;
  private stairsMesh: THREE.Mesh;
  private sprites = new Map<number, SpriteData>();
  private icons = new Map<number, THREE.Mesh>();
  private marker: THREE.Group;
  private arrows = new THREE.Group();
  private selected: Push | null = null;
  private aspects = new Map<string, number>();
  private spriteTex = new Map<string, THREE.Texture>();
  private diagramTex = new Map<string, THREE.Texture>();

  private wallGeo = new THREE.BoxGeometry(1, 1, 1);
  private planeGeo = new THREE.PlaneGeometry(BLOCK, BLOCK);
  private diagramGeo = new THREE.PlaneGeometry(BLOCK - BLOCK_GAP, BLOCK - BLOCK_GAP);
  private wallMat: THREE.MeshBasicMaterial;
  private floorMat: THREE.MeshBasicMaterial;
  private ceilMat: THREE.MeshBasicMaterial;

  private anim: CamAnim | null = null;
  private pose = { x: 0, z: 0, yaw: 0 };
  private mapT = 0;
  private mapTarget = 0;
  private slide: Slide | null = null;
  private size = 0;

  constructor(canvas: HTMLCanvasElement, container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = this.fog;

    const loader = new THREE.TextureLoader();
    const load = (path: string) => {
      const t = loader.load(path);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    // Floor and ceiling show one copy of their texture per block, so blocks line up
    // seamlessly wherever they slide.
    this.wallMat = new THREE.MeshBasicMaterial({ map: load('img/wall.jpg') });
    this.floorMat = new THREE.MeshBasicMaterial({ map: load('img/floor.jpg') });
    this.ceilMat = new THREE.MeshBasicMaterial({ map: load('img/ceiling.jpg') });

    for (const [kind, def] of Object.entries(SPRITES)) {
      const t = loader.load(def.img, (tex) => {
        const img = tex.image as HTMLImageElement;
        this.aspects.set(kind, img.width / img.height);
        this.sizeSprites();
      });
      t.colorSpace = THREE.SRGBColorSpace;
      this.spriteTex.set(kind, t);
    }

    this.stairsMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.9),
      new THREE.MeshBasicMaterial({ map: canvasTexture(64, drawStairs) }),
    );
    this.stairsMesh.rotation.x = -Math.PI / 2;
    this.marker = onMapLayer(playerMarker());
    this.scene.add(this.boardRoot, this.border, this.stairsMesh, this.marker, this.arrows);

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
   * behind the camera, off screen, or the map view is up.
   */
  headOnScreen(id: number): { x: number; y: number } | null {
    const s = this.sprites.get(id);
    if (!s || this.mapT > 0.05) return null;
    const h = SPRITES[s.kind as keyof typeof SPRITES]!.height;
    const v = new THREE.Vector3(s.mesh.position.x, h + 0.06, s.mesh.position.z).project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 0.92 || Math.abs(v.y) > 0.95) return null;
    const el = this.renderer.domElement;
    return { x: ((v.x + 1) / 2) * el.clientWidth, y: ((1 - v.y) / 2) * el.clientHeight };
  }

  get busy(): boolean {
    return this.anim !== null || this.slide !== null || Math.abs(this.mapT - this.mapTarget) > 1e-3;
  }

  // ---------- building ----------

  private diagram(block: Block, style: 'fixed' | 'sliding' | 'spare'): THREE.Mesh {
    const key = `${block}-${style}`;
    let tex = this.diagramTex.get(key);
    if (!tex) {
      tex = canvasTexture(96, (g, s) => drawBlockDiagram(g, s, block, style));
      this.diagramTex.set(key, tex);
    }
    const m = new THREE.Mesh(this.diagramGeo, new THREE.MeshBasicMaterial({ map: tex, fog: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(1, 0.02, 1);
    return onMapLayer(m);
  }

  private buildBlock(block: Block, ox: number, oz: number, style: 'fixed' | 'sliding' | 'spare'): THREE.Group {
    const g = new THREE.Group();
    g.position.set(ox, 0, oz);
    for (let lz = 0; lz < BLOCK; lz++) {
      for (let lx = 0; lx < BLOCK; lx++) {
        if (isFloorLocal(block, lx, lz)) continue;
        const m = new THREE.Mesh(this.wallGeo, this.wallMat);
        m.position.set(lx, 0.5, lz);
        g.add(m);
      }
    }
    const floor = new THREE.Mesh(this.planeGeo, this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(1, 0, 1);
    const ceil = new THREE.Mesh(this.planeGeo, this.ceilMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(1, 1, 1);
    g.add(floor, ceil, this.diagram(block, style));
    return g;
  }

  /** Rebuild every block from the board. */
  buildBoard(board: BoardState) {
    this.size = board.size;
    this.boardRoot.clear();
    this.blockGroups = board.blocks.map((b, i) => {
      const bx = i % board.size;
      const bz = Math.floor(i / board.size);
      const g = this.buildBlock(b, bx * BLOCK, bz * BLOCK, isFixedBlock(bx, bz) ? 'fixed' : 'sliding');
      this.boardRoot.add(g);
      return g;
    });
    // A ring of wall around the board, so open edges end in stone in first person.
    this.border.clear();
    const n = board.size * BLOCK;
    for (let i = -1; i <= n; i++) {
      for (const [x, z] of [[i, -1], [i, n], [-1, i], [n, i]]) {
        const m = new THREE.Mesh(this.wallGeo, this.wallMat);
        m.position.set(x, 0.5, z);
        this.border.add(m);
      }
    }
    const stairs = board.entities.find((e) => e.kind === 'stairs');
    if (stairs) this.stairsMesh.position.set(stairs.x, 0.005, stairs.z);
    this.buildArrows(board.size);
  }

  /** White arrows at every place the spare can go in. */
  private buildArrows(size: number) {
    this.arrows.clear();
    const geo = triangleGeometry(0.9);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    for (const p of allPushes(size)) {
      const [ox, oz] = insertOrigin(p, size);
      const [dx, dz] = pushDir(p);
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      // The triangle points north (-z) before turning; aim it along the push.
      m.rotation.z = Math.atan2(-dx, -dz);
      m.position.set(ox + 1 - dx * 1.9, 0.03, oz + 1 - dz * 1.9);
      m.userData.push = p;
      this.arrows.add(onMapLayer(m));
    }
  }

  /** Show the spare block outside the board at the given push slot. */
  placeSpare(board: BoardState, push: Push) {
    if (this.spareGroup) this.scene.remove(this.spareGroup);
    const [ox, oz] = insertOrigin(push, board.size);
    const [dx, dz] = pushDir(push);
    this.spareGroup = this.buildBlock(board.spare, ox - dx * (BLOCK + SPARE_GAP), oz - dz * (BLOCK + SPARE_GAP), 'spare');
    this.scene.add(this.spareGroup);
    this.selected = push;
  }

  // ---------- sprites and map icons ----------

  syncSprites(board: BoardState) {
    const live = new Set<number>();
    for (const e of board.entities) {
      if (e.kind === 'player') continue;
      live.add(e.id);
      // Only the stairs and Varena get map symbols: enemies and treasure stay a surprise.
      if (MAP_ICONS.has(e.kind) && !this.icons.has(e.id)) {
        const icon = new THREE.Mesh(
          new THREE.PlaneGeometry(0.95, 0.95),
          new THREE.MeshBasicMaterial({ map: iconTexture(e.kind), transparent: true, fog: false }),
        );
        icon.rotation.x = -Math.PI / 2;
        this.icons.set(e.id, onMapLayer(icon));
        this.scene.add(icon);
      }
      const tex = this.spriteTex.get(e.kind);
      if (!tex || this.sprites.has(e.id)) continue;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.45 }),
      );
      this.scene.add(mesh);
      this.sprites.set(e.id, { mesh, kind: e.kind, bx: e.x, bz: e.z, shake: 0, lunge: null });
    }
    for (const [id, s] of this.sprites) {
      if (!live.has(id)) {
        this.scene.remove(s.mesh);
        this.sprites.delete(id);
      }
    }
    for (const [id, icon] of this.icons) {
      if (!live.has(id)) {
        this.scene.remove(icon);
        this.icons.delete(id);
      }
    }
    this.sizeSprites();
  }

  private sizeSprites() {
    for (const s of this.sprites.values()) {
      const h = SPRITES[s.kind as keyof typeof SPRITES]!.height;
      const a = this.aspects.get(s.kind) ?? 1;
      s.mesh.scale.set(h * a, h, 1);
    }
  }

  clearSprites() {
    for (const s of this.sprites.values()) this.scene.remove(s.mesh);
    for (const icon of this.icons.values()) this.scene.remove(icon);
    this.sprites.clear();
    this.icons.clear();
  }

  strike(id: number) {
    const s = this.sprites.get(id);
    if (s) s.shake = 1;
  }

  lunge(id: number, dx: number, dz: number) {
    const s = this.sprites.get(id);
    if (s) s.lunge = { t: 0, dx, dz };
  }

  // ---------- camera ----------

  /** Jump the first-person camera to a pose with no animation. */
  snap(x: number, z: number, yaw: number) {
    this.anim = null;
    this.pose = { x, z, yaw };
  }

  /** Animate the first-person camera to a pose, optionally with a bump toward direction d. */
  moveTo(x: number, z: number, yaw: number, ms: number, bonk?: { d: Dir; amt: number }) {
    this.anim = { t: 0, dur: ms / 1000, from: { ...this.pose }, to: { x, z, yaw }, bonk };
  }

  setMap(open: boolean) {
    this.mapTarget = open ? 1 : 0;
  }

  // ---------- pushing ----------

  startSlide(before: BoardState, push: Push, after: BoardState) {
    const dir = pushDir(push);
    const groups: THREE.Group[] = [];
    before.blocks.forEach((_, i) => {
      const bx = i % before.size;
      const bz = Math.floor(i / before.size);
      const [nx, nz] = moveBlockPos(bx, bz, before.size, push);
      if (nx !== bx || nz !== bz) groups.push(this.blockGroups[i]);
    });
    const riders = new Map<number, [number, number]>();
    for (const e of before.entities) {
      const bx = Math.floor(e.x / BLOCK);
      const bz = Math.floor(e.z / BLOCK);
      const [nx, nz] = moveBlockPos(bx, bz, before.size, push);
      if (nx !== bx || nz !== bz) riders.set(e.id, [e.x, e.z]);
    }
    const [ox, oz] = insertOrigin(push, before.size);
    this.slide = {
      t: 0,
      push,
      after,
      dir,
      groups,
      spareFrom: this.spareGroup?.position.clone() ?? new THREE.Vector3(ox, 0, oz),
      spareTo: new THREE.Vector3(ox, 0, oz),
      riders,
    };
  }

  private finishSlide() {
    const sl = this.slide!;
    this.slide = null;
    if (this.spareGroup) this.scene.remove(this.spareGroup);
    this.spareGroup = null;
    this.buildBoard(sl.after);
    this.placeSpare(sl.after, sl.push);
    for (const e of sl.after.entities) {
      const s = this.sprites.get(e.id);
      if (s) {
        s.bx = e.x;
        s.bz = e.z;
      }
    }
  }

  // ---------- frame ----------

  frame(dt: number, now: number, state: GameState) {
    const p = state.board.entities.find((e) => e.kind === 'player')!;

    // First-person camera tween.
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

    // Blend between first person and the map view. The camera rises through the
    // textured world, then switches to the flat diagram once it is high enough.
    const step = dt / MAP_SECONDS;
    this.mapT = this.mapTarget > this.mapT ? Math.min(this.mapTarget, this.mapT + step) : Math.max(this.mapTarget, this.mapT - step);
    const m = ease(this.mapT);
    const n = this.size * BLOCK;
    const centre = (n - 1) / 2;
    const half = n / 2 + BLOCK + 3.5; // board plus room for the spare on every side
    const lift = 1.5; // shift the board down a little to clear the info bar at the top
    const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const height = Math.max(half / tan, half / (tan * this.camera.aspect)) + 1;
    const fpQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, this.pose.yaw, 0));
    const mapQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    this.camera.position.set(
      this.pose.x + (centre - this.pose.x) * m,
      EYE + (height - EYE) * m,
      this.pose.z + (centre - lift - this.pose.z) * m,
    );
    this.camera.quaternion.copy(fpQ).slerp(mapQ, m);
    this.fog.near = FOG_NEAR + 200 * m;
    this.fog.far = FOG_FAR + 300 * m;
    const inMap = this.mapT > 0.6;
    this.camera.layers.set(inMap ? MAP : WORLD);
    if (this.spareGroup) this.spareGroup.visible = this.mapT > 0.01;
    for (const a of this.arrows.children) a.visible = !samePush(this.selected, a.userData.push as Push);

    // Sliding blocks.
    let slideOffset = 0;
    if (this.slide) {
      const sl = this.slide;
      sl.t += dt;
      const u = Math.min(1, sl.t / SLIDE_SECONDS);
      slideOffset = ease(u) * BLOCK;
      for (const g of sl.groups) {
        const i = this.blockGroups.indexOf(g);
        g.position.set(
          (i % this.size) * BLOCK + sl.dir[0] * slideOffset,
          0,
          Math.floor(i / this.size) * BLOCK + sl.dir[1] * slideOffset,
        );
      }
      if (this.spareGroup) this.spareGroup.position.lerpVectors(sl.spareFrom, sl.spareTo, ease(u));
      if (u >= 1) this.finishSlide();
    }
    const at = (id: number, x: number, z: number): [number, number] => {
      const r = this.slide?.riders.get(id);
      return r ? [r[0] + this.slide!.dir[0] * slideOffset, r[1] + this.slide!.dir[1] * slideOffset] : [x, z];
    };

    // Map view: player marker and icons.
    const [mx, mz] = at(p.id, p.x, p.z);
    this.marker.position.set(mx, 0.06, mz);
    this.marker.rotation.y = -state.facing * (Math.PI / 2);
    for (const e of state.board.entities) {
      const icon = this.icons.get(e.id);
      if (!icon) continue;
      const [ix, iz] = at(e.id, e.x, e.z);
      icon.position.set(ix, 0.05, iz);
    }

    // First-person sprites.
    for (const e of state.board.entities) {
      const s = this.sprites.get(e.id);
      if (!s) continue;
      if (this.slide?.riders.has(e.id)) {
        [s.bx, s.bz] = at(e.id, e.x, e.z);
      } else {
        const k = Math.min(1, dt * 14);
        s.bx += (e.x - s.bx) * k;
        s.bz += (e.z - s.bz) * k;
      }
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
      const h = SPRITES[e.kind]!.height;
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

/**
 * A block as a map tile: a dark rounded square with its corridor in white. Fixed blocks
 * are a lighter grey; the spare gets a white frame.
 */
function drawBlockDiagram(g: CanvasRenderingContext2D, s: number, block: Block, style: 'fixed' | 'sliding' | 'spare') {
  g.clearRect(0, 0, s, s);
  g.fillStyle = style === 'fixed' ? '#6a6a6a' : '#262626';
  g.beginPath();
  g.roundRect(0, 0, s, s, s * 0.1);
  g.fill();
  const w = s * 0.34; // corridor width
  const a = (s - w) / 2;
  g.fillStyle = '#fff';
  g.fillRect(a, a, w, w);
  if (isOpen(block, 0)) g.fillRect(a, 0, w, a + 1);
  if (isOpen(block, 1)) g.fillRect(a + w - 1, a, s - a - w + 1, w);
  if (isOpen(block, 2)) g.fillRect(a, a + w - 1, w, s - a - w + 1);
  if (isOpen(block, 3)) g.fillRect(0, a, a + 1, w);
  if (style === 'spare') {
    g.strokeStyle = '#fff';
    g.lineWidth = s * 0.05;
    g.beginPath();
    g.roundRect(g.lineWidth / 2, g.lineWidth / 2, s - g.lineWidth, s - g.lineWidth, s * 0.1);
    g.stroke();
  }
}

function drawStairs(g: CanvasRenderingContext2D, s: number) {
  const k = s / 128;
  g.fillStyle = '#555';
  g.fillRect(0, 0, s, s);
  g.fillStyle = '#000';
  g.fillRect(14 * k, 14 * k, 100 * k, 100 * k);
  for (let i = 0; i < 5; i++) {
    g.fillStyle = i % 2 ? '#555' : '#aaa';
    g.fillRect(14 * k, (14 + i * 16) * k, (100 - i * 12) * k, 12 * k);
  }
  g.strokeStyle = '#fff';
  g.lineWidth = 4 * k;
  g.strokeRect(14 * k, 14 * k, 100 * k, 100 * k);
}

const MAP_ICONS = new Set(['stairs', 'varena']);

/** Map symbols: black shapes with a white rim, standing out on the white corridors. */
function iconTexture(kind: string): THREE.Texture {
  return canvasTexture(64, (g, s) => {
    const c = s / 2;
    g.fillStyle = '#000';
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    const shape = (path: () => void) => {
      g.beginPath();
      path();
      g.fill();
      g.stroke();
    };
    const letter = (ch: string) => {
      g.fillStyle = '#fff';
      g.font = `bold ${s * 0.4}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(ch, c, c + 2);
    };
    if (kind === 'varena') {
      shape(() => {
        g.moveTo(c, s * 0.12);
        g.lineTo(s * 0.88, c);
        g.lineTo(c, s * 0.88);
        g.lineTo(s * 0.12, c);
        g.closePath();
      });
      letter('V');
    } else if (kind === 'stairs') {
      shape(() => g.rect(s * 0.14, s * 0.14, s * 0.72, s * 0.72));
      g.fillStyle = '#fff';
      for (let i = 0; i < 4; i++) {
        g.fillRect(s * 0.22 + i * s * 0.07, s * (0.22 + i * 0.15), s * 0.56 - i * s * 0.14, s * 0.08);
      }
    }
  });
}

function triangleGeometry(scale: number): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.42 * scale);
  shape.lineTo(0.36 * scale, -0.32 * scale);
  shape.lineTo(-0.36 * scale, -0.32 * scale);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/** A black arrow with a white rim, pointing north before rotation. */
function playerMarker(): THREE.Group {
  const g = new THREE.Group();
  const outline = new THREE.Mesh(triangleGeometry(1.2), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
  const fill = new THREE.Mesh(triangleGeometry(0.9), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false }));
  fill.position.y = 0.01;
  // Shapes are drawn in the XY plane; lay them flat with +Y pointing north (-Z).
  for (const m of [outline, fill]) m.rotation.x = -Math.PI / 2;
  g.add(outline, fill);
  return g;
}
