import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, normalizePath, type Plugin } from 'vite';

const LEVELS = resolve(import.meta.dirname, 'src/levels');
const DATA = resolve(import.meta.dirname, 'src/data');
const ART = resolve(import.meta.dirname, 'public/img');
const ATLASES = resolve(import.meta.dirname, 'public/tilesets');
/** Tileset ids, which name their atlas file. */
const SAFE_ID = /^[\w-]+$/;
/** The data files the editor may write. */
const DATA_FILES = ['enemies.json', 'npcs.json', 'blocks.json', 'tilesets.json'];
/** Picture names the editor may upload. */
const ART_NAME = /^[\w-]+\.(png|jpe?g|webp|gif)$/i;

async function body(req: AsyncIterable<unknown>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}
/** Level file names the editor may write: letters, digits, - and _, ending in .txt. */
const SAFE_NAME = /^[\w-]+\.txt$/;

/**
 * Lets the level editor (editor.html) list and save the files in src/levels, save the data
 * files in src/data, add pictures to public/img and write tileset atlases to public/tilesets while the dev server runs. Nothing of
 * this goes into the built game.
 */
function levelFiles(): Plugin {
  return {
    name: 'level-files',
    // A changed level or data file would normally reload every open page, the editor too,
    // losing its unsaved work. Instead only the game is told, and it reloads itself
    // (see the end of src/main.ts).
    // Runs last, after Vite has added the game's list of level files for a new file.
    hotUpdate: {
      order: 'post',
      handler({ file, modules, timestamp }) {
        if (this.environment.name !== 'client') return;
        if (!file.startsWith(normalizePath(LEVELS) + '/') && !file.startsWith(normalizePath(DATA) + '/')) return;
        if (!/\.(txt|json)$/.test(file)) return;
        const invalidated = new Set<(typeof modules)[number]>();
        for (const mod of modules) this.environment.moduleGraph.invalidateModule(mod, invalidated, timestamp, true);
        this.environment.hot.send({ type: 'custom', event: 'content-changed' });
        return [];
      },
    },
    configureServer(server) {
      server.middlewares.use('/__editor/levels', async (req, res) => {
        try {
          if (req.method === 'GET') {
            const names = (await readdir(LEVELS)).filter((n) => SAFE_NAME.test(n)).sort();
            const files = await Promise.all(names.map(async (file) => ({ file, text: await readFile(resolve(LEVELS, file), 'utf8') })));
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(files));
            return;
          }
          if (req.method === 'POST') {
            const file = new URL(req.url ?? '', 'http://x').searchParams.get('file') ?? '';
            if (!SAFE_NAME.test(file)) throw new Error('bad file name');
            await writeFile(resolve(LEVELS, file), (await body(req)).toString('utf8'));
            res.end('saved');
            return;
          }
          res.statusCode = 405;
          res.end();
        } catch (e) {
          res.statusCode = 400;
          res.end(String(e instanceof Error ? e.message : e));
        }
      });
      server.middlewares.use('/__editor/data', async (req, res) => {
        try {
          const file = new URL(req.url ?? '', 'http://x').searchParams.get('file') ?? '';
          if (req.method !== 'POST' || !DATA_FILES.includes(file)) throw new Error('bad request');
          const text = (await body(req)).toString('utf8');
          JSON.parse(text); // never write a broken file
          await writeFile(resolve(DATA, file), text);
          res.end('saved');
        } catch (e) {
          res.statusCode = 400;
          res.end(String(e instanceof Error ? e.message : e));
        }
      });
      // A tileset's atlas (made by the editor from its pictures): written over the old one,
      // or deleted with the tileset.
      server.middlewares.use('/__editor/atlas', async (req, res) => {
        try {
          const id = new URL(req.url ?? '', 'http://x').searchParams.get('id') ?? '';
          if (!SAFE_ID.test(id)) throw new Error('bad tileset id');
          const path = resolve(ATLASES, `${id}.jpg`);
          if (req.method === 'POST') {
            await mkdir(ATLASES, { recursive: true });
            await writeFile(path, await body(req));
          } else if (req.method === 'DELETE') await rm(path, { force: true });
          else throw new Error('bad request');
          res.end(`tilesets/${id}.jpg`);
        } catch (e) {
          res.statusCode = 400;
          res.end(String(e instanceof Error ? e.message : e));
        }
      });
      server.middlewares.use('/__editor/art', async (req, res) => {
        try {
          if (req.method === 'GET') {
            const names = (await readdir(ART)).filter((n) => ART_NAME.test(n)).sort();
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(names.map((n) => `img/${n}`)));
            return;
          }
          const name = new URL(req.url ?? '', 'http://x').searchParams.get('name') ?? '';
          if (req.method !== 'POST' || !ART_NAME.test(name)) throw new Error('bad picture name');
          // Never replace a picture: add -2, -3, ... to the name if it is taken.
          const taken = new Set(await readdir(ART));
          const dot = name.lastIndexOf('.');
          let final = name;
          for (let n = 2; taken.has(final); n++) final = `${name.slice(0, dot)}-${n}${name.slice(dot)}`;
          await writeFile(resolve(ART, final), await body(req));
          res.end(`img/${final}`);
        } catch (e) {
          res.statusCode = 400;
          res.end(String(e instanceof Error ? e.message : e));
        }
      });
    },
  };
}

// Relative paths so the built game works from any folder (itch.io serves it from a subfolder).
// Only index.html is built: the editor is a tool for the dev server.
export default defineConfig({
  base: './',
  plugins: [levelFiles()],
});
