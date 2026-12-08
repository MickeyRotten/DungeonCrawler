import { describe, expect, test } from 'vitest';
import { Game } from '../src/game/game';
import { parseLevel } from '../src/world/level';

// Two floors joined by stairs: down from the end of the first, up from the start of the second.
const first = parseLevel(`name: Top\nfacing: E\nexit: 4,2 to 02.txt 2,2\nmap:\n#####\n#@.>#\n#####`);
const second = parseLevel(`name: Bottom\nexit: 2,2 to 01.txt 4,2\nmap:\n#####\n#<.C#\n#####`);
const dungeon = () => new Game(first, {}, { floors: { '01.txt': first, '02.txt': second }, start: '01.txt' });
const where = (g: Game) => [g.s.floor, g.player.x, g.player.z];

describe('floors', () => {
  test('linked stairs take you to the other floor, in front of the stairs up leading back, facing away', () => {
    let changed = 0;
    const g = new Game(first, { floorChanged: () => changed++ }, { floors: { '01.txt': first, '02.txt': second }, start: '01.txt' });
    g.step(0);
    g.step(0);
    expect(where(g)).toEqual(['02.txt', 2, 1]);
    expect(g.s.facing).toBe(1);
    expect(g.s.level.name).toBe('Bottom');
    expect(g.s.log[0]).toMatch(/down to Bottom/);
    expect(changed).toBe(1);
    expect(g.s.over).toBeNull();
  });

  test('a floor is as you left it when you come back, and morale goes with you', () => {
    const g = dungeon();
    g.step(0);
    g.step(0); // down, arriving next to the chest
    g.s.morale = 5;
    g.step(0); // open the chest
    expect(g.s.entities.some((e) => e.kind === 'chest')).toBe(false);
    const healed = g.s.morale;
    g.turn(true);
    g.turn(true);
    g.step(0); // walk into the stairs up: back up, onto the stairs down
    expect(where(g)).toEqual(['01.txt', 3, 1]);
    expect(g.s.seen[1 * 5 + 1]).toBe(true); // the top floor's map is still there
    g.step(0);
    g.turn(true);
    g.turn(true);
    g.step(0); // down again
    expect(g.s.floor).toBe('02.txt');
    expect(g.s.entities.some((e) => e.kind === 'chest')).toBe(false);
    expect(g.s.morale).toBe(healed);
  });

  test('stairs down that lead nowhere are the way out; stairs up that lead nowhere go nowhere', () => {
    const out = new Game(parseLevel(`facing: E\nmap:\n#####\n#@.>#\n#####`));
    out.step(0);
    out.step(0);
    expect(out.s.over).toBe('win');
    const stuck = new Game(parseLevel(`facing: E\nmap:\n#####\n#@.<#\n#####`));
    stuck.step(0);
    stuck.step(0);
    expect(stuck.s.over).toBeNull();
    expect(stuck.s.log[0]).toMatch(/blocked/);
  });

  test('a floor without a player start starts by its stairs (trying it from the editor)', () => {
    const g = new Game(second);
    expect([g.player.x, g.player.z, g.s.facing]).toEqual([2, 1, 1]);
  });

  test('stairs up climb the way their climb line says, and only from their foot', () => {
    // Stairs up in the middle of a crossing, climbing north: their foot is the tile south.
    const lvl = parseLevel(`climb: 3,3 N\nmap:\n#####\n##.##\n#.<.#\n##@##\n#####`);
    const g = new Game(lvl);
    g.turn(false);
    g.turn(false); // face north
    g.step(0);
    expect(g.s.log[0]).toMatch(/blocked/); // walked into the foot: they lead nowhere
    expect([g.player.x, g.player.z]).toEqual([2, 3]);
    const side = new Game(parseLevel(`climb: 3,3 N\nfacing: E\nmap:\n#####\n##.##\n#@<.#\n##.##\n#####`));
    side.step(0);
    expect(side.s.log[0]).toMatch(/other way/);
  });
});
