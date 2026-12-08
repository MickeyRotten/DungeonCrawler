import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const LEVELS = resolve(import.meta.dirname, 'src/levels');
/** Level file names the editor may write: letters, digits, - and _, ending in .txt. */
const SAFE_NAME = /^[\w-]+\.txt$/;

/**
 * Lets the level editor (editor.html) list and save the files in src/levels while the dev
 * server runs (npm run dev). Nothing of this goes into the built game.
 */
function levelFiles(): Plugin {
  return {
    name: 'level-files',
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
            const chunks: Buffer[] = [];
            for await (const c of req) chunks.push(c as Buffer);
            await writeFile(resolve(LEVELS, file), Buffer.concat(chunks).toString('utf8'));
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
    },
  };
}

// Relative paths so the built game works from any folder (itch.io serves it from a subfolder).
// Only index.html is built: the editor is a tool for the dev server.
export default defineConfig({
  base: './',
  plugins: [levelFiles()],
});
