# Monochrome Crawler

A first-person, grid-based dungeon crawler crossed with a sliding-block puzzle, built for the browser
with TypeScript, three.js and Vite. The full design lives in the design brief (a Claude Doc).

## Playing

- **First person:** W/S move, A/D strafe, Q/E turn, F attack, Space block, walk into things to interact.
- **Combat:** an enemy next to you winds up her blow with a bar above her head (pinned to the screen edge when she is beside or behind you). The striped end of the bar is the window. Space there blocks most of the damage; for 2 s after, your next hit counts double, or Space again shield-bashes her back a tile (into a wall: 1 damage and stunned for 1.5 s). Stepping away inside the window dodges cleanly; stepping away any earlier gives her a free hit. Blocking too early fumbles the shield for a moment. Your health is morale.
- **Map view (M):** the world pauses and the camera rises to a flat diagram of the board. A/D or the
  arrow keys choose where the spare goes in, Q/E turn it, F pushes, R resets the level, M goes back.

## What is here so far

- `src/main.ts` – starts the game and connects the pieces below.
- `src/game/` – game rules (walking, fighting, enemy AI, the map view) and all text and numbers (`content.ts`).
- `src/render/view.ts` – the three.js view: corridors, paper-doll sprites, the map diagram and sliding blocks.
- `src/ui/hud.ts` – morale, message log, dialogue, pop-up words and end screen.
- `src/ui/bars.ts` – the enemies' attack bars.
- `public/img/` – images copied from the prototype. `reference/prototype.html` is the original prototype, kept for reference.
- `src/puzzle/` – the puzzle rules, with no graphics:
  - `blocks.ts` – block shapes (straight, turn, T-junction, crossroads) and rotation.
  - `board.ts` – the board, pushing a row or column, and how things on it ride along or wrap around.
  - `level.ts` – reads level files.
  - `solver.ts` – finds the fewest pushes that open a path to the stairs.
- `src/levels/` – level files, drawn as text (see the top of `level.ts` for the format).
- `debug.html` and `src/debug/` – a flat test page for trying the puzzle rules by hand.
- `tests/` – automatic checks. They include a check that **every level can be solved** within its push limit.

## Commands

```bash
npm install
```

```bash
npm run dev
```

Starts the game at http://localhost:5173 (the puzzle test page is at /debug.html).

```bash
npm run build
```

Runs the tests, checks the types and builds the game into `dist/`. The build stops if any level cannot be solved.
