// The retro look's settings: the "virtual screen" the 3D is drawn on, the PS1 way of drawing
// it, and the TV it is shown on. Brought over from unhomely, where every setting is explained
// at more length (its src/settings.js). C in the game (or the CRT button on a touch screen)
// switches the whole look on and off; the choice is remembered.

/** Whether the retro look is on the first time the game is played (after that it's remembered). */
export const RETRO_DEFAULT = true;

/**
 * The virtual screen: the 3D is first drawn on a small picture this many pixels tall (its width
 * follows the view's shape), like the picture an old console sent to a TV. Then the TV below
 * turns it into what reaches the real screen. Lower is blockier.
 */
export const PICTURE_HEIGHT = 600;

/** The PS1's wobble and warped textures (see ps1.ts). */
export const PS1 = {
  snap: 1, // how firmly the corners of shapes snap to a coarse grid: 0 = smooth, 1 = like the PS1
  snapGrid: 240, // the grid's rows (the PS1: 240); fewer = coarser, bigger hops
  affine: 1, // how much textures swim across big surfaces, as the PS1's did: 0 = not at all, 1 = fully
};

/** The TV. Distances are in pixels of the virtual screen. */
export const CRT_SCREEN = {
  // 1. the signal: the picture as it comes down a composite cable
  smear: 0.6, // brightness blurred sideways (0 = razor sharp)
  bleed: 2.5, // colour blurred sideways, much more than brightness
  chroma: 0.5, // the colour arrives this many pixels late, a little right of its shape
  ghost: 0, // a faint echo of the picture to its right, 0..0.5 (a bad cable)
  ghostAt: 12, // how far right the echo sits
  grain: 0.05, // noise in the signal, 0..1
  jitter: 0.15, // every line wobbles sideways by up to this much, every frame
  // signal trouble: what a full kick (getting hit) does. a kick settles on its own
  tear: 30, // bands of lines jump sideways by up to this much
  slices: 10, // how many bands the picture tears into
  snow: 0.3, // extra noise
  slip: 5, // the colour slips this much further behind
  roll: 0.06, // the picture loses its vertical hold and rolls by this much of the screen
  settle: 2.5, // how fast a kick settles: strength lost per second
  // the phosphors: what's on screen fades away instead of vanishing
  linger: 0.06, // seconds until a glow is almost gone. a real TV: about 0.05
  lingerColour: 1, // 1: like real phosphors, green lingers longest and blue the shortest
  // 2. the tube face, and the electron beam that draws the picture in lines
  curve: 0.6, // how much the glass bulges (0 = flat, 1 = a strongly curved old TV)
  corner: 0.04, // how round the tube's corners are
  overscan: 0, // how much of the picture's edge the TV hides, 0..0.1
  lines: 300, // how many lines the beam draws. fewer than the picture's rows makes them visible
  //             (300 = each line blends two rows; old consoles: 240)
  spotDark: 0.25, // the beam's thickness where the picture is dark (in line spacings): thin lines
  spotBright: 0.42, // ... and where it's bright: thick lines that fill the gaps
  // the three beams (red, green, blue) should land in the same place
  convergeX: 0.4, // red slides right of green by this much, blue left (a colour fringe on edges)
  convergeY: 0, // ... and red down, blue up
  convergeEdge: 0.6, // how much further apart they are at the screen's edges
  convergeDrift: 0, // they wander apart and back by up to this much, slowly
  purity: 0, // the tube is magnetised: blotches of wrong colour, 0..1
  degaussTime: 1.8, // degaussing: how long the picture takes to settle, seconds
  wobble: 1, // ... and how violent it is
  // 3. the mask the beams shine through
  mask: 1, // 0 = stripes (aperture grille), 1 = slots (most TVs), 2 = dots (shadow mask)
  maskSize: 3, // how wide one red-green-blue group is, in real screen pixels (3 is the finest)
  maskDark: 0.5, // how much of the other colours gets through (1 = no mask at all)
  maskLight: 1.5, // how much brighter a colour's own stripe glows, making up for the dark ones
  // 4. the glass
  diffusion: 0.1, // a soft haze: light scattering a short way in the glass, 0..1
  halation: 0.08, // the halo around bright things
  glowSize: 4, // how far the halo spreads
  vignette: 0.3, // less light toward the corners, 0..1
  brightness: 1.3, // the whole picture's brightness. dark tones come out darker, as on a real CRT
  knee: 0.6, // light above this rolls off softly toward white instead of being cut off, so the mask
  //            doesn't flatten light skin and highlights (1 = a hard cut, as in unhomely)
};

export type CrtScreen = typeof CRT_SCREEN;
