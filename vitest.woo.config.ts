// Integration suite against the Docker WooCommerce (docker/woocommerce). Not part of `pnpm test`.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['integration/**/*.itest.ts'],
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
