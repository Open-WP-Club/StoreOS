import { expect, type BrowserContext } from '@playwright/test';
import { test } from './app';
import { open, goto } from './journey';

/**
 * UI only: an in-page stand-in for the Go side of `electronAPI.mcp` (no server, no dialogs).
 * The real path (HTTP, relay, native confirmations) is tested in Go: internal/app/mcp_e2e_test.go.
 */
async function installFakeMcp(context: BrowserContext): Promise<void> {
  // Context init scripts run in order, after installFakeBridge's, so electronAPI exists.
  await context.addInitScript(() => {
    type Status = Record<string, unknown>;
    const api = (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI;
    const listeners = new Set<(s: Status) => void>();
    const config = {
      store_ids: [] as string[],
      show_personal_data: false,
      allow_writes: false,
      start_at_launch: false,
      idle_minutes: 30,
      port: 0,
    };
    let running = false;
    const status = (): Status => ({
      running,
      port: running ? 49152 : 0,
      connections: 0,
      stopReason: running ? '' : 'disabled',
      authFailures: 0,
      config,
      url: running ? 'http://127.0.0.1:49152/mcp' : '',
      execPath: '/Applications/StoreOS.app/Contents/MacOS/StoreOS',
      writesSuspended: false,
      fixedPort: false,
      saveFailed: false,
    });
    const set = async (on: boolean) => {
      running = on;
      const s = status();
      listeners.forEach((l) => l(s));
      return s;
    };
    const off = () => () => {};
    api.mcp = {
      status: async () => status(),
      enable: () => set(true),
      disable: () => set(false),
      locked: () => set(false),
      configure: async (c: typeof config) => (Object.assign(config, c), status()),
      rotate: async () => status(),
      token: async () => '',
      autoStart: async () => status(),
      respond: async () => false,
      onCall: off,
      onAudit: off,
      onStatus: (cb: (s: Status) => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    };
  });
}

test('MCP: settings section, indicator on enable, stop from the indicator', async () => {
  const { app, page, done } = await open({ orders: 1, products: 1, customers: 1 });
  await installFakeMcp(app.context);
  await page.reload();
  await goto(page, 'settings');
  await expect(page.getByRole('heading', { name: 'AI access (MCP)' })).toBeVisible();
  const indicator = page.getByRole('button', { name: /^AI access is on/ });
  await expect(indicator).toHaveCount(0);

  await page.getByRole('button', { name: 'Turn on AI access' }).click();
  await expect(indicator).toBeVisible();
  await page.getByRole('button', { name: 'Stop AI access' }).click();
  await expect(indicator).toHaveCount(0);
  await done();
});

test('MCP: no section without the Wails bridge', async () => {
  const { page, done } = await open({ orders: 1, products: 1, customers: 1 });
  await goto(page, 'settings');
  await expect(page.getByRole('heading', { name: /Settings|Настройки/ }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'AI access (MCP)' })).toHaveCount(0);
  await done();
});
