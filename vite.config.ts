import { defineConfig } from 'vite';
import { editorApi } from './scripts/editor-api';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 2000 },
  // the world editor's file service: development server only, never part of the built game
  plugins: [editorApi()],
  server: { watch: { ignored: ['**/mapa/**', '**/public/world.next/**', '**/public/world.old/**'] } },
});
