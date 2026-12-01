import { defineConfig } from 'vite';
import { editorApi } from './scripts/editor-api';

export default defineConfig({
  base: './',
  build: {
    chunkSizeWarningLimit: 2000,
    // the game, plus the 32 px sample scene as a page of its own (the editor stays out)
    rollupOptions: { input: { main: 'index.html', ukazka32: 'nastroje/ukazka32.html', dum32: 'nastroje/dum32.html' } },
  },
  // the world editor's file service: development server only, never part of the built game
  plugins: [editorApi()],
  server: { watch: { ignored: ['**/mapa/**', '**/public/world.next/**', '**/public/world.old/**'] } },
});
