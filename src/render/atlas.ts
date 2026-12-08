// A tileset's atlas: all its pictures (wall, floor, ceiling, ...) in one image, so the game
// can draw a whole floor with one texture in one go. The editor makes it when a tileset is
// saved (composeAtlas) and the game reads parts of it (cellUV).
//
// The pictures sit in a grid, in the order of TILE_SLOTS. Each one is surrounded by a border
// of itself, wrapped round as if it repeated. When the picture is shrunk for the far distance
// the graphics card blends in a little of the pixels next to it, and this way those are
// pixels of the same picture, not of its neighbour, so no seams show.

/** How the atlas for `count` pictures is laid out, in pixels. */
export function atlasLayout(count: number) {
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  // Big pictures, but never an atlas wider than 4096: some graphics cards can't take more.
  const cell = cols <= 3 ? 1024 : 512;
  const pad = cell / 32;
  const step = cell + 2 * pad;
  return { cols, rows, cell, pad, step, width: cols * step, height: rows * step };
}

/** Where picture `slot` is in the atlas, as texture coordinates (0 to 1; v counts up from the bottom). */
export function cellUV(count: number, slot: number) {
  const l = atlasLayout(count);
  const x = (slot % l.cols) * l.step + l.pad;
  const y = Math.floor(slot / l.cols) * l.step + l.pad;
  return { u0: x / l.width, u1: (x + l.cell) / l.width, v0: 1 - (y + l.cell) / l.height, v1: 1 - y / l.height };
}

/** Draws the atlas from the pictures, in slot order. */
export function composeAtlas(pictures: CanvasImageSource[]): HTMLCanvasElement {
  const l = atlasLayout(pictures.length);
  const c = document.createElement('canvas');
  c.width = l.width;
  c.height = l.height;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  pictures.forEach((pic, i) => {
    const x = (i % l.cols) * l.step;
    const y = Math.floor(i / l.cols) * l.step;
    g.save();
    g.beginPath();
    g.rect(x, y, l.step, l.step);
    g.clip();
    // The picture, and around it the edges of its copies above, below and to the sides.
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) g.drawImage(pic, x + l.pad + dx * l.cell, y + l.pad + dy * l.cell, l.cell, l.cell);
    }
    g.restore();
  });
  return c;
}
