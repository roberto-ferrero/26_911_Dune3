import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// "archivo" genera un único HTML que se abre con doble clic, sin servidor.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'archivo' ? [viteSingleFile()] : [],
  build: {
    target: 'esnext',
    chunkSizeWarningLimit: 3000,
    outDir: mode === 'archivo' ? 'dist/archivo' : 'dist/web',
  },
}));
