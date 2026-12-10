// The tube: a simulated CRT the 3D view is shown through, brought over from unhomely
// (src/core/crt/crt.js). It follows what happened inside a real one, in order, one stage
// (one shader) each:
//   signal    the picture arrives as a slightly smeared, noisy signal       (SIGNAL in shaders.ts)
//   phosphor  the glowing dots fade, rather than switch off                 (PHOSPHOR)
//   glass     light scatters in the thick front glass: a haze and a halo    (BLUR)
//   beam      the tube's curved face, and the three electron beams drawing lines, wider where
//             it's bright, landing a little apart; the colour mask; the glass's haze, halo
//             and darker corners                                            (TUBE)
// The game draws its 3D on the virtual screen (`picture`), then calls render() to put it on
// the real screen. While it runs, the game can also call:
//   kick(strength)   a burst of signal trouble that settles on its own (0..1)
//   degauss()        the shudder of a CRT being degaussed
//   clear()          wipe the phosphors' glow
// The HTML drawn over the view isn't part of the picture, so it can't be bent with it:
// warp() and unwarp() say where a point of the picture shows on the curved glass, so that
// what's drawn over an enemy (and clicks on her) lands where she appears.

import * as THREE from 'three';
import { CRT_SCREEN, type CrtScreen } from './settings';
import { BLUR, PHOSPHOR, SIGNAL, TUBE } from './shaders';

/** How long each colour lingers compared to the others, in real phosphors (red, green, blue). */
const PHOSPHOR_PACE = [1.0, 1.4, 0.5];

/** The settings the tube shader reads directly. */
const TUBE_KEYS = ['lines', 'spotDark', 'spotBright', 'curve', 'overscan', 'corner', 'brightness',
  'convergeX', 'convergeY', 'convergeEdge', 'convergeDrift', 'purity', 'mask', 'maskDark', 'maskLight', 'wobble',
  'diffusion', 'halation', 'vignette', 'knee'] as const;
const SIGNAL_KEYS = ['smear', 'bleed', 'chroma', 'ghost', 'ghostAt', 'grain', 'jitter',
  'tear', 'slices', 'rollBy', 'seed', 'time'] as const;

type Uniforms = Record<string, THREE.IUniform>;

/** A full-screen rectangle with a shader, drawn with its own camera. */
class Pass {
  readonly scene = new THREE.Scene();
  readonly u: Uniforms;
  constructor(shader: { vertex: string; fragment: string }, uniforms: Uniforms) {
    this.u = uniforms;
    const material = new THREE.ShaderMaterial({
      uniforms, vertexShader: shader.vertex, fragmentShader: shader.fragment, depthTest: false, depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  }
}
const FLAT = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

function target(w: number, h: number, type: THREE.TextureDataType = THREE.HalfFloatType) {
  const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, type, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
  t.texture.generateMipmaps = false;
  return t;
}

export class Crt {
  /** The TV's settings (change them live; they're read every frame). */
  readonly screen: CrtScreen = { ...CRT_SCREEN };
  private w = 1;
  private h = 1;
  private time = 0;
  private step = 1 / 60;
  private hit = 0;
  private shudder = 0;
  /** How much of the purity (colour blotches) is still there; a degauss clears it. */
  private magnet = 1;
  private signalOut: THREE.WebGLRenderTarget;
  /** The phosphors' glow: this frame's and the last one's, swapping every frame. */
  private glow: THREE.WebGLRenderTarget[];
  private hazeT: THREE.WebGLRenderTarget[];
  private haloT: THREE.WebGLRenderTarget[];
  private signal: Pass;
  private phosphor: Pass;
  private blur: Pass;
  private tube: Pass;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.signalOut = target(1, 1);
    this.glow = [target(1, 1), target(1, 1)];
    this.hazeT = [target(1, 1), target(1, 1)];
    this.haloT = [target(1, 1), target(1, 1)];
    this.blur = new Pass(BLUR, { picture: { value: null }, dir: { value: new THREE.Vector2() }, decode: { value: 0 } });
    this.phosphor = new Pass(PHOSPHOR, { picture: { value: null }, previous: { value: null }, fade: { value: new THREE.Vector3() } });
    this.signal = new Pass(SIGNAL, {
      picture: { value: null },
      px: { value: new THREE.Vector2() },
      lines: { value: 1 },
      ...Object.fromEntries(SIGNAL_KEYS.map((k) => [k, { value: 0 }])),
    });
    this.tube = new Pass(TUBE, {
      picture: { value: null },
      screenPx: { value: new THREE.Vector2(1, 1) },
      px: { value: new THREE.Vector2() },
      haze: { value: null },
      halo: { value: null },
      aspect: { value: 4 / 3 },
      ...Object.fromEntries([...TUBE_KEYS, 'sub', 'shudder', 'time'].map((k) => [k, { value: 0 }])),
    });
  }

  /** The virtual screen's size (in its pixels): the size of the pictures render() will get. */
  setSize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.signalOut.setSize(w, h);
    for (const t of this.glow) t.setSize(w, h);
    for (const t of this.hazeT) t.setSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
    for (const t of this.haloT) t.setSize(Math.max(1, Math.round(w / 8)), Math.max(1, Math.round(h / 8)));
    this.signal.u.px.value.set(1 / w, 1 / h);
    this.signal.u.lines.value = h;
    this.tube.u.px.value.set(1 / w, 1 / h);
    this.tube.u.aspect.value = w / h;
    this.clear();
  }

  /** Wipes the phosphors' glow. */
  clear() {
    const r = this.renderer;
    const was = r.getRenderTarget();
    r.setClearColor(0x000000, 1);
    for (const t of this.glow) {
      r.setRenderTarget(t);
      r.clear();
    }
    r.setRenderTarget(was);
  }

  /** A burst of signal trouble (0..1) that settles on its own. */
  kick(strength: number) {
    this.hit = Math.max(this.hit, strength);
  }

  /** The shudder and colour swirl of a CRT being degaussed. */
  degauss() {
    this.shudder = 1;
  }

  /** Where on the picture a point on the glass shows (u, v from 0 to 1): the tube's bulge. */
  warp(u: number, v: number): [number, number] {
    const s = this.screen;
    let x = u * 2 - 1;
    let y = v * 2 - 1;
    const a = this.w / this.h;
    [x, y] = [x * (1 + (y * y * s.curve) / (24 * a)), y * (1 + (x * x * s.curve) / 24)];
    const k = 1 - s.overscan;
    return [(x * k + 1) / 2, (y * k + 1) / 2];
  }

  /** Where a point of the picture shows on the glass: the other way round from warp(). */
  unwarp(u: number, v: number): [number, number] {
    let gu = u;
    let gv = v;
    for (let i = 0; i < 6; i++) {
      const [wu, wv] = this.warp(gu, gv);
      gu += u - wu;
      gv += v - wv;
    }
    return [gu, gv];
  }

  /** Moves time on: kicks settle, a degauss dies away. */
  update(dt: number) {
    const s = this.screen;
    this.time += dt;
    this.step = dt;
    this.hit = Math.max(0, this.hit - s.settle * dt);
    if (this.shudder > 0) {
      this.shudder = Math.max(0, this.shudder - dt / s.degaussTime);
      this.magnet = Math.min(this.magnet, this.shudder);
    }
  }

  /** Turns the virtual screen (`picture`, in linear light) into the picture on the real screen. */
  render(picture: THREE.Texture) {
    const r = this.renderer;
    const s = this.screen;
    const draw = (pass: Pass, to: THREE.WebGLRenderTarget | null) => {
      r.setRenderTarget(to);
      r.render(pass.scene, FLAT);
    };
    // 1. the signal
    const g = this.signal.u;
    g.picture.value = picture;
    for (const k of ['smear', 'bleed', 'ghost', 'ghostAt', 'jitter', 'slices'] as const) g[k].value = s[k];
    g.chroma.value = s.chroma + s.slip * this.hit;
    g.grain.value = s.grain + s.snow * this.hit;
    g.tear.value = s.tear * this.hit;
    g.rollBy.value = s.roll * this.hit * this.hit;
    g.seed.value = Math.floor(Math.random() * 1000);
    g.time.value = this.time % 100;
    draw(this.signal, this.signalOut);
    // the phosphors: this frame's glow from the signal and what's left of the last one's
    const p = this.phosphor.u;
    p.picture.value = this.signalOut.texture;
    p.previous.value = this.glow[1].texture;
    (p.fade.value as THREE.Vector3).set(...(PHOSPHOR_PACE.map((pace) => {
      const seconds = s.linger * (1 + (pace - 1) * s.lingerColour);
      return seconds > 0 ? Math.exp((-this.step * 3) / seconds) : 0;
    }) as [number, number, number]));
    draw(this.phosphor, this.glow[0]);
    this.glow.reverse();
    // the glass's blurs: the haze (about 1.5 pixels) and the halo (glowSize)
    const blur = (from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, dx: number, dy: number, decode: number) => {
      const b = this.blur.u;
      b.picture.value = from.texture;
      (b.dir.value as THREE.Vector2).set(dx, dy);
      b.decode.value = decode;
      draw(this.blur, to);
    };
    blur(this.glow[1], this.hazeT[0], 1.5 / this.w, 0, 1);
    blur(this.hazeT[0], this.hazeT[1], 0, 1.5 / this.h, 0);
    blur(this.hazeT[1], this.haloT[0], s.glowSize / this.w, 0, 0);
    blur(this.haloT[0], this.haloT[1], 0, s.glowSize / this.h, 0);
    // 2. the tube face and the beam, onto the real screen
    const t = this.tube.u;
    r.getDrawingBufferSize(t.screenPx.value as THREE.Vector2);
    t.picture.value = this.glow[1].texture;
    t.haze.value = this.hazeT[1].texture;
    t.halo.value = this.haloT[1].texture;
    for (const k of TUBE_KEYS) t[k].value = s[k];
    t.purity.value = s.purity * this.magnet;
    t.shudder.value = this.shudder;
    t.time.value = this.time % 1000;
    // the mask's stripes are whole real pixels wide, or they'd shimmer
    t.sub.value = Math.max(1, Math.round((s.maskSize * r.getPixelRatio()) / 3));
    draw(this.tube, null);
  }
}
