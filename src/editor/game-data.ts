// Everything the editor uses from the game comes through here.
//
// When the editor saves a data file (src/data/*.json), the dev server tells every open page
// that the file changed. The game page reloads to pick it up. The editor already holds the
// new values (see store.ts), so this module takes the news and nothing reloads: no unsaved
// work on another page is lost.

export * from '../data/data';
export { BLOCKS, blockTiles, distinctTurns, makeThings, readBlock, thingByChar, type BlockPiece, type Thing } from '../world/catalog';
export { BLOCK, blockProblems, formatLevel, parseLevel, type Dir } from '../world/level';

if (import.meta.hot) {
  import.meta.hot.accept(['../data/data', '../world/catalog', '../world/level'], () => {});
}
