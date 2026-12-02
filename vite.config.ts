import { defineConfig } from 'vite';
import { editorApi } from './scripts/editor-api';
import { saveApi } from './scripts/save-api';

export default defineConfig({
  base: './',
  build: {
    chunkSizeWarningLimit: 2000,
    // the game, plus the 32 px sample scene as a page of its own (the editor stays out)
    rollupOptions: { input: { main: 'index.html', ukazka32: 'nastroje/ukazka32.html', dum32: 'nastroje/dum32.html', ves32: 'nastroje/ves32.html' } },
  },
  // the world editor's file service: development server only, never part of the built game
  // the dev tools' save service (renders of buildings as generator references): serve only, like the editor's
  plugins: [editorApi(), saveApi()],
  server: { watch: { ignored: ['**/mapa/**', '**/public/world.next/**', '**/public/world.old/**'] } },
});
