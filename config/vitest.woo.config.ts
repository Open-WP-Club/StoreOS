// Integration suite against the Docker WooCommerce (test/docker/woocommerce). Not part of `pnpm test`.
import { resolve } from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: resolve(import.meta.dirname, '..'),
  test: {
    environment: 'node',
    include: ['test/integration/**/*.itest.ts'],
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
