# Monochrome Crawler

A first-person, grid-based dungeon crawler crossed with a sliding-block puzzle, built for the browser
with TypeScript, three.js and Vite. The full design lives in the design brief (a Claude Doc).

## What is here so far

- `src/puzzle/` – the puzzle rules, with no graphics:
  - `blocks.ts` – block shapes (straight, turn, T-junction, crossroads) and rotation.
  - `board.ts` – the board, pushing a row or column, and how things on it ride along or wrap around.
  - `level.ts` – reads level files.
  - `solver.ts` – finds the fewest pushes that open a path to the stairs.
- `src/levels/` – level files, drawn as text (see the top of `level.ts` for the format).
- `src/debug/` – a flat top-down test page for trying the puzzle rules by hand.
- `tests/` – automatic checks. They include a check that **every level can be solved** within its push limit.

## Commands

```bash
npm install
```

```bash
npm run dev
```

Starts the test page at http://localhost:5173.

```bash
npm run build
```

Runs the tests, checks the types and builds the game into `dist/`. The build stops if any level cannot be solved.
