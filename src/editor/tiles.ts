// The Tiles page: tilesets. A tileset is the look of a floor: a picture for each kind of
// tile (wall, floor, ceiling, and any added to TILE_SLOTS later). Each level picks one.
//
// Saving writes src/data/tilesets.json, and for each tileset whose pictures changed makes its
// atlas: all its pictures in one image (public/tilesets/<id>.jpg), which the game draws with.
// You never edit an atlas yourself; change the pictures here and save.

import { picker } from './art';
import { el, field, problemList, simpleList } from './forms';
import { TILE_SLOTS, atlasLayout, composeAtlas, tilesetProblems, type TilesetDef } from './game-data';
import { levelsUsingTileset } from './levels';
import { changed, live, registerDataPage, saveData, say, slug } from './store';

const $ = (id: string) => document.getElementById(id)!;

/** The tilesets as last saved, to see whose pictures changed. */
let saved: Record<string, TilesetDef> = structuredClone(live.tilesets);
let dirty = false;
let selected = Object.keys(live.tilesets)[0] ?? '';

const problemsOf = (id: string) => tilesetProblems(id, live.tilesets);

function touch() {
  dirty = true;
  changed();
  list();
  check();
}

function thumb(src: string) {
  return el('img', { src, alt: '' });
}

function list() {
  simpleList(
    $('tileset-list'),
    Object.entries(live.tilesets).map(([id, t]) => ({ id, name: t.name, pic: thumb(t.wall), bad: problemsOf(id).length > 0 })),
    selected,
    (id) => {
      selected = id;
      list();
      form();
    },
  );
  $('tile-save').textContent = dirty ? 'Save tilesets •' : 'Save tilesets';
}

function check() {
  if (!live.tilesets[selected]) return;
  problemList($('tileset-problems'), problemsOf(selected));
  const used = levelsUsingTileset(selected);
  $('tileset-used').textContent = used.length ? `Used by ${used.join(', ')}.` : 'No level uses it yet. Pick it for a level under Level on the Levels page.';
}

function form() {
  const box = $('tile-form');
  const t = live.tilesets[selected];
  if (!t) {
    box.replaceChildren(el('p', { textContent: 'No tilesets yet. Make one with New tileset.' }));
    return;
  }
  const name = el('input', { value: t.name, spellcheck: false });
  name.addEventListener('input', () => {
    t.name = name.value;
    touch();
  });
  const cards = TILE_SLOTS.map((slot) => {
    const pick = picker({
      label: slot.label,
      kind: 'tile',
      value: () => t[slot.key],
      set: (path) => {
        t[slot.key] = path;
        touch();
      },
      onError: say,
    });
    pick.el.classList.toggle('repeat', slot.repeat);
    return el('div', { className: 'tilecard' }, el('h3', { textContent: slot.label }), pick.el, el('small', { textContent: slot.help }));
  });
  const atlas = el('img', { className: 'atlas', alt: 'This tileset’s atlas', src: t.atlas });
  atlas.onerror = () => atlas.replaceWith(el('p', { className: 'sm', textContent: 'Not made yet: it is made when you save.' }));
  const del = el('button', { type: 'button', textContent: 'Delete this tileset', className: 'danger' });
  del.onclick = () => remove(selected);

  box.replaceChildren(
    field('Name', name),
    el('p', { className: 'used', id: 'tileset-used' }),
    el('div', { className: 'tiles' }, ...cards),
    el('div', { className: 'field' },
      el('label', { textContent: 'Atlas' }),
      atlas,
      el('small', { textContent: 'All the pictures in one image, which the game draws the floor with. Made from the pictures above each time you save.' }),
    ),
    el('ul', { className: 'formproblems', id: 'tileset-problems' }),
    el('div', { className: 'formfoot' }, del),
  );
  check();
}

/** A new tileset, starting as a copy of the one selected. */
function make() {
  const base = live.tilesets[selected] ?? Object.values(live.tilesets)[0];
  let n = 1;
  while (live.tilesets[`tileset-${n}`]) n++;
  const id = `tileset-${n}`;
  const blank = Object.fromEntries(TILE_SLOTS.map((k) => [k.key, ''])) as Record<(typeof TILE_SLOTS)[number]['key'], string>;
  live.tilesets[id] = { ...(base ? structuredClone(base) : blank), name: 'New Tileset', atlas: '' };
  selected = id;
  touch();
  form();
}

function remove(id: string) {
  const t = live.tilesets[id];
  if (Object.keys(live.tilesets).length === 1) {
    say('The game needs at least one tileset.');
    return;
  }
  const used = levelsUsingTileset(id);
  if (used.length) {
    say(`${t.name} is still used by ${used.join(', ')}. Pick another tileset for those levels first.`);
    return;
  }
  if (!confirm(`Delete ${t.name || 'this tileset'}? (It is gone for good once you save.)`)) return;
  delete live.tilesets[id];
  selected = Object.keys(live.tilesets)[0] ?? '';
  touch();
  form();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error(`can't load ${src}`));
    img.src = src;
  });
}

/**
 * True if the atlas is there and made for today's tile kinds (an atlas from before a kind
 * was added to TILE_SLOTS is the wrong size, and is made again).
 */
async function atlasCurrent(path: string) {
  if (!path) return false;
  try {
    const img = await loadImage(path);
    const l = atlasLayout(TILE_SLOTS.length);
    return img.naturalWidth === l.width && img.naturalHeight === l.height;
  } catch {
    return false;
  }
}

/** Makes a tileset's atlas from its pictures, writes it, and returns its path (with a version, so nothing shows an old copy). */
async function makeAtlas(id: string, t: TilesetDef): Promise<string> {
  const pictures = await Promise.all(TILE_SLOTS.map((s) => loadImage(t[s.key])));
  const blob = await new Promise<Blob | null>((ok) => composeAtlas(pictures).toBlob(ok, 'image/jpeg', 0.9));
  if (!blob) throw new Error('could not make the atlas picture');
  const res = await fetch(`/__editor/atlas?id=${encodeURIComponent(id)}`, { method: 'POST', body: blob });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return `${await res.text()}?v=${Date.now()}`;
}

async function save(): Promise<boolean> {
  const bad = Object.keys(live.tilesets).find((id) => problemsOf(id).length);
  if (bad) {
    selected = bad;
    list();
    form();
    say(`Fix the problems with ${live.tilesets[bad].name || 'this tileset'} first.`);
    return false;
  }
  try {
    const out: Record<string, TilesetDef> = {};
    for (const [id, t] of Object.entries(live.tilesets)) {
      const key = id in saved ? id : slug(t.name, [...Object.keys(out), ...Object.keys(saved)], 'tileset');
      const was = saved[key];
      const same = was && TILE_SLOTS.every((s) => was[s.key] === t[s.key]);
      say(`Saving ${t.name}…`);
      const atlas = same && (await atlasCurrent(t.atlas)) ? t.atlas : await makeAtlas(key, t);
      out[key] = { ...t, name: t.name.trim(), atlas };
      if (id === selected) selected = key;
    }
    await saveData('tilesets.json', out);
    for (const id of Object.keys(saved)) if (!(id in out)) await fetch(`/__editor/atlas?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    live.tilesets = out;
    saved = structuredClone(out);
    dirty = false;
    changed();
    list();
    form();
    say('Saved the tilesets.');
    return true;
  } catch (e) {
    say(`Couldn't save the tilesets: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

export const tilesUnsaved = () => dirty;
export function showTiles() {
  list();
  form();
}

registerDataPage({ label: 'tilesets', unsaved: () => dirty, save });
$('tileset-new').onclick = make;
$('tile-save').onclick = () => void save();
window.addEventListener('keydown', (ev) => {
  if ($('page-tiles').hidden || !(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== 's') return;
  ev.preventDefault();
  void save();
});
