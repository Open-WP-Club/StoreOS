import { expect, type Page } from '@playwright/test';
import { launchApp, newProfile, seedStore, type Lang } from './app';
import { startMockWoo, CK, CS, type Item, type MockWoo } from './mockWoo';

/** Mock + app with one seeded store. `prepare` edits the mock before the app loads it. */
export async function open(
  counts: { orders?: number; products?: number; customers?: number } = {},
  prepare?: (mock: MockWoo) => void,
  language: Lang = 'en'
) {
  const mock = await startMockWoo({ orders: 6, products: 5, customers: 3, ...counts });
  prepare?.(mock);
  const profile = newProfile();
  const app = await launchApp(profile);
  await seedStore(app.page, mock.url, CK, CS, language);
  const done = async () => {
    await app.close();
    await mock.close();
  };
  return { mock, app, page: app.page, profile, done };
}

export const goto = (page: Page, route: string) =>
  page.evaluate((r) => {
    location.hash = `#/${r}`;
  }, route);

/** Mutating requests to one wc/v3 endpoint. */
export const sent = (mock: MockWoo, method: string, rest: string) =>
  mock.calls.filter((c) => c.method === method && c.path === `/wp-json/wc/v3/${rest}`);

/** Wait for the `n`th such request and return its body. */
export async function body(mock: MockWoo, method: string, rest: string, n = 1): Promise<Item> {
  await expect.poll(() => sent(mock, method, rest).length).toBeGreaterThanOrEqual(n);
  return sent(mock, method, rest)[n - 1]!.body;
}
