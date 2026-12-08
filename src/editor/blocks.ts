// The Blocks page: the 3 × 3 blocks levels are drawn with. Change a block's shape or name,
// make new ones and delete old ones. Save writes src/data/blocks.json.
//
// A level file keeps its tiles, not which block they came from, so a block whose shape
// changes (or that is deleted) leaves the levels that used it with tiles that are no block
// any more. The Levels page then shows those spots as problems; this page warns first.

import { blockCanvas, el, field, problemList, simpleList } from './forms';
import { blockDefProblems, distinctTurns, rowsToTiles, tilesToRows, turnTiles, type BlockDef } from './game-data';
import { levelsUsingBlock } from './levels';
import { changed, live, registerDataPage, saveData, say, slug } from './store';

const $ = (id: string) => document.getElementById(id)!;

/** The blocks as last saved, to see which shapes changed. */
let saved: Record<string, BlockDef> = structuredClone(live.blocks);
let dirty = false;
let selected = Object.keys(live.blocks)[0] ?? '';

const problemsOf = (id: string) => blockDefProblems(id, live.blocks);

function touch() {
  dirty = true;
  changed();
  list();
  check();
}

function list() {
  simpleList(
    $('block-list'),
    Object.entries(live.blocks).map(([id, b]) => ({ id, name: b.name, pic: blockCanvas(rowsToTiles(b.rows), 40), bad: problemsOf(id).length > 0 })),
    selected,
    (id) => {
      selected = id;
      list();
      form();
    },
  );
  $('block-save').textContent = dirty ? 'Save blocks •' : 'Save blocks';
}

/** Where a saved block's shape is used: the levels that would break if it changed. */
function usedBy(id: string): string[] {
  const was = saved[id];
  return was ? levelsUsingBlock(rowsToTiles(was.rows)) : [];
}

function check() {
  const b = live.blocks[selected];
  if (!b) return;
  problemList($('block-problems'), problemsOf(selected));
  const used = usedBy(selected);
  const reshaped = saved[selected] && saved[selected].rows.join() !== b.rows.join();
  const note = $('block-used');
  note.textContent = used.length
    ? `Used on ${used.join(', ')}.${reshaped ? ' You changed its shape: those spots will show as problems on the Levels page until you redraw them (or change it back).' : ' Changing its shape leaves those spots as problems to redraw.'}`
    : 'No level uses it yet.';
  note.classList.toggle('warn', !!(used.length && reshaped));
  const turns = $('block-turns');
  const tiles = rowsToTiles(b.rows);
  turns.replaceChildren(...Array.from({ length: distinctTurns({ tiles }) }, (_, t) => blockCanvas(turnTiles(tiles, t), 54)));
}

function form() {
  const box = $('block-form');
  const b = live.blocks[selected];
  if (!b) {
    box.replaceChildren(el('p', { textContent: 'No blocks yet. Make one with New block.' }));
    return;
  }
  const name = el('input', { value: b.name, spellcheck: false });
  name.addEventListener('input', () => {
    b.name = name.value;
    touch();
  });

  // The 3 × 3 editor: click a tile to switch it between wall and floor.
  const grid = el('div', { className: 'grid3', role: 'group', ariaLabel: 'The nine tiles' });
  const cells = () => {
    const tiles = rowsToTiles(b.rows);
    grid.replaceChildren(
      ...tiles.map((floor, i) => {
        const c = el('button', { type: 'button', className: floor ? 'floor' : 'wall', title: floor ? 'Floor: click for wall' : 'Wall: click for floor' });
        c.setAttribute('aria-label', `Tile ${(i % 3) + 1} across, ${Math.floor(i / 3) + 1} down: ${floor ? 'floor' : 'wall'}`);
        c.onclick = () => {
          tiles[i] = !tiles[i];
          b.rows = tilesToRows(tiles);
          cells();
          touch();
          (grid.children[i] as HTMLElement).focus();
        };
        return c;
      }),
    );
  };
  cells();

  const del = el('button', { type: 'button', textContent: 'Delete this block', className: 'danger' });
  del.onclick = () => remove(selected);

  box.replaceChildren(
    field('Name', name, 'Shown under it in the Levels palette.'),
    el('div', { className: 'field' },
      el('label', { textContent: 'Shape' }),
      grid,
      el('small', { textContent: 'Click a tile to switch it between wall (dark) and floor (light). A floor tile in the middle of a side, with wall either side of it, is a doorway: on a level it must meet floor in the next block.' }),
    ),
    el('div', { className: 'field' },
      el('label', { textContent: 'Turned' }),
      el('div', { className: 'turns', id: 'block-turns' }),
      el('small', { textContent: 'The ways it can be placed (R on the Levels page turns it).' }),
    ),
    el('p', { className: 'used', id: 'block-used' }),
    el('ul', { className: 'formproblems', id: 'block-problems' }),
    el('div', { className: 'formfoot' }, del),
  );
  check();
}

/** A new block, starting as a single floor tile walled in. */
function make() {
  let n = 1;
  while (live.blocks[`block-${n}`]) n++;
  const id = `block-${n}`;
  live.blocks[id] = { name: 'New Block', rows: ['###', '#.#', '###'] };
  selected = id;
  touch();
  form();
}

function remove(id: string) {
  const b = live.blocks[id];
  const used = usedBy(id);
  const warn = used.length ? `\n\n${used.join(', ')} use it: those spots will show as problems until you redraw them.` : '';
  if (!confirm(`Delete ${b.name || 'this block'}? (It is gone for good once you save.)${warn}`)) return;
  delete live.blocks[id];
  selected = Object.keys(live.blocks)[0] ?? '';
  touch();
  form();
}

async function save(): Promise<boolean> {
  const bad = Object.keys(live.blocks).find((id) => problemsOf(id).length);
  if (bad) {
    selected = bad;
    list();
    form();
    say(`Fix the problems with ${live.blocks[bad].name || 'this block'} first.`);
    return false;
  }
  const out: Record<string, BlockDef> = {};
  for (const [id, b] of Object.entries(live.blocks)) {
    const key = id in saved ? id : slug(b.name, [...Object.keys(out), ...Object.keys(saved)], 'block');
    out[key] = { name: b.name.trim(), rows: b.rows };
    if (id === selected) selected = key;
  }
  try {
    await saveData('blocks.json', out);
    live.blocks = out;
    saved = structuredClone(out);
    dirty = false;
    changed();
    list();
    form();
    say('Saved the blocks.');
    return true;
  } catch (e) {
    say(`Couldn't save the blocks: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

export const blocksUnsaved = () => dirty;
export function showBlocks() {
  list();
  form();
}

registerDataPage({ label: 'blocks', unsaved: () => dirty, save });
$('block-new').onclick = make;
$('block-save').onclick = () => void save();
window.addEventListener('keydown', (ev) => {
  if ($('page-blocks').hidden || !(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== 's') return;
  ev.preventDefault();
  void save();
});
