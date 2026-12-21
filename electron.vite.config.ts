import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import { resolve } from 'path';
import renderer from './vite.config';

export default defineConfig({
  // Main process configuration
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'dist-electron/main',
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/main.js'),
        },
      },
    },
  },

  // Preload scripts configuration
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'dist-electron/preload',
      // Output as CommonJS for sandbox compatibility
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/preload.js'),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].js',
        },
      },
    },
  },

  // Renderer process configuration (React app), shared with the standalone web build
  renderer,
});
