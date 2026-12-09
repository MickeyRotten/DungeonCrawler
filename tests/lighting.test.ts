import { describe, expect, it } from 'vitest';
import { formatLevel, parseLevel } from '../src/world/level';
import { clearLine, lampsOf, lightAt, linearColor, tileLight, toSrgb } from '../src/world/lighting';

describe('light lines', () => {
  it('reads ambient and lights, with defaults for colour and reach', () => {
    const l = parseLevel(`ambient: 0.3\nlight: 2,2 #40FF80 3\nlight: 4,2\nmap:\n#####\n#@..#\n#####`);
    expect(l.ambient).toBe(0.3);
    expect(l.lights).toEqual([
      { x: 1, z: 1, color: '#40ff80', radius: 3 },
      { x: 3, z: 1, color: '#ffb060', radius: 4 },
    ]);
  });

  it('is fully lit with no lines', () => {
    const l = parseLevel(`map:\n#@#`);
    expect(l.ambient).toBe(1);
    expect(l.lights).toEqual([]);
  });

  it('writes them back the way it reads them', () => {
    const text = formatLevel('T', 2, ['#####', '#@..#', '#####'], [], [], '', [], { ambient: 0.25, lights: [{ x: 1, z: 1, color: '#ff0000', radius: 2.5 }] });
    expect(text).toContain('ambient: 0.25\nlight: 2,2 #ff0000 2.5\n');
    const back = parseLevel(text);
    expect(back.ambient).toBe(0.25);
    expect(back.lights).toEqual([{ x: 1, z: 1, color: '#ff0000', radius: 2.5 }]);
    expect(formatLevel('T', 2, ['#@#'])).not.toContain('ambient');
  });

  it('refuses bad lines', () => {
    expect(() => parseLevel(`ambient: 2\nmap:\n#@#`)).toThrow(/ambient/);
    expect(() => parseLevel(`ambient:\nmap:\n#@#`)).toThrow(/ambient/);
    expect(() => parseLevel(`light: 2,2 red\nmap:\n#@#`)).toThrow(/light must look like/);
    expect(() => parseLevel(`light: 2,2 #ff0000 0\nmap:\n#@#`)).toThrow(/light must look like/);
  });
});

describe('baked light', () => {
  // A light at the west end of a corridor that bends north at its east end.
  const level = parseLevel(`ambient: 0\nlight: 2,4 #ffffff 6\nmap:\n######\n####.#\n####.#\n#....#\n######`);
  const lamps = lampsOf(level.lights);

  it('fades with distance', () => {
    const near = tileLight(level, lamps, 2, 3)[0];
    const far = tileLight(level, lamps, 4, 3)[0];
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
  });

  it('is blocked by walls', () => {
    expect(clearLine(level, 1, 3, 4, 3)).toBe(true);
    expect(clearLine(level, 1, 3, 4, 1)).toBe(false);
    expect(tileLight(level, lamps, 4, 1)).toEqual([0, 0, 0]);
  });

  it('adds the ambient', () => {
    const lit = parseLevel(`ambient: 0.5\nmap:\n#.#`);
    expect(tileLight(lit, [], 1, 0)).toEqual([0.5, 0.5, 0.5]);
  });

  it('lights a wall facing it more than one turned away', () => {
    const tile = { x: 2, z: 3 };
    // The wall south of tile (2,3) faces north; a point on it, lit from the light at (1,3).
    const facing = lightAt(level, lamps, { x: 2, y: 0.5, z: 3.5 }, tile, { x: 0, y: 0, z: -1 })[0];
    const away = lightAt(level, lamps, { x: 2, y: 0.5, z: 3.5 }, tile, { x: 0, y: 0, z: 1 })[0];
    expect(facing).toBeGreaterThan(away);
  });

  it('turns colours to linear and back', () => {
    expect(toSrgb(linearColor('#40ff80'))).toEqual([0x40, 0xff, 0x80]);
  });
});

describe('visibility line', () => {
  it('reads and writes how far you see in the dark', () => {
    expect(parseLevel(`map:\n#@#`).visibility).toBe(3);
    const l = parseLevel(`ambient: 0.2\nvisibility: 4.5\nmap:\n#@#`);
    expect(l.visibility).toBe(4.5);
    expect(formatLevel('T', 2, ['#@#'], [], [], '', [], { ambient: 0.2, visibility: 4.5 })).toContain('visibility: 4.5\n');
    expect(formatLevel('T', 2, ['#@#'], [], [], '', [], { ambient: 0.2, visibility: 3 })).not.toContain('visibility');
    expect(() => parseLevel(`visibility: 0\nmap:\n#@#`)).toThrow(/visibility/);
  });
});
