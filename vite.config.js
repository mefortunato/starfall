import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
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
