import { defineConfig } from 'vite';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const version = process.env.APP_VERSION || JSON.parse(readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')).version; // APP_VERSION: set by the deploy

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) }, // shown on the menu (client/src/version.js)
  root: path.resolve(import.meta.dirname, 'client'),
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'client/index.html'),
        gallery: path.resolve(import.meta.dirname, 'client/gallery.html'),
        models: path.resolve(import.meta.dirname, 'client/models.html'), // race model viewer
      },
    },
  },
  server: {
    fs: { allow: [import.meta.dirname] }, // client imports ../shared
  },
});
