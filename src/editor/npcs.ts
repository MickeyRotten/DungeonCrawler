// The NPCs page: the people you meet (just Varena for now). Change her name, picture and
// size. Save writes src/data/npcs.json. Her lines and what she does stay in the game's code.

import { picker } from './art';
import { breathEditor } from './breath';
import { el, field, problemList, roster } from './forms';
import { ENEMY_LIMITS, npcProblems } from './game-data';
import { changed, live, registerDataPage, saveData, say } from './store';

const $ = (id: string) => document.getElementById(id)!;

let dirty = false;
let selected = Object.keys(live.npcs)[0] ?? '';

function touch() {
  dirty = true;
  changed();
  list();
  problemList($('npc-problems'), npcProblems(selected, live.npcs, live.enemies));
}

function list() {
  roster(
    $('npc-list'),
    Object.entries(live.npcs).map(([id, n]) => ({ id, name: n.name, img: n.img, char: n.char, bad: npcProblems(id, live.npcs, live.enemies).length > 0 })),
    selected,
    (id) => {
      selected = id;
      list();
      form();
    },
  );
  $('npc-save').textContent = dirty ? 'Save NPCs •' : 'Save NPCs';
}

function form() {
  const n = live.npcs[selected];
  if (!n) return;
  const name = el('input', { value: n.name, spellcheck: false });
  name.addEventListener('input', () => {
    n.name = name.value;
    touch();
  });
  const art = picker({
    label: 'Picture',
    kind: 'sprite',
    value: () => n.img,
    set: (p) => {
      n.img = p;
      touch();
    },
    height: () => n.height,
    onError: say,
  });
  const breath = breathEditor({
    img: () => n.img,
    value: () => n.breath,
    set: (b) => {
      n.breath = b;
      touch();
    },
  });
  const size = el('input', { type: 'range', min: String(ENEMY_LIMITS.height.min), max: String(ENEMY_LIMITS.height.max), step: '0.05', value: String(n.height) });
  const shown = el('span', { textContent: String(n.height) });
  size.addEventListener('input', () => {
    n.height = size.valueAsNumber;
    shown.textContent = String(n.height);
    art.refresh();
    touch();
  });
  $('npc-form').replaceChildren(
    el('div', { className: 'cols' },
      el('div', {},
        field('Name', name, 'Shown in the dialogue box and in what she says.'),
        el('div', { className: 'field' }, el('label', { textContent: 'Size' }), el('div', { className: 'inline' }, size, shown), el('small', { textContent: 'How tall she stands: 1 is the full height of the corridor.' })),
        el('div', { className: 'field' }, el('label', { textContent: 'Breathing' }), breath.el, el('small', { textContent: 'The red ovals are the parts of her chest that grow and rise as she breathes in; the faint outline round each is how far the picture around it gives way. Click one to pick it, drag it to move it, drag its white handles to make it wider or taller. Up to 4 ovals. Strength is how deeply she breathes, Jiggle how much they wobble when she moves or is hit; 0 turns either off.' })),
      ),
      el('div', {}, el('div', { className: 'field' }, el('label', { textContent: 'Picture' }), art.el, el('small', { textContent: 'Also used in the dialogue box.' }))),
    ),
    el('ul', { className: 'formproblems', id: 'npc-problems' }),
  );
  problemList($('npc-problems'), npcProblems(selected, live.npcs, live.enemies));
}

async function save(): Promise<boolean> {
  const bad = Object.keys(live.npcs).find((id) => npcProblems(id, live.npcs, live.enemies).length);
  if (bad) {
    selected = bad;
    showNpcs();
    say(`Fix the problems with ${live.npcs[bad].name || 'her'} first.`);
    return false;
  }
  for (const n of Object.values(live.npcs)) n.name = n.name.trim();
  try {
    await saveData('npcs.json', live.npcs);
    dirty = false;
    showNpcs();
    say('Saved the NPCs.');
    return true;
  } catch (e) {
    say(`Couldn't save the NPCs: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

export const npcsUnsaved = () => dirty;
export function showNpcs() {
  list();
  form();
}

registerDataPage({ label: 'NPCs', unsaved: () => dirty, save });
$('npc-save').onclick = () => void save();
window.addEventListener('keydown', (ev) => {
  if ($('page-npcs').hidden || !(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== 's') return;
  ev.preventDefault();
  void save();
});
