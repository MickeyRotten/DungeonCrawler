// Small building blocks shared by the Enemies, NPCs and Tiles pages.

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
}

/** A labelled field with a line of help under it. */
export function field(label: string, input: HTMLElement, help = '') {
  const id = `f${Math.random().toString(36).slice(2, 9)}`;
  if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement || input instanceof HTMLSelectElement) input.id = id;
  return el('div', { className: 'field' }, el('label', { htmlFor: id, textContent: label }), input, ...(help ? [el('small', { textContent: help })] : []));
}

/** A number box. `scale` shows the value multiplied (100 for a share shown as %). */
export function numberBox(get: () => number, set: (v: number) => void, o: { min: number; max: number; step: number; scale?: number }) {
  const k = o.scale ?? 1;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const input = el('input', { type: 'number', min: String(o.min * k), max: String(o.max * k), step: String(o.step), value: String(round(get() * k)) });
  input.addEventListener('input', () => {
    const v = input.valueAsNumber;
    if (Number.isFinite(v)) set(round(v / k));
  });
  return input;
}

/** The list of characters on the left of the Enemies and NPCs pages. */
export function roster(list: HTMLElement, items: { id: string; name: string; img: string; char: string; bad: boolean }[], selected: string, pick: (id: string) => void) {
  list.replaceChildren(
    ...items.map((it) => {
      const b = el(
        'button',
        { type: 'button', className: it.bad ? 'bad' : '' },
        el('img', { src: it.img, alt: '' }),
        el('span', { className: 'who', textContent: it.name || '(no name)' }),
        el('span', { className: 'chip', textContent: it.char, title: 'Letter on the level map' }),
      );
      b.setAttribute('aria-pressed', String(it.id === selected));
      b.onclick = () => pick(it.id);
      return el('li', {}, b);
    }),
  );
}

/** The problems box under a form. */
export function problemList(box: HTMLElement, problems: string[]) {
  box.replaceChildren(...problems.map((p) => el('li', { textContent: p })));
  box.hidden = problems.length === 0;
}

/** A small picture of a block's nine tiles: light floor, dark wall. */
export function blockCanvas(tiles: boolean[], size = 42): HTMLCanvasElement {
  const c = el('canvas', { width: size, height: size });
  const g = c.getContext('2d')!;
  const t = size / 3;
  for (let i = 0; i < 9; i++) {
    g.fillStyle = tiles[i] ? '#e8e8e8' : '#151515';
    g.fillRect((i % 3) * t, Math.floor(i / 3) * t, t, t);
  }
  g.strokeStyle = '#777';
  g.strokeRect(0.5, 0.5, size - 1, size - 1);
  return c;
}

/** A list on the left of a data page: a picture and a name per entry. */
export function simpleList(list: HTMLElement, items: { id: string; name: string; pic: HTMLElement; bad: boolean }[], selected: string, pick: (id: string) => void) {
  list.replaceChildren(
    ...items.map((it) => {
      const b = el('button', { type: 'button', className: it.bad ? 'bad' : '' }, it.pic, el('span', { className: 'who', textContent: it.name || '(no name)' }));
      b.setAttribute('aria-pressed', String(it.id === selected));
      b.onclick = () => pick(it.id);
      return el('li', {}, b);
    }),
  );
}
