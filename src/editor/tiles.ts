// The Tiles page: the pictures for walls, floor and ceiling. Save writes src/data/tiles.json.

import { picker } from './art';
import { el } from './forms';
import type { TileArt } from './game-data';
import { live, registerDataPage, saveData, say } from './store';

const $ = (id: string) => document.getElementById(id)!;
let dirty = false;

const PARTS: { key: keyof TileArt; label: string; help: string }[] = [
  { key: 'wall', label: 'Wall', help: 'Covers one side of a wall tile. Shown once per tile.' },
  { key: 'floor', label: 'Floor', help: 'Repeats across the floor. The preview shows four tiles.' },
  { key: 'ceiling', label: 'Ceiling', help: 'Repeats across the ceiling. The preview shows four tiles.' },
];

function form() {
  $('tile-form').replaceChildren(
    ...PARTS.map((p) => {
      const pick = picker({
        label: p.label,
        kind: 'tile',
        value: () => live.tiles[p.key],
        set: (path) => {
          live.tiles[p.key] = path;
          dirty = true;
          $('tile-save').textContent = 'Save tiles •';
        },
        onError: say,
      });
      pick.el.classList.toggle('repeat', p.key !== 'wall');
      return el('div', { className: 'tilecard' }, el('h3', { textContent: p.label }), pick.el, el('small', { textContent: p.help }));
    }),
  );
  $('tile-save').textContent = dirty ? 'Save tiles •' : 'Save tiles';
}

async function save(): Promise<boolean> {
  try {
    await saveData('tiles.json', live.tiles);
    dirty = false;
    form();
    say('Saved the tiles.');
    return true;
  } catch (e) {
    say(`Couldn't save the tiles: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

export const tilesUnsaved = () => dirty;
export const showTiles = form;

registerDataPage({ label: 'tiles', unsaved: () => dirty, save });
$('tile-save').onclick = () => void save();
window.addEventListener('keydown', (ev) => {
  if ($('page-tiles').hidden || !(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== 's') return;
  ev.preventDefault();
  void save();
});
