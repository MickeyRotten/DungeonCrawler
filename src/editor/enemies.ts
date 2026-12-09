// The Enemies page: change any enemy's name, map letter, picture, size, fighting numbers and
// lines, make new ones and delete ones no level uses. Save writes src/data/enemies.json.

import { picker } from './art';
import { breathEditor } from './breath';
import { el, field, numberBox, problemList, roster } from './forms';
import { ENEMY_LIMITS, RESERVED_CHARS, enemyProblems, type EnemyDef } from './game-data';
import { levelsUsing, renameLetters } from './levels';
import { changed, live, onChange, registerDataPage, saveData, say } from './store';

const $ = (id: string) => document.getElementById(id)!;

/** The enemies as last saved, to see what changed (new letters, new enemies). */
let saved: Record<string, EnemyDef> = structuredClone(live.enemies);
let dirty = false;
let selected = Object.keys(live.enemies)[0] ?? '';

const NUMBERS: { key: keyof typeof ENEMY_LIMITS; label: string; help: string; step: number; scale?: number }[] = [
  { key: 'morale', label: 'Morale (health)', help: 'Damage she can take before she runs away.', step: 1 },
  { key: 'damage', label: 'Damage', help: 'Morale you lose when her blow lands.', step: 1 },
  { key: 'attackTime', label: 'Wind-up (seconds)', help: 'How long her attack bar takes to fill before the blow lands. Lower is faster and harder.', step: 0.05 },
  { key: 'parryWindow', label: 'Parry window (seconds)', help: 'The marked end of her bar: swing in it to parry, step away in it to dodge. Bigger is easier.', step: 0.01 },
  { key: 'pauseMin', label: 'Shortest pause (seconds)', help: 'Her pause after each attack is a random time between the shortest and longest. Make them the same for a steady rhythm.', step: 0.05 },
  { key: 'pauseMax', label: 'Longest pause (seconds)', help: 'See the shortest pause.', step: 0.05 },
  { key: 'stagger', label: 'Stagger pips', help: 'Parries it takes to stagger her. Shown as pips under her bar.', step: 1 },
  { key: 'moveEvery', label: 'Step time (seconds)', help: 'Time between her steps when she chases you. Lower is faster.', step: 0.05 },
];

function touch() {
  dirty = true;
  changed();
  list();
  check();
}

function list() {
  roster(
    $('enemy-list'),
    Object.entries(live.enemies).map(([id, e]) => ({ id, name: e.name, img: e.img, char: e.char, bad: enemyProblems(id, live.enemies, live.npcs).length > 0 })),
    selected,
    (id) => {
      selected = id;
      list();
      form();
    },
  );
  $('enemy-save').textContent = dirty ? 'Save enemies •' : 'Save enemies';
}

function check() {
  problemList($('enemy-problems'), selected ? enemyProblems(selected, live.enemies, live.npcs) : []);
}

function form() {
  const box = $('enemy-form');
  const e = live.enemies[selected];
  if (!e) {
    box.replaceChildren(el('p', { textContent: 'No enemies yet. Make one with New enemy.' }));
    return;
  }
  const name = el('input', { value: e.name, spellcheck: false });
  name.addEventListener('input', () => {
    e.name = name.value;
    touch();
  });
  const char = el('input', { value: e.char, maxLength: 1, size: 2, spellcheck: false, className: 'char' });
  char.addEventListener('input', () => {
    e.char = char.value;
    touch();
  });

  const art = picker({
    label: 'Picture',
    kind: 'sprite',
    value: () => e.img,
    set: (p) => {
      e.img = p;
      touch();
    },
    height: () => e.height,
    onError: say,
  });
  const breath = breathEditor({
    img: () => e.img,
    value: () => e.breath,
    set: (b) => {
      e.breath = b;
      touch();
    },
  });
  const size = el('input', { type: 'range', min: String(ENEMY_LIMITS.height.min), max: String(ENEMY_LIMITS.height.max), step: '0.05', value: String(e.height) });
  const sizeNum = numberBox(() => e.height, () => {}, { ...ENEMY_LIMITS.height, step: 0.05 });
  const setSize = (v: number) => {
    e.height = v;
    size.value = String(v);
    sizeNum.value = String(v);
    art.refresh();
    touch();
  };
  size.addEventListener('input', () => setSize(size.valueAsNumber));
  sizeNum.addEventListener('input', () => Number.isFinite(sizeNum.valueAsNumber) && setSize(sizeNum.valueAsNumber));

  const bump = el('textarea', { value: e.bump.join('\n'), rows: 4 });
  bump.addEventListener('input', () => {
    e.bump = bump.value.split('\n');
    touch();
  });
  const death = el('input', { value: e.death });
  death.addEventListener('input', () => {
    e.death = death.value;
    touch();
  });

  const kickable = el('input', { type: 'checkbox', checked: e.kickable });
  kickable.addEventListener('change', () => {
    e.kickable = kickable.checked;
    touch();
  });

  const del = el('button', { type: 'button', textContent: 'Delete this enemy', className: 'danger' });
  del.onclick = () => remove(selected);

  box.replaceChildren(
    el('div', { className: 'cols' },
      el('div', {},
        field('Name', name),
        field('Letter on the level map', char, `One letter or digit, different from everyone else's. ${RESERVED_CHARS.join(' ')} are taken by the map itself. Changing it updates your levels when you save.`),
        el('div', { className: 'field' }, el('label', { textContent: 'Picture' }), art.el, el('small', { textContent: 'A PNG with a see-through background looks best. The box shows her in a corridor.' })),
        el('div', { className: 'field' }, el('label', { textContent: 'Size' }), el('div', { className: 'inline' }, size, sizeNum), el('small', { textContent: 'How tall she stands: 1 is the full height of the corridor.' })),
        el('div', { className: 'field' }, el('label', { textContent: 'Breathing' }), breath.el, el('small', { textContent: 'The red ovals are the parts of her chest that grow and rise as she breathes in; the faint outline round each is how far the picture around it gives way. Click one to pick it, drag it to move it, drag its white handles to make it wider or taller. Up to 4 ovals. Strength is how deeply she breathes, Jiggle how much they wobble when she moves or is hit; 0 turns either off.' })),
      ),
      el('div', {},
        ...NUMBERS.map((n) => {
          const lim = ENEMY_LIMITS[n.key];
          return field(n.label, numberBox(() => e[n.key], (v) => {
            e[n.key] = v;
            touch();
          }, { min: lim.min, max: lim.max, step: n.step, scale: n.scale }), n.help);
        }),
        field('Kickable', kickable, 'Ticked: a kick shoves her back a tile. Unticked: a kick does nothing to her until she is staggered (then she flies like anyone).'),
      ),
    ),
    field('When you walk into her', bump, 'One line per row; the game picks one at random.'),
    field('When she runs away', death),
    el('ul', { className: 'formproblems', id: 'enemy-problems' }),
    el('div', { className: 'formfoot' }, del),
  );
  check();
}

/** A new enemy, starting as a copy of the one selected so the numbers are sensible. */
function make() {
  const base = live.enemies[selected] ?? Object.values(live.enemies)[0];
  const taken = [...RESERVED_CHARS, ...Object.values(live.enemies).map((e) => e.char), ...Object.values(live.npcs).map((n) => n.char)];
  const char = [...'ABDEFHIJKLMNOPQRTUWXYZ0123456789'].find((c) => !taken.includes(c)) ?? '';
  let n = 1;
  while (live.enemies[`enemy-${n}`]) n++;
  const id = `enemy-${n}`;
  live.enemies[id] = {
    ...(base ? structuredClone(base) : { img: '', height: 0.7, morale: 12, damage: 2, attackTime: 0.5, parryWindow: 0.15, pauseMin: 1, pauseMax: 1.2, stagger: 3, kickable: true, moveEvery: 1 }),
    name: 'New Enemy',
    char,
    bump: ['She eyes you warily.'],
    death: 'She turns tail and runs.',
  };
  selected = id;
  touch();
  form();
}

function remove(id: string) {
  const e = live.enemies[id];
  const letters = new Set([e.char, saved[id]?.char].filter(Boolean) as string[]);
  const used = [...letters].flatMap((c) => levelsUsing(c));
  if (used.length) {
    say(`${e.name} is still in ${used.join(', ')}. Take her off those levels first.`);
    return;
  }
  if (!confirm(`Delete ${e.name || 'this enemy'}? (It is gone for good once you save.)`)) return;
  delete live.enemies[id];
  selected = Object.keys(live.enemies)[0] ?? '';
  touch();
  form();
}

/** A short, safe name for the data file, from her name. */
function slug(name: string, taken: string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'enemy';
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

async function save(): Promise<boolean> {
  const bad = Object.keys(live.enemies).find((id) => enemyProblems(id, live.enemies, live.npcs).length);
  if (bad) {
    selected = bad;
    list();
    form();
    say(`Fix the problems with ${live.enemies[bad].name || 'this enemy'} first.`);
    return false;
  }
  // Tidy the text, and give new enemies a file name from their own name.
  const out: Record<string, EnemyDef> = {};
  for (const [id, e] of Object.entries(live.enemies)) {
    const key = id in saved ? id : slug(e.name, [...Object.keys(out), ...Object.keys(saved), ...Object.keys(live.npcs), 'player', 'stairs', 'chest']);
    out[key] = { ...e, name: e.name.trim(), bump: e.bump.map((l) => l.trim()).filter(Boolean), death: e.death.trim() };
    if (id === selected) selected = key;
  }
  // Letters that changed: the levels follow.
  const renames = new Map<string, string>();
  for (const [id, e] of Object.entries(out)) if (saved[id] && saved[id].char !== e.char) renames.set(saved[id].char, e.char);
  try {
    await saveData('enemies.json', out);
    const touched = renames.size ? await renameLetters(renames) : [];
    live.enemies = out;
    saved = structuredClone(out);
    dirty = false;
    changed();
    list();
    form();
    say(touched.length ? `Saved the enemies, and updated their letters in ${touched.join(', ')}.` : 'Saved the enemies.');
    return true;
  } catch (e) {
    say(`Couldn't save the enemies: ${e instanceof Error ? e.message : e}`);
    return false;
  }
}

export const enemiesUnsaved = () => dirty;
export function showEnemies() {
  list();
  form();
}

registerDataPage({ label: 'enemies', unsaved: () => dirty, save });
$('enemy-new').onclick = make;
$('enemy-save').onclick = () => void save();
window.addEventListener('keydown', (ev) => {
  if ($('page-enemies').hidden || !(ev.ctrlKey || ev.metaKey) || ev.key.toLowerCase() !== 's') return;
  ev.preventDefault();
  void save();
});
// A renamed person can clash with an enemy's letter: keep the warnings current.
onChange(() => {
  if (!$('page-enemies').hidden) check();
});
