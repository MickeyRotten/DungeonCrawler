import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { applyPush, cloneState, pushLabel, rotateSpare } from '../src/puzzle/board';
import { parseLevel } from '../src/puzzle/level';
import { SEARCH_DEPTH, reachableArea, solve } from '../src/puzzle/solver';
import { BLOCK } from '../src/puzzle/blocks';

const dir = join(import.meta.dirname, '../src/levels');
const files = readdirSync(dir).filter((f) => f.endsWith('.txt'));

// The guard that keeps every level solvable: the build fails if any level is not.
describe.each(files)('level %s', (file) => {
  const level = parseLevel(readFileSync(join(dir, file), 'utf8'));

  test(`can be solved in at most ${SEARCH_DEPTH} pushes`, () => {
    const solution = solve(level.start);
    expect(solution, `${level.name} has no solution in ${SEARCH_DEPTH} pushes or fewer`).not.toBeNull();
  });

  test('needs at least one push', () => {
    expect(solve(level.start)!.moves.length, `${level.name} can be walked without pushing`).toBeGreaterThan(0);
  });

  test('replaying the solution really reaches the stairs', () => {
    const { moves } = solve(level.start)!;
    let s = cloneState(level.start);
    for (const m of moves) {
      // Put the player where the solver says to stand, then turn the spare and push.
      const p = s.entities.find((e) => e.kind === 'player')!;
      p.x = m.standOn[0] * BLOCK + 1;
      p.z = m.standOn[1] * BLOCK + 1;
      s = applyPush(rotateSpare(s, m.turns), m.push)!;
      expect(s, `push ${pushLabel(m.push)} failed`).not.toBeNull();
    }
    const blockOf = (kind: string) => {
      const e = s.entities.find((en) => en.kind === kind)!;
      return Math.floor(e.z / BLOCK) * s.size + Math.floor(e.x / BLOCK);
    };
    expect(reachableArea(s.size, s.blocks, blockOf('player'))).toContain(blockOf('stairs'));
  });
});

describe('level files', () => {
  const good = readFileSync(join(dir, files[0]), 'utf8');

  test('reject a block with a dead end', () => {
    expect(() => parseLevel(good.replace('spare:\n#.#\n..#\n#.#', 'spare:\n#.#\n#.#\n###'))).toThrow(/straight, turn/);
  });

  test('reject a missing player', () => {
    expect(() => parseLevel(good.replace('@', '.'))).toThrow(/exactly one player/);
  });
});
