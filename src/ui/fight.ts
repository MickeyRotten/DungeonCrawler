// The fight's HTML layer: the hand of cards along the bottom (with your energy, End turn and
// Flee), your block next to your morale, and over each enemy's head her morale (and
// "Stunned" while she is). While
// you pick who a card is for, an arrow bobs over her head and the others dim.
//
// Keys: A/D or Q/E (left/right) move along the hand, 1–4 pick a card straight away, F or
// Enter plays it, Space ends your turn. For a card aimed at one enemy (with several left),
// A/D then pick who, F plays it, Esc or Space goes back. Clicking a card plays it (or, if
// it needs one, then click who); clicking an enemy plays the picked card on her.

import { CARDS, CARD_IDS, FIGHT, type CardId } from '../game/content';
import type { Fight } from '../game/fight';
import type { View } from '../render/view';

const $ = (id: string) => document.getElementById(id)!;

/** Everything in the hand, left to right: the cards, then End turn and Flee. */
const ITEMS = [...CARD_IDS, 'end', 'flee'] as const;
type Item = (typeof ITEMS)[number];
const isCard = (i: Item): i is CardId => i in CARDS;

/** What the player is choosing: something in the hand, or (for a card aimed at one) who. */
const menu = { step: 'hand' as 'hand' | 'target', sel: 0, target: 0 };
let built = false;

/** Start a fight's interface afresh. */
export function resetFightUi() {
  menu.step = 'hand';
  menu.sel = 0;
  menu.target = 0;
  buildHand();
  clearFightUi();
}

/**
 * Take away what the fight drew over the enemies (their plates and the aiming arrow). They
 * are only drawn while a fight goes on, so without this they'd stay as the last frame left them.
 */
export function clearFightUi() {
  const tags = $('ftags');
  tags.replaceChildren();
  delete tags.dataset.k;
  $('aim').hidden = true;
}

/** The hand's buttons, made once from CARDS. */
function buildHand() {
  if (built) return;
  built = true;
  const cards = $('cards');
  CARD_IDS.forEach((id, i) => {
    const c = CARDS[id];
    const b = document.createElement('button');
    b.className = 'card';
    b.dataset.item = id;
    b.innerHTML = `<span class="cost"></span><span class="cn"></span><span class="ct"></span><span class="key">${i + 1}</span>`;
    b.querySelector('.cost')!.textContent = String(c.cost);
    b.querySelector('.cn')!.textContent = c.name;
    b.querySelector('.ct')!.textContent = c.text;
    b.title = `${c.name}: ${c.text} (costs ${c.cost})`;
    cards.append(b);
  });
}

/** Choose something in the hand: play it, or (a card aimed at one, with several to pick from) pick who. */
function choose(f: Fight, item: Item) {
  if (!f.ready) return;
  if (item === 'end') return f.endTurn();
  if (item === 'flee') return f.flee();
  if (!f.canPlay(item)) return;
  if (CARDS[item].target === 'one' && f.foes.length > 1) {
    menu.step = 'target';
    menu.target = Math.min(menu.target, f.foes.length - 1);
  } else f.play(item);
}

/** A key in a fight (already mapped, as in main.ts). */
export function fightKey(f: Fight, k: string) {
  if (!f.ready) return;
  const n = ITEMS.length;
  if (/^[1-9]$/.test(k)) {
    const i = Number(k) - 1;
    if (i >= CARD_IDS.length) return;
    menu.sel = i;
    menu.step = 'hand';
    return choose(f, ITEMS[i]);
  }
  if (menu.step === 'hand') {
    if (k === 'a' || k === 'q') menu.sel = (menu.sel + n - 1) % n;
    else if (k === 'd' || k === 'e') menu.sel = (menu.sel + 1) % n;
    else if (k === 'f') choose(f, ITEMS[menu.sel]);
    else if (k === 'b') f.endTurn();
    return;
  }
  const m = f.foes.length;
  if (k === 'a' || k === 'q') menu.target = (menu.target + m - 1) % m;
  else if (k === 'd' || k === 'e') menu.target = (menu.target + 1) % m;
  else if (k === 'f') {
    f.play(ITEMS[menu.sel] as CardId, f.foes[menu.target].id);
    menu.step = 'hand';
  } else if (k === 'esc' || k === 'b') menu.step = 'hand';
}

/** Clicks on the hand and on the enemies. Set up once. */
export function wireFightUi(fight: () => Fight | null, view: View, canvas: HTMLElement) {
  $('hand').addEventListener('click', (ev) => {
    const f = fight();
    const b = (ev.target as HTMLElement).closest('button');
    if (!f || !b) return;
    if (b.dataset.back) {
      menu.step = 'hand';
      return;
    }
    const item = b.dataset.item as Item | undefined;
    if (!item) return;
    menu.sel = ITEMS.indexOf(item);
    menu.step = 'hand';
    choose(f, item);
  });
  canvas.addEventListener('click', (ev) => {
    const f = fight();
    if (!f?.ready) return;
    const r = canvas.getBoundingClientRect();
    const id = view.spriteAt(ev.clientX - r.left, ev.clientY - r.top);
    if (id === null || !f.foe(id)) return;
    // The picked card, if it hits enemies; otherwise Stab.
    const picked = ITEMS[menu.sel];
    const card: CardId = isCard(picked) && CARDS[picked].damage ? picked : 'stab';
    menu.step = 'hand';
    f.play(card, id);
  });
}

/** Draw the fight's interface for this frame. */
export function renderFight(f: Fight, view: View) {
  const ready = f.ready;
  if (!ready) menu.step = 'hand';
  if (menu.target >= f.foes.length) menu.target = Math.max(0, f.foes.length - 1);
  const picked = ITEMS[menu.sel];
  const target = ready && menu.step === 'target' ? f.foes[menu.target] : undefined;
  view.highlight(target?.id ?? null);

  // A plate over each enemy's head: her morale (a bar and the number), and "Stunned" above
  // it while she is. Made afresh when someone runs off, updated every frame.
  const tags = $('ftags');
  const key = f.foes.map((q) => q.id).join(',');
  if (tags.dataset.k !== key) {
    tags.dataset.k = key;
    tags.replaceChildren(
      ...f.foes.map((q) => {
        const t = document.createElement('div');
        t.className = 'ftag';
        t.dataset.id = String(q.id);
        t.innerHTML = '<div class="fstun">Stunned</div><div class="fhp"><i></i><span></span></div>';
        return t;
      }),
    );
  }
  let aimAt: { x: number; y: number } | null = null;
  tags.querySelectorAll<HTMLElement>('.ftag').forEach((t) => {
    const q = f.foe(Number(t.dataset.id));
    const at = q ? view.bodyOnScreen(q.id, 1) : null;
    t.hidden = !at;
    if (!q || !at) return;
    t.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, -100%)`;
    t.classList.toggle('stunned', q.stunned);
    t.classList.toggle('dim', target !== undefined && q !== target);
    t.querySelector<HTMLElement>('.fhp i')!.style.width = `${(q.morale / q.maxMorale) * 100}%`;
    const txt = `${q.morale}/${q.maxMorale}`;
    const span = t.querySelector('.fhp span')!;
    if (span.textContent !== txt) span.textContent = txt;
    if (q === target) aimAt = { x: at.x, y: at.y - t.offsetHeight - 4 };
  });

  // The arrow over the one you're aiming at, above her plate.
  const aim = $('aim');
  const head: { x: number; y: number } | null = aimAt ?? (target ? view.bodyOnScreen(target.id, 1) : null);
  aim.hidden = !head;
  if (head) aim.style.transform = `translate(${Math.round(head.x)}px, ${Math.round(head.y)}px) translate(-50%, -100%)`;

  // Your block, beside your morale.
  const blk = $('blk');
  const bt = f.block > 0 ? `Block ${f.block}` : '';
  if (blk.textContent !== bt) blk.textContent = bt;

  // The hand.
  const hand = $('hand');
  hand.dataset.step = menu.step;
  hand.classList.toggle('wait', !ready);
  const en = `${f.energy}/${FIGHT.energy}`;
  if ($('energy').textContent !== en) $('energy').textContent = en;
  hand.querySelectorAll<HTMLButtonElement>('button[data-item]').forEach((b) => {
    const item = b.dataset.item as Item;
    b.classList.toggle('sel', ready && item === picked);
    b.classList.toggle('off', !ready || (isCard(item) && !f.canPlay(item)));
  });
  const prompt = !ready
    ? f.phase === 'enemies'
      ? 'Their turn…'
      : ''
    : target
      ? `${CARDS[picked as CardId].name} who? A/D to pick, F to play, Esc back`
      : `Your turn · round ${f.round}`;
  if ($('fprompt').textContent !== prompt) $('fprompt').textContent = prompt;
}
