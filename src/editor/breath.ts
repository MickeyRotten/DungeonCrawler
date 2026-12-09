// The Breathing field on the Enemies and NPCs pages: her picture, breathing as she will in
// the game, with the ovals of her chest drawn on it. Click an oval to pick it, drag it to
// move it, drag its handles to make it wider or taller. "Bump her" kicks her jiggle as a
// step to the side would in the game. Advanced shows her fine-tuning (BREATH_TUNING).
// The warp and the jiggle are the game's own (src/render/breath.ts).

import { BREATH_LIMITS, BREATH_TUNING, type BreathArea, type BreathDef, type BreathTuningKey } from './game-data';
import { DEFAULT_BREATH, Jiggle, MAX_AREAS, breathAt, breathSource, tuningOf } from '../render/breath';
import { el } from './forms';

const SIZE = 300;
/** How close (in canvas pixels) the pointer must be to grab a handle. */
const GRAB = 8;
/** Whether the Advanced settings are open; stays so from one character to the next. */
let showAdvanced = false;

export function breathEditor(opts: { img: () => string; value: () => BreathDef | undefined; set: (b: BreathDef) => void }) {
  const canvas = el('canvas', { width: SIZE, height: SIZE, className: 'breathview' });
  const ctx = canvas.getContext('2d')!;
  const current = (): BreathDef => ({ ...structuredClone(DEFAULT_BREATH), ...structuredClone(opts.value()) });
  let selected = 0;

  const save = (b: BreathDef) => {
    selected = Math.min(selected, b.areas.length - 1);
    opts.set(b);
    buttons();
  };

  // ---- strength, jiggle and the area buttons ----
  const slider = (key: 'amount' | 'jiggle') => {
    const lim = BREATH_LIMITS[key];
    const input = el('input', { type: 'range', min: String(lim.min), max: String(lim.max), step: '0.05', value: String(current()[key]) });
    const shown = el('span', { textContent: String(current()[key]) });
    input.addEventListener('input', () => {
      save({ ...current(), [key]: input.valueAsNumber });
      shown.textContent = String(input.valueAsNumber);
    });
    return [input, shown];
  };
  const jiggle = new Jiggle();
  const bump = el('button', { type: 'button', textContent: 'Bump her', title: 'Jiggle her as a quick step to the side would' });
  let side = 1;
  bump.onclick = () => {
    jiggle.kick(4 * side, 4, current().jiggle, tuningOf(current()));
    side = -side;
  };

  // ---- Advanced: her fine-tuning ----
  const syncs: (() => void)[] = [];
  const tuneRow = (key: BreathTuningKey) => {
    const t = BREATH_TUNING[key];
    const value = () => tuningOf(current())[key];
    const input = el('input', { type: 'range', min: String(t.min), max: String(t.max), step: String(t.step), value: String(value()) });
    const shown = el('span', { textContent: String(value()) });
    input.addEventListener('input', () => {
      const b = current();
      const tuning = { ...b.tuning, [key]: input.valueAsNumber };
      // Only what differs from the default is kept.
      if (input.valueAsNumber === t.def) delete tuning[key];
      if (Object.keys(tuning).length) b.tuning = tuning;
      else delete b.tuning;
      save(b);
      shown.textContent = String(input.valueAsNumber);
    });
    syncs.push(() => {
      input.value = String(value());
      shown.textContent = String(value());
    });
    return el('div', { className: 'tunerow' },
      el('div', { className: 'tunehead' }, el('span', { textContent: t.label }), shown),
      input,
      el('small', { textContent: t.help }),
    );
  };
  const reset = el('button', { type: 'button', textContent: 'Back to defaults' });
  reset.onclick = () => {
    const b = current();
    delete b.tuning;
    save(b);
    syncs.forEach((f) => f());
  };
  const advancedBox = el('div', { className: 'tuning', hidden: !showAdvanced },
    ...(Object.keys(BREATH_TUNING) as BreathTuningKey[]).map(tuneRow),
    reset,
  );
  const advanced = el('input', { type: 'checkbox', checked: showAdvanced });
  advanced.addEventListener('change', () => {
    showAdvanced = advanced.checked;
    advancedBox.hidden = !showAdvanced;
  });

  const round = (v: number) => Math.round(v * 1000) / 1000;
  const clamp = (v: number, l: { min: number; max: number }) => round(Math.min(l.max, Math.max(l.min, v)));
  const add = el('button', { type: 'button', textContent: 'Add oval' });
  add.onclick = () => {
    const b = current();
    b.areas.push({ x: 0.5, y: 0.4, w: 0.08, h: 0.08 });
    selected = b.areas.length - 1;
    save(b);
  };
  const copy = el('button', { type: 'button', textContent: 'Copy', title: 'A copy of the picked oval, just to its right: handy for a pair' });
  copy.onclick = () => {
    const b = current();
    const a = b.areas[selected];
    if (!a) return;
    b.areas.push({ ...a, x: clamp(a.x + (2 * a.w) / aspect(), BREATH_LIMITS.x) });
    selected = b.areas.length - 1;
    save(b);
  };
  const remove = el('button', { type: 'button', textContent: 'Remove' });
  remove.onclick = () => {
    const b = current();
    b.areas.splice(selected, 1);
    save(b);
  };
  const buttons = () => {
    const n = current().areas.length;
    add.disabled = n >= MAX_AREAS;
    copy.disabled = n >= MAX_AREAS || n === 0;
    remove.disabled = n === 0;
  };
  buttons();

  // ---- the picture as pixels, fitted into the canvas ----
  let src: ImageData | null = null;
  let w = SIZE;
  let h = SIZE;
  const aspect = () => w / h;
  let loaded = '';
  const load = () => {
    const path = opts.img();
    if (path === loaded) return;
    loaded = path;
    src = null;
    if (!path) return;
    const img = new Image();
    img.onload = () => {
      if (loaded !== path) return;
      const k = Math.min(SIZE / img.width, SIZE / img.height);
      w = Math.max(1, Math.round(img.width * k));
      h = Math.max(1, Math.round(img.height * k));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      src = ctx.getImageData(0, 0, w, h);
    };
    img.src = path;
  };

  /** The selected area's handles, in canvas pixels: right edge (width) and bottom edge (height). */
  const handles = (a: BreathArea) => ({
    w: { x: a.x * w + a.w * h, y: a.y * h },
    h: { x: a.x * w, y: (a.y + a.h) * h },
  });

  let buf = new ImageData(1, 1);
  const draw = (t: number) => {
    if (!src) return;
    const d = current();
    const tune = tuningOf(d);
    const b = breathAt(t, 0, tune) * d.amount;
    if (buf.width !== w || buf.height !== h) buf = new ImageData(w, h);
    const s = src.data;
    const o = buf.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const [u, v] = breathSource((x + 0.5) / w, (y + 0.5) / h, d.areas, aspect(), tune, b, jiggle.x, jiggle.y);
        const sx = Math.floor(u * w);
        const sy = Math.floor(v * h);
        const i = (y * w + x) * 4;
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) {
          o[i + 3] = 0;
          continue;
        }
        const j = (sy * w + sx) * 4;
        o[i] = s[j];
        o[i + 1] = s[j + 1];
        o[i + 2] = s[j + 2];
        o[i + 3] = s[j + 3];
      }
    }
    ctx.putImageData(buf, 0, 0);
    // The areas, the picked one solid with its handles.
    ctx.save();
    d.areas.forEach((a, i) => {
      // How far round it the picture gives way as it grows.
      ctx.setLineDash([2, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(255, 80, 80, 0.35)';
      ctx.beginPath();
      ctx.ellipse(a.x * w, a.y * h, a.w * h * tune.reach, a.h * h * tune.reach, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash(i === selected ? [] : [4, 3]);
      ctx.lineWidth = i === selected ? 2 : 1;
      ctx.strokeStyle = 'rgba(255, 80, 80, 0.95)';
      ctx.beginPath();
      ctx.ellipse(a.x * w, a.y * h, a.w * h, a.h * h, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
    const a = d.areas[selected];
    if (a) {
      ctx.setLineDash([]);
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      for (const p of Object.values(handles(a))) {
        ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
        ctx.strokeRect(p.x - 4, p.y - 4, 8, 8);
      }
    }
    ctx.restore();
  };

  let started = false;
  let last = 0;
  const tick = (ts: number) => {
    if (canvas.isConnected) started = true;
    else if (started) return; // The form was redrawn: this preview is gone.
    jiggle.step(Math.min(0.05, last ? (ts - last) / 1000 : 0), tuningOf(current()));
    last = ts;
    load();
    draw(ts / 1000);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  // ---- dragging ----
  let drag: { mode: 'move' | 'w' | 'h'; dx: number; dy: number } | null = null;
  const at = (ev: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * w, y: ((ev.clientY - r.top) / r.height) * h };
  };
  canvas.addEventListener('pointerdown', (ev) => {
    const p = at(ev);
    const b = current();
    const a = b.areas[selected];
    drag = null;
    if (a) {
      for (const [mode, hp] of Object.entries(handles(a)) as ['w' | 'h', { x: number; y: number }][]) {
        if (Math.hypot(p.x - hp.x, p.y - hp.y) <= GRAB) drag = { mode, dx: 0, dy: 0 };
      }
    }
    if (!drag) {
      // The last drawn area on top wins.
      for (let i = b.areas.length - 1; i >= 0; i--) {
        const o = b.areas[i];
        const qx = (p.x - o.x * w) / (o.w * h);
        const qy = (p.y - o.y * h) / (o.h * h);
        if (qx * qx + qy * qy <= 1) {
          selected = i;
          drag = { mode: 'move', dx: o.x * w - p.x, dy: o.y * h - p.y };
          break;
        }
      }
    }
    if (drag) canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener('pointermove', (ev) => {
    const p = at(ev);
    if (!drag || !canvas.hasPointerCapture(ev.pointerId)) {
      const a = current().areas[selected];
      const near = (hp: { x: number; y: number }) => Math.hypot(p.x - hp.x, p.y - hp.y) <= GRAB;
      canvas.style.cursor = !a ? 'default' : near(handles(a).w) ? 'ew-resize' : near(handles(a).h) ? 'ns-resize' : 'default';
      return;
    }
    const b = current();
    const a = b.areas[selected];
    if (!a) return;
    if (drag.mode === 'move') {
      a.x = clamp((p.x + drag.dx) / w, BREATH_LIMITS.x);
      a.y = clamp((p.y + drag.dy) / h, BREATH_LIMITS.y);
    } else if (drag.mode === 'w') {
      a.w = clamp(Math.abs(p.x - a.x * w) / h, BREATH_LIMITS.w);
    } else {
      a.h = clamp(Math.abs(p.y - a.y * h) / h, BREATH_LIMITS.h);
    }
    save(b);
  });
  canvas.addEventListener('pointerup', () => (drag = null));

  return {
    el: el('div', { className: 'breathedit' },
      canvas,
      el('div', { className: 'inline' }, add, copy, remove),
      el('div', { className: 'inline' }, el('span', { textContent: 'Strength' }), ...slider('amount')),
      el('div', { className: 'inline' }, el('span', { textContent: 'Jiggle' }), ...slider('jiggle'), bump),
      el('label', { className: 'inline' }, advanced, 'Advanced'),
      advancedBox,
    ),
  };
}
