// The fight's HTML layer: the timeline of who acts next along the top, your own gauge
// under your morale, and the command menu: Attack (then pick who), Defend, Flee. Nothing
// is drawn over the enemies, except while you pick who to hit: an arrow bobs over her
// head, the others dim, and the menu names her.
//
// Keys: W/S (or up/down) move through the commands, A/D or Q/E (left/right) pick a target,
// F or Enter chooses, Esc or Space goes back from picking a target. Clicking a command
// chooses it; clicking an enemy, when it's your turn, attacks her.

import { SPRITES } from '../game/content';
import type { Fight } from '../game/fight';
import type { View } from '../render/view';

const $ = (id: string) => document.getElementById(id)!;

const COMMANDS = ['attack', 'defend', 'flee'] as const;
type Command = (typeof COMMANDS)[number];

/** What the player is choosing: a command, or (after Attack) who to hit. */
const menu = { step: 'command' as 'command' | 'target', cmd: 0, target: 0 };
let wasReady = false;

/** Start a fight's interface afresh. */
export function resetFightUi() {
  menu.step = 'command';
  menu.cmd = 0;
  menu.target = 0;
  wasReady = false;
  $('tl').innerHTML = '';
  delete $('tl').dataset.k;
}

function choose(f: Fight, c: Command) {
  if (!f.ready) return;
  if (c === 'attack') {
    // With one enemy there's nobody to pick: hit her.
    if (f.foes.length === 1) f.attack(f.foes[0].id);
    else {
      menu.step = 'target';
      menu.target = Math.min(menu.target, f.foes.length - 1);
    }
  } else if (c === 'defend') f.defend();
  else f.flee();
}

/** A key in a fight (already mapped to a letter, as in main.ts). */
export function fightKey(f: Fight, k: string) {
  if (!f.ready) return;
  if (menu.step === 'command') {
    if (k === 'w') menu.cmd = (menu.cmd + COMMANDS.length - 1) % COMMANDS.length;
    else if (k === 's') menu.cmd = (menu.cmd + 1) % COMMANDS.length;
    else if (k === 'f') choose(f, COMMANDS[menu.cmd]);
    return;
  }
  const n = f.foes.length;
  if (k === 'a' || k === 'q') menu.target = (menu.target + n - 1) % n;
  else if (k === 'd' || k === 'e') menu.target = (menu.target + 1) % n;
  else if (k === 'f') {
    f.attack(f.foes[menu.target].id);
    menu.step = 'command';
  } else if (k === 'esc' || k === 'b') menu.step = 'command';
}

/** Clicks on the menu and on the enemies. Set up once. */
export function wireFightUi(fight: () => Fight | null, view: View, canvas: HTMLElement) {
  $('fmenu').addEventListener('click', (ev) => {
    const f = fight();
    const b = (ev.target as HTMLElement).closest('button');
    if (!f || !b) return;
    if (b.dataset.cmd) {
      menu.cmd = COMMANDS.indexOf(b.dataset.cmd as Command);
      menu.step = 'command';
      choose(f, b.dataset.cmd as Command);
    } else if (b.dataset.back) menu.step = 'command';
  });
  canvas.addEventListener('click', (ev) => {
    const f = fight();
    if (!f?.ready) return;
    const r = canvas.getBoundingClientRect();
    const id = view.spriteAt(ev.clientX - r.left, ev.clientY - r.top);
    if (id === null || !f.foe(id)) return;
    menu.step = 'command';
    menu.cmd = 0;
    f.attack(id);
  });
}

/** Draw the fight's interface for this frame. */
export function renderFight(f: Fight, view: View) {
  const ready = f.ready;
  if (ready && !wasReady) {
    // A new turn: back to the command list, on Attack.
    menu.step = 'command';
    menu.cmd = 0;
  }
  wasReady = ready;
  if (menu.target >= f.foes.length) menu.target = Math.max(0, f.foes.length - 1);
  const target = ready && menu.step === 'target' ? f.foes[menu.target] : undefined;
  view.highlight(target?.id ?? null);

  // The arrow over the one you're aiming at.
  const aim = $('aim');
  const head = target ? view.bodyOnScreen(target.id, 0.9) : null;
  aim.hidden = !head;
  if (head) aim.style.transform = `translate(${Math.round(head.x)}px, ${Math.round(head.y)}px) translate(-50%, -100%)`;

  // Your gauge, under your morale.
  ($('atb') as HTMLElement).style.width = `${f.playerGauge * 100}%`;
  $('atbw').classList.toggle('full', ready);

  // The menu.
  const m = $('fmenu');
  m.hidden = !ready;
  m.dataset.step = menu.step;
  m.querySelectorAll<HTMLButtonElement>('button[data-cmd]').forEach((b, i) => b.classList.toggle('sel', menu.step === 'command' && i === menu.cmd));
  const prompt = target ? `Hit ${target.name}? A/D to pick, F to hit, Esc back` : 'Your turn! W/S, then F';
  if ($('fprompt').textContent !== prompt) $('fprompt').textContent = prompt;

  // The timeline: who acts next, left to right.
  const turns = f.timeline(8);
  const key = turns.map((t) => (t.who === 'player' ? 'p' : t.id)).join(',');
  const tl = $('tl');
  if (tl.dataset.k !== key) {
    tl.dataset.k = key;
    tl.innerHTML = '<span class="lbl">Next</span>';
    turns.forEach((t, i) => {
      const chip = document.createElement('span');
      chip.className = `chip${i === 0 ? ' now' : ''}`;
      if (t.who === 'player') {
        chip.classList.add('you');
        chip.textContent = 'You';
      } else {
        const q = f.foe(t.id);
        if (!q) return;
        const img = document.createElement('img');
        img.src = SPRITES[q.kind]!.img;
        img.alt = '';
        const letter = document.createElement('b');
        letter.textContent = q.name.split(' ')[1] ?? '';
        chip.title = q.name;
        chip.append(img, letter);
      }
      tl.append(chip);
    });
  }
}
