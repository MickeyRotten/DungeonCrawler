import { defineConfig } from 'vite';

// Relative paths so the built game works from any folder (itch.io serves it from a subfolder).
export default defineConfig({
  base: './',
});
