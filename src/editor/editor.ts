// The editor (editor.html, open it with `npm run editor`): five pages behind tabs.
//   Levels   draw floors from blocks and place things on them        (levels.ts)
//   Blocks   the 3 × 3 blocks levels are drawn with                  (blocks.ts)
//   Enemies  every enemy's name, letter, picture, size, numbers, lines (enemies.ts)
//   NPCs     the people you meet: name, picture, size                (npcs.ts)
//   Tiles    tilesets: the pictures for walls, floor and ceiling     (tiles.ts)
// The page shown is kept in the address (#enemies), so a reload stays on it.

import { loadPictures } from './art';
import { blocksUnsaved, showBlocks } from './blocks';
import { enemiesUnsaved, showEnemies } from './enemies';
import { levelUnsaved, showLevels } from './levels';
import { npcsUnsaved, showNpcs } from './npcs';
import { tilesUnsaved, showTiles } from './tiles';

const PAGES: Record<string, () => void> = { levels: showLevels, blocks: showBlocks, enemies: showEnemies, npcs: showNpcs, tiles: showTiles };

function show(page: string) {
  if (!(page in PAGES)) page = 'levels';
  for (const name of Object.keys(PAGES)) {
    document.getElementById(`page-${name}`)!.hidden = name !== page;
    document.querySelector(`.tabs [data-page="${name}"]`)!.setAttribute('aria-selected', String(name === page));
  }
  PAGES[page]();
}

for (const tab of document.querySelectorAll<HTMLButtonElement>('.tabs [data-page]')) {
  tab.onclick = () => {
    history.replaceState(null, '', `#${tab.dataset.page}`);
    show(tab.dataset.page!);
  };
}

window.addEventListener('hashchange', () => show(location.hash.slice(1)));

window.addEventListener('beforeunload', (ev) => {
  if (levelUnsaved() || blocksUnsaved() || enemiesUnsaved() || npcsUnsaved() || tilesUnsaved()) ev.preventDefault();
});

void loadPictures().then(() => show(location.hash.slice(1)));
show(location.hash.slice(1));
