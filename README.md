# Monochrome Crawler

A first-person, grid-based, real-time dungeon crawler in strict black and white, built for the
browser with TypeScript, three.js and Vite. The full design lives in the design brief (a Claude Doc).

## Playing

- **Moving:** W/S move, A/D strafe, Q/E turn, walk into things to talk, open or fight.
- **Combat (cards, in rounds):** walk into an enemy, or let one catch you, and a fight starts in a 3 × 3 room built from the floor's tileset, against 1–3 enemies of her kind picked at random. You go first. Each turn you have **3 energy**, and every card costs 1. For now there's no deck: all four cards are always in your hand. **Stab** does 6 to one enemy, **Slash** 3 to every enemy, **Kick** 2 to one with a 50% chance to stun her (she skips her next turn), and **Defend** gives 5 **block**, which soaks up damage before your morale does and is gone when your next turn starts. Once your energy runs out (or you press **End turn**) each enemy attacks in turn, then a new round starts. **Flee** has a 50% chance to get you away to the map, where she stands dazed for 3 s; otherwise your turn is over. Keys: A/D (or Q/E, ←/→) move along the hand, 1–4 pick a card, F or Enter plays it, Space ends your turn; a card aimed at one enemy then asks who (A/D, F, Esc back). Or click a card, then click an enemy. Over each enemy's head is her morale (a bar and the number), with "Stunned" above it while she is. The card numbers are in `CARDS` in `src/game/content.ts`; an enemy at 0 morale runs off. Win and the enemy you met leaves the map; lose and the game is over. On the map, enemies notice you when they're right next to you (diagonals too, so just round a corner counts) or in a straight, open line within 5 tiles; they follow you around corners, but give up the chase after 3 s without seeing you. Your health is morale. The game always shows in a 4:3 frame.
- **Floors:** stairs down and up join the floors. Stairs down are a hole in the floor: step onto them. Stairs up are steps rising into the ceiling: walk into their foot (the front of the steps) to climb; from the side they won't let you. You arrive on the other floor at the stairs leading back: on top of stairs down, or in front of stairs up, facing away. Each floor stays as you left it: beaten enemies stay gone, opened chests stay open, the map stays drawn. Your morale comes with you. Stairs down that lead nowhere are the way out of the dungeon and win the game.
- **Retro look (C):** on at first, the 3D is drawn the PS1's way (corners wobble on a coarse grid, textures swim) on a small picture, which a simulated CRT then shows: a composite signal's smear and noise, glowing phosphors, curved glass, visible scanlines, a colour mask, a halo round bright things. Getting hit tears the signal for a moment. C (or the CRT button on a touch screen) switches it off and on, and the game remembers. Only the 3D view goes through the TV; the HUD, menus and dialogue stay sharp on top of it.
- **Map (M):** the world pauses and shows a plan of every tile you have seen so far, plus how many treasures are still hidden. M or Esc closes it.

## What is here so far

- `src/main.ts` – starts the game and connects the pieces below.
- `src/data/` – the game's editable content as plain data files: `enemies.json` (every enemy's name, map letter, picture, size, breathing, numbers and lines), `npcs.json` (Varena's name, picture, size and breathing), `blocks.json` (the 3 × 3 blocks levels are drawn with) and `tilesets.json` (each tileset's wall, floor and ceiling pictures, and its atlas). The editor writes them; `data.ts` holds the rules they must follow.
- `src/world/catalog.ts` – the blocks levels are built from (from `blocks.json`, turned any way), and the list of things that can stand on a map (player start, stairs, chests, plus every enemy and person from `src/data/`). The game and the editor both read it.
- `src/world/level.ts` – the tile map: reads and writes level files and works out walking distances.
- `editor.html`, `src/editor/` – the editor (see below). It only runs with the dev server and isn't part of the built game.
- `src/game/` – game rules (walking, enemy AI, what you have seen), fights (`fight.ts`: the card fight and its room) and all text and numbers (`content.ts`).
- `src/render/view.ts` – the three.js view: corridors and paper-doll sprites. Each floor's walls, floor and ceiling are one mesh cut from its tileset's atlas, so the whole floor is drawn in one go.
- `src/render/crt/` – the retro look's TV, brought over from unhomely: `settings.ts` (every setting, with a comment: the picture's size, the PS1 wobble, and the TV's signal, phosphors, tube, mask and glass), `shaders.ts` (one shader per stage of a real tube) and `crt.ts` (runs them every frame). `src/render/ps1.ts` makes the world and sprites wobble and swim the PS1's way.
- `src/render/breath.ts` – breathing and jiggle: a warp of a sprite's picture inside the ovals marked on her chest, used by both the game's shader and the editor's preview.
- `src/render/atlas.ts` – how a tileset's atlas is laid out, and how the editor makes it.
- `src/ui/hud.ts` – morale, message log, dialogue, the map, pop-up words and end screen.
- `src/ui/fight.ts` – the fight's hand of cards, your block, and the morale plates over the enemies.
- `src/levels/` – level files, one per floor, drawn as text (see the top of `src/world/level.ts` for the format). The game starts on the first file in name order (`01-…`), which needs a player start. Lines like `exit: 2,8 to 02-the-depths.txt 2,2` say where stairs lead (tiles counted from 1, across then down), and lines like `climb: 2,2 N` say which way stairs up climb.
- `tools/maze.mjs` – makes a new maze level to start from.
- `public/img/` – images copied from the prototype. `public/tilesets/` – the tileset atlases the editor makes (don't edit them by hand). `reference/prototype.html` is the original prototype, kept for reference.
- `battle.html`, `src/battle/` – the monster battle prototype (see `npm run battle` below).
- `tests/` – automatic checks, including that every part of the level can be reached.

## Commands

```bash
npm install
```

```bash
npm run dev
```

Starts the game at http://localhost:5173.

```bash
npm run editor
```

Starts the same dev server and opens the editor (http://localhost:5173/editor.html). It has five pages, behind the tabs at the top.

**Levels**

- **Open** a level from `src/levels/`, start a **New** one, or open a level file from anywhere on your computer.
- Set the level's name, its size in 3 × 3 blocks, the way the player starts facing and its **tileset** (the look of its walls, floor and ceiling).
- Pick a block and click or drag on the map to place it. R (or the Turn button) turns it; Shift+R turns it back. Right-click a placed block to turn it where it is.
- Pick a thing and click a floor tile to place it. The player start and Varena can only be in one place, so placing one moves it. Right-click a thing to take it away.
- Hover over the map to see a tile's place (across, down, counted from 1) and, on stairs, where they lead.
- **Stairs between floors:** click stairs with the Stairs down or Stairs up tool (or place new ones) and the Stairs box opens. Pick the floor and the tile they should lead to, then **Link both ways**: stairs the other way (up for down) appear on that tile, leading back, and both floors are saved. **Unlink** takes them away again, as does removing linked stairs and saving. Linked stairs have a white dot on the map.
- **Stairs up** are drawn as steps with an arrow: the way they climb. New ones climb away from an open side; change it with the Climbs buttons in the Stairs box, or R while they are picked. Their foot (the tile in front, where you arrive) must be an empty floor tile, or it's listed as a problem.
- Problems (a corridor running into a wall, a shape that is no block any more, no player start on the first floor, stairs whose other end is missing) are listed at the bottom and framed in red on the map; click one to find it.
- **Save** writes the file into `src/levels/`. **Download** saves a copy anywhere. **Play** opens the game in a new tab with the level as it is now, saved or not, starting on its player start (or on its stairs if it has none); the other floors are the saved ones.
- Ctrl+Z undoes, Ctrl+Y (or Ctrl+Shift+Z) redoes, Ctrl+S saves.
- New enemies from the Enemies page show up in the Things list at once. Play saves any unsaved Blocks, Enemies, NPCs or Tiles changes first (after asking), because the game reads the saved files.

**Blocks**
- Pick a block on the left to change its name or shape: click a tile in the 3 × 3 grid to switch it between wall and floor. Under it you see the ways it can be turned.
- New block makes one. Each block needs its own shape (turned any way), and a name.
- A floor tile in the middle of a block's side, with wall either side of it, is a doorway: on a level it must meet floor in the next block. Floor can't touch the edge of the map.
- Levels keep their tiles, not which block they came from. So if you change the shape of a block a level uses (or delete it), those spots show as problems on the Levels page until you redraw them; the page tells you which levels use a block before you do. New blocks show up in the Levels palette at once. Save blocks writes `src/data/blocks.json`.

**Enemies**
- Pick an enemy on the left to change her name, map letter, picture, size, fighting numbers (morale, damage, step time; the old real-time and ATB numbers stay in the file but aren't shown), lines and breathing (see below). Each box says what it does.
- New enemy makes one, starting as a copy of the one selected. Delete only works once no level uses her.
- Changing a letter changes it in every level file too, when you save.
- Anything wrong (a letter that's taken, a number out of range) is listed in red, and Save waits until it's fixed. Save enemies writes `src/data/enemies.json`.

**NPCs:** Varena's name, picture, size and breathing. Her new name is used in the dialogue box and in what she says.

**Breathing** (on the Enemies and NPCs pages): her picture, breathing and jiggling as she will in the game. The red ovals (up to 4) mark the parts of her chest that grow and rise as she breathes in; the faint outline round each is how far the picture around it gives way. Click an oval to pick it, drag it to move it, drag its white handles to make it wider or taller; Add oval, Copy (a copy beside it, for a pair) and Remove. Strength is how deeply she breathes, Jiggle how much the ovals wobble when she moves or is hit (Bump her tries it); 0 turns either off. Advanced shows the fine-tuning: breath length, growth, lift, reach, and the jiggle's speed, settling, kick and biggest swing. Only values changed from the default are saved. Where ovals overlap, their movements are averaged, not added.

**Tiles:** tilesets. Each level picks one. Pick a tileset on the left to change its name and its pictures for walls, floor, ceiling, stairs down (drawn on the stairs' floor tile, turned so you walk in from its bottom edge) and the steps of stairs up (the floor and ceiling previews show the picture repeated, as in the game). `public/img/stairs-down.jpg` is a stand-in until there's proper art. New tileset starts as a copy of the one selected; Delete only works once no level uses it. Save tilesets writes `src/data/tilesets.json` and, for each tileset whose pictures changed (or whose atlas is out of date, say after a new kind of tile is added), makes its **atlas**: all its pictures in one image in `public/tilesets/`, which the game draws with. The page shows the atlas. Levels that name no tileset use the first one.

**Pictures:** each picture box lists the pictures in `public/img`, or Upload… copies one from your computer into `public/img` (it never replaces a picture already there). Enemies and people look best as PNGs with a see-through background.

```bash
npm run battle
```

Opens the **monster battle prototype** (http://localhost:5173/battle.html), a try-out of a different kind of fight, apart from the game. Your goblin stands in the foreground, seen from behind, against a wild enemy across the fight room (a random one that isn't a goblin; `?foe=goblin` picks one). It uses the game's 3D, retro look (C), breathing, slashes and damage numbers. Each turn you pick one thing and the enemy picks one: **Fight** (four moves, each with a set number of uses), **Bag** (Liquid Courage, +10 morale), **Talk** (she answers with one of her lines and may be flustered: her attack drops) or **Run** (always works if you're faster, half the time if not). Items, talking and running go first; otherwise the faster fighter moves first. Moves hit, miss, or raise or lower attack, guard or speed by stages (shown as ▲ and ▼ by the name). Arrows or WASD move round the menu, Enter, F or Space picks, Esc goes back; a key or click hurries the text along. The numbers, moves and lines are in `src/battle/content.ts` (the back view picture is there too, as `BACK_SPRITES`), the rules in `src/battle/battle.ts` and the page in `src/battle/main.ts`. It only runs with the dev server for now.

```bash
npm run build
```

Runs the tests, checks the types and builds the game into `dist/`.

```bash
npm run maze -- 3
```

Prints a new maze level (here with seed 3; any number gives a different maze). Save it in `src/levels/` and edit it by hand. Optional extra numbers set the size, loops and rooms: `npm run maze -- 3 8 6 4 2` is seed, blocks across, blocks down, loops, rooms.

Levels are drawn in 3 × 3 blocks, which makes them easy to build by hand. Each block is a corridor piece (wall corners, a floor centre, and each edge middle open `.` or closed `#`), an open room (all nine tiles floor, never on the edge of the map) or solid wall. A corridor's open side must meet an open side of the block next to it. If a level breaks these rules, the game still runs but lists the problems in its message log, and the tests fail.
