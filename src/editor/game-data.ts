// Everything the editor uses from the game comes through here.
//
// When the editor saves a level or data file, the dev server tells only the game page, which
// reloads (see hotUpdate in vite.config.ts). Should a change reach the editor anyway, this
// module takes it and nothing reloads: the editor already holds the new values (store.ts),
// and no unsaved work on another page is lost.

export * from '../data/data';
export { blockDefProblems, blockTiles, distinctTurns, makeBlocks, makeThings, readBlock, rowsToTiles, thingByChar, tilesToRows, turnTiles, type BlockPiece, type Thing } from '../world/catalog';
export { atlasLayout, composeAtlas } from '../render/atlas';
export { BLOCK, DEFAULT_LIGHT, DEFAULT_VISIBILITY, blockProblems, firstFloor, formatLevel, isExitKind, parseLevel, stairsFoot, stairsWay, type Climb, type Dir, type Exit, type Light } from '../world/level';
export { lampsOf, tileLight, toSrgb, linearColor } from '../world/lighting';

if (import.meta.hot) {
  import.meta.hot.accept(['../data/data', '../world/catalog', '../world/level', '../world/lighting', '../render/atlas'], () => {});
}
