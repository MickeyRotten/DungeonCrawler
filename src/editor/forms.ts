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
