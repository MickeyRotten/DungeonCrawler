// Choosing a picture: any picture already in public/img, or a new one uploaded from your
// computer (it is copied into public/img, never over an existing one).

let pictures: string[] = [];

/** The pictures in public/img, as paths like img/goblin.png. */
export async function loadPictures(): Promise<string[]> {
  try {
    const res = await fetch('/__editor/art');
    if (res.ok) pictures = await res.json();
  } catch {
    // Not running on the dev server: only the current pictures can be shown.
  }
  return pictures;
}

/** Copies a picture into public/img and returns its path. */
async function upload(file: File): Promise<string> {
  const name = file.name.replace(/\s+/g, '-').replace(/[^\w.-]/g, '').toLowerCase() || 'picture.png';
  const res = await fetch(`/__editor/art?name=${encodeURIComponent(name)}`, { method: 'POST', body: file });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.text();
}

/**
 * A picture chooser: a preview, a list of the pictures there are, and an Upload button.
 * `kind` sets the preview: 'sprite' stands the picture in a corridor at `height()` tiles,
 * 'tile' shows the texture once, as it covers one tile.
 */
export function picker(opts: {
  label: string;
  value: () => string;
  set: (path: string) => void;
  kind: 'sprite' | 'tile';
  height?: () => number;
  onError: (msg: string) => void;
}) {
  const box = document.createElement('div');
  box.className = `picker ${opts.kind}`;
  const view = document.createElement('div');
  view.className = 'pview';
  const img = document.createElement('img');
  img.alt = '';
  view.append(img);
  const row = document.createElement('div');
  row.className = 'prow';
  const select = document.createElement('select');
  select.setAttribute('aria-label', opts.label);
  const up = document.createElement('button');
  up.type = 'button';
  up.textContent = 'Upload…';
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/webp,image/gif';
  input.hidden = true;
  row.append(select, up, input);
  box.append(view, row);

  const fill = () => {
    const v = opts.value();
    const list = pictures.includes(v) || !v ? pictures : [v, ...pictures];
    select.replaceChildren(...list.map((p) => new Option(p.replace(/^img\//, ''), p)));
    select.value = v;
  };
  const show = () => {
    const v = opts.value();
    if (opts.kind === 'tile') {
      view.style.backgroundImage = v ? `url("${v}")` : '';
      img.hidden = true;
    } else {
      img.src = v;
      img.style.height = `${Math.round((opts.height?.() ?? 1) * 100)}%`;
    }
  };
  select.addEventListener('focus', fill);
  select.addEventListener('change', () => {
    opts.set(select.value);
    show();
  });
  up.onclick = () => input.click();
  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const path = await upload(f);
      await loadPictures();
      opts.set(path);
      fill();
      show();
    } catch (e) {
      opts.onError(`Couldn't upload ${f.name}: ${e instanceof Error ? e.message : e}`);
    }
  });
  fill();
  show();
  return { el: box, refresh: () => (fill(), show()) };
}
