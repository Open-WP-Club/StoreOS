import { defineConfig } from 'vite';
import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import tailwindcss from '@tailwindcss/postcss';
import { resolve } from 'path';
import type { Plugin } from 'vite';
import packageJson from '../package.json' with { type: 'json' };

// This file lives in config/; everything else is relative to the repository root.
// Every vite command needs `-c config/vite.config.ts` (use the package.json scripts): without it
// Vite builds with no CSP plugin, and TestBuiltPageHasCSP (internal/app) fails.
const root = resolve(import.meta.dirname, '..');

// Content-Security-Policy, delivered via <meta>.
// Production: no inline/eval scripts. Dev only adds what Vite HMR / React Refresh needs.
function cspPlugin(): Plugin {
  return {
    name: 'storeos-csp',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const dev = !!ctx.server;
        const policy = [
          "default-src 'self'",
          dev ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
          "style-src 'self' 'unsafe-inline'", // React inline styles + Chart.js
          "img-src 'self' data: blob: https:",
          "font-src 'self' data:",
          // WooCommerce stores are user-supplied https origins; localhost for local dev stores.
          `connect-src 'self' https: http://localhost:* http://127.0.0.1:*${dev ? ' ws://localhost:*' : ''}`,
          "worker-src 'self' blob:",
          "object-src 'none'",
          "frame-src 'none'", // WP Admin opens in an isolated native window instead
          "base-uri 'self'",
          "form-action 'none'",
        ].join('; ');
        return html.replace('__CSP__', policy);
      },
    },
  };
}

// The React app: `vite build` writes dist/, which main.go embeds (Wails serves it).
export default defineConfig(({ command }) => ({
  root,
  // Relative asset URLs.
  base: './',
  plugins: [
    cspPlugin(),
    react(),
    // React Compiler (plugin-react 6 no longer runs Babel itself).
    babel({ presets: [reactCompilerPreset({ target: '19' })] }),
    // Node.js polyfills for packages like @woocommerce/woocommerce-rest-api.
    // The package accesses these globals when creating authenticated requests.
    nodePolyfills({
      include: ['stream', 'crypto', 'util'],
      globals: { Buffer: true, global: true, process: true },
    }),
  ],
  // Tailwind v4 through PostCSS (inline: no postcss.config.js at the root).
  css: { postcss: { plugins: [tailwindcss()] } },
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  resolve: {
    alias: {
      '@': resolve(root, './src'),
      '@components': resolve(root, './src/components'),
      '@pages': resolve(root, './src/pages'),
      '@stores': resolve(root, './src/stores'),
      '@hooks': resolve(root, './src/hooks'),
      '@utils': resolve(root, './src/utils'),
      '@services': resolve(root, './src/services'),
      '@constants': resolve(root, './src/constants'),
    },
  },
  // Production only: console.log calls and debugger statements are removed (console.warn/error stay).
  esbuild: command === 'build' ? { pure: ['console.log'], drop: ['debugger'] } : {},
  build: {
    outDir: 'dist',
    // The system webviews support modulepreload natively.
    modulePreload: { polyfill: false },
    minify: 'esbuild',
    target: 'esnext',
    rollupOptions: {
      input: {
        index: resolve(root, 'index.html'),
      },
      output: {
        // Improved chunk naming for lazy-loaded routes
        chunkFileNames: (chunkInfo) => {
          if (chunkInfo.name?.includes('Analytics')) {
            return 'assets/analytics-[hash].js';
          }
          return 'assets/[name]-[hash].js';
        },
        manualChunks: (id) => {
          // React core - stable, cache long-term
          if (
            id.includes('node_modules/react') ||
            id.includes('node_modules/react-dom') ||
            id.includes('node_modules/react-router')
          ) {
            return 'react-vendor';
          }

          // The WooCommerce client needs a Node stream shim. Keep it in a
          // separately cacheable chunk instead of the application entry.
          if (id.includes('node_modules/stream-browserify')) {
            return 'stream-polyfill';
          }

          // PDF export dependencies are large and shared by several pages.
          // Keep jsPDF and its compression/image dependencies cacheable.
          if (
            id.includes('node_modules/jspdf') ||
            id.includes('node_modules/jspdf-autotable') ||
            id.includes('node_modules/pako') ||
            id.includes('node_modules/fflate') ||
            id.includes('node_modules/fast-png') ||
            id.includes('node_modules/iobuffer')
          ) {
            return 'pdf-vendor';
          }

          // Chart.js - only loaded with analytics pages
          if (id.includes('node_modules/chart.js') || id.includes('node_modules/react-chartjs-2')) {
            return 'chart-vendor';
          }

          // NOTE: lucide-react is NOT in manualChunks to allow proper tree-shaking
          // Each icon is only ~300 bytes, and tree-shaking will include only used icons

          // State management
          if (id.includes('node_modules/zustand')) {
            return 'state-vendor';
          }

          // WooCommerce API (includes axios internally)
          if (id.includes('node_modules/@woocommerce') || id.includes('node_modules/axios')) {
            return 'woocommerce-vendor';
          }
        },
      },
    },
    cssCodeSplit: true,
    sourcemap: false,
    chunkSizeWarningLimit: 500,
  },
}));
