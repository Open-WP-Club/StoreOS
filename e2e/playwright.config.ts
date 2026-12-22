import { defineConfig } from '@playwright/test';

// e2e suite (pnpm run test:e2e): the web build in Chromium with a fake bridge. Files are *.e2e.ts
// so vitest never picks them up. The build goes to dist-e2e so it never touches dist/ (embedded by Go).
export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: '*.e2e.ts',
  timeout: 120_000,
  workers: 1,
  use: { actionTimeout: 30_000 },
  reporter: [['list']],
  webServer: {
    command:
      'pnpm exec vite build --outDir dist-e2e && pnpm exec vite preview --outDir dist-e2e --port 4173 --strictPort',
    cwd: import.meta.dirname + '/..',
    url: 'http://localhost:4173/',
    reuseExistingServer: false, // never a stale server: it would serve an old build
    timeout: 180_000,
  },
});
