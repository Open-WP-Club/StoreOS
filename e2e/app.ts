import { chromium, test as base, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installFakeBridge, newFakeBridge, type FakeBridge } from './fakeBridge';

// The web build served by `vite preview` (see playwright.config.ts), run in Chromium with a fake
// bridge in place of the Wails one (fakeBridge.ts). The real WKWebView/WebView2 shells cannot be
// driven by Playwright; what only exists there is covered by Go tests and docs/MANUAL_TEST.md.
export const APP_URL = process.env.STOREOS_E2E_URL ?? 'http://localhost:4173/';

export const ARTIFACTS = path.join(import.meta.dirname, 'artifacts');

// Every launched context is closed after each test (even when it failed).
// Spec files must import `test` from here: a top-level test.afterEach in a helper module is only
// attached to the first spec file that imports it.
const running = new Set<BrowserContext>();

export const test = base.extend<{ killApps: void }>({
  killApps: [
    // eslint-disable-next-line no-empty-pattern -- Playwright requires the destructuring form
    async ({}, use) => {
      await use();
      await Promise.all([...running].map((c) => c.close().catch(() => {})));
      running.clear();
    },
    { auto: true },
  ],
});

export const newProfile = () => fs.mkdtempSync(path.join(os.tmpdir(), 'storeos-e2e-'));

// One "device" per profile dir: the fake keychain/folders outlive an app restart on the same dir.
const bridges = new Map<string, FakeBridge>();

export interface RunningApp {
  page: Page;
  context: BrowserContext;
  /** Recorders of everything the app sent through the bridge. */
  bridge: FakeBridge;
  consoleErrors: string[];
  close: () => Promise<void>;
}

/** Open the app on a given profile dir (reuse the dir to simulate a restart). */
export async function launchApp(userData: string): Promise<RunningApp> {
  const bridge = bridges.get(userData) ?? newFakeBridge();
  bridges.set(userData, bridge);
  const context = await chromium.launchPersistentContext(userData, { headless: true });
  running.add(context);
  await installFakeBridge(context, bridge);
  const page = context.pages()[0] ?? (await context.newPage());
  const consoleErrors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') {
      consoleErrors.push(`[${m.type()}] ${m.text()}`);
    }
  });
  page.on('pageerror', (e) => consoleErrors.push(`[pageerror] ${e.message}`));
  await page.goto(APP_URL);
  await page.waitForLoadState('domcontentloaded');
  return {
    page,
    context,
    bridge,
    consoleErrors,
    close: async () => {
      running.delete(context);
      await context.close();
    },
  };
}

export type Lang = 'bg' | 'en';

/** The UI defaults to Bulgarian; specs asserting English text seed the setting (plaintext is migrated). */
export const seedLanguage = (page: Page, language: Lang) =>
  page.evaluate((l) => {
    localStorage.setItem(
      'woocommerce-app-settings',
      JSON.stringify({ state: { language: l }, version: 0 })
    );
  }, language);

/** Write a store config straight into localStorage (legacy plaintext shape) and reload. */
export async function seedStore(
  page: Page,
  url: string,
  ck: string,
  cs: string,
  language: Lang = 'en'
) {
  await seedLanguage(page, language);
  await page.evaluate(
    ([u, k, s]) => {
      localStorage.setItem(
        'woocommerce-stores',
        JSON.stringify({
          state: {
            stores: [
              {
                id: 'store-e2e',
                name: 'E2E Store',
                url: u,
                consumerKey: k,
                consumerSecret: s,
                createdAt: new Date().toISOString(),
                loadingSettings: {},
              },
            ],
            currentStoreId: 'store-e2e',
          },
          version: 0,
        })
      );
    },
    [url, ck, cs]
  );
  await page.reload();
}

/** Seed several stores (first one is current) and reload. */
export async function seedStores(
  page: Page,
  stores: Array<{ id: string; name: string; url: string; ck: string; cs: string }>,
  language: Lang = 'en'
) {
  await seedLanguage(page, language);
  await page.evaluate((list) => {
    localStorage.setItem(
      'woocommerce-stores',
      JSON.stringify({
        state: {
          stores: list.map((s) => ({
            id: s.id,
            name: s.name,
            url: s.url,
            consumerKey: s.ck,
            consumerSecret: s.cs,
            createdAt: new Date().toISOString(),
            loadingSettings: {},
          })),
          currentStoreId: list[0]?.id,
        },
        version: 0,
      })
    );
  }, stores);
  await page.reload();
}

/** Flip the app's offline flag (the `offline`/`online` window events drive useOffline). */
export const setOffline = (page: Page, offline: boolean) =>
  page.evaluate((o) => window.dispatchEvent(new Event(o ? 'offline' : 'online')), offline);
