import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Relative paths so the built game works from any folder (itch.io serves it from a subfolder).
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        game: resolve(import.meta.dirname, 'index.html'),
        debug: resolve(import.meta.dirname, 'debug.html'),
      },
    },
  },
});
