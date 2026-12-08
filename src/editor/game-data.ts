// Everything the editor uses from the game comes through here.
//
// When the editor saves a level or data file, the dev server tells only the game page, which
// reloads (see hotUpdate in vite.config.ts). Should a change reach the editor anyway, this
// module takes it and nothing reloads: the editor already holds the new values (store.ts),
// and no unsaved work on another page is lost.

export * from '../data/data';
export { BLOCKS, blockTiles, distinctTurns, makeThings, readBlock, thingByChar, type BlockPiece, type Thing } from '../world/catalog';
export { BLOCK, blockProblems, firstFloor, formatLevel, isExitKind, parseLevel, type Dir, type Exit } from '../world/level';

if (import.meta.hot) {
  import.meta.hot.accept(['../data/data', '../world/catalog', '../world/level'], () => {});
}
