import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** Writes the built file names into the service worker, so the first visit is enough to work offline. */
function precacheList() {
  return {
    name: 'precache-list',
    apply: 'build',
    closeBundle() {
      const assets = readdirSync('dist/assets')
        .filter((file) => !/\.woff$/.test(file) && !/(vietnamese|latin-ext)/.test(file))
        .map((file) => `/assets/${file}`);
      const worker = readFileSync('dist/sw.js', 'utf8');
      writeFileSync('dist/sw.js', worker
        .replace("'__VERSION__'", JSON.stringify(Date.now().toString(36)))
        .replace("['__ASSETS__']", JSON.stringify(assets)));
    },
  };
}

export default defineConfig({
  root: 'client',
  plugins: [react(), precacheList()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:4000', '/ws': { target: 'ws://localhost:4000', ws: true } },
  },
});
