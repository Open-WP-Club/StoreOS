import { expect } from '@playwright/test';
import { test, launchApp, newProfile, seedStores } from './app';
import { open, goto } from './journey';
import { startMockWoo, CK, CS } from './mockWoo';

test('setup form: bad key is rejected, then add, edit and remove a store', async () => {
  const mock = await startMockWoo({ orders: 2, products: 2, customers: 2 });
  const app = await launchApp(newProfile());
  const { page } = app;
  const submit = page.getByRole('button', { name: 'Add Store', exact: true });

  await page.getByLabel('Store Name').fill('My Shop');
  await page.getByLabel('Store URL').fill(mock.url);
  await page.getByLabel('Consumer Key').fill('ck_test_wrong');
  await page.getByLabel('Consumer Secret').fill(CS);
  await submit.click();
  await expect(page.getByRole('alert')).toContainText('Connection failed: Invalid credentials');
  expect(mock.denied()).toBeGreaterThan(0);
  await expect(page.getByText('Connect your WooCommerce store to get started')).toBeVisible();

  await page.getByLabel('Consumer Key').fill(CK);
  await submit.click();
  await expect(page.getByLabel('Store:')).toContainText('My Shop');
  expect(mock.log).toContain('GET /wp-json/wc/v3/system_status');

  await goto(page, 'setup');
  await expect(page.getByText('1 store connected')).toBeVisible();
  await page.getByRole('button', { name: 'Edit store' }).click();
  await page.getByLabel('Consumer Key').fill('ck_test_wrong');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Connection failed' })).toBeVisible();
  await page.getByLabel('Consumer Key').fill(CK);
  await page.getByLabel('Store Name').fill('Renamed Shop');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByText('Store updated successfully!')).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'Renamed Shop' })).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Remove store' }).click();
  await expect(page.getByText('Connect your WooCommerce store to get started')).toBeVisible();
  await app.close();
  await mock.close();
});

// APP BUG: DataManager and the pages select the stable `getCurrentStore` function from
// useStoreConfig, not `currentStoreId`, so changing the header "Store:" select re-renders neither.
// Store B is never requested and Store A's catalog stays on screen under Store B's name.
test.fixme("switching stores shows that store's products and writes go to it only", async () => {
  const a = await startMockWoo({ orders: 1, products: 2, customers: 1 });
  const b = await startMockWoo({ orders: 1, products: 2, customers: 1 });
  a.seed.products[0]!.name = 'Alpha Widget';
  b.seed.products[0]!.name = 'Bravo Widget';
  const app = await launchApp(newProfile());
  const { page } = app;
  await seedStores(page, [
    { id: 'store-a', name: 'Store A', url: a.url, ck: CK, cs: CS },
    { id: 'store-b', name: 'Store B', url: b.url, ck: CK, cs: CS },
  ]);
  await goto(page, 'products');
  await expect(page.getByRole('link', { name: 'Alpha Widget' })).toBeVisible({ timeout: 30_000 });

  await page.getByLabel('Store:').selectOption('store-b');
  await expect(page.getByRole('link', { name: 'Bravo Widget' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Alpha Widget' })).toHaveCount(0);

  page.once('dialog', (d) => void d.accept());
  const row = page.getByRole('row').filter({ hasText: 'Bravo Widget' });
  await row.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => b.find('products', 1)).toBeUndefined();
  expect(a.calls).toHaveLength(0);
  await app.close();
  await a.close();
  await b.close();
});

test('revoked keys: loading shows the credentials toast with a way to Setup', async () => {
  const { page, done, mock } = await open({}, (m) => {
    m.fail = () => 401;
  });
  await expect(page.getByText(/Invalid credentials – check the store keys/).first()).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Open Setup' }).first().click();
  await expect(page.getByText('1 store connected')).toBeVisible();
  expect(mock.calls).toHaveLength(0);
  await done();
});

test('server 500: load failure and a failed delete are reported, data is unchanged', async () => {
  const { page, done, mock } = await open({}, (m) => {
    m.fail = (_method, rest) => (rest === 'orders' ? 500 : undefined);
  });
  await expect(page.getByText(/Failed to load orders/).first()).toBeVisible({ timeout: 30_000 });

  await goto(page, 'products');
  await expect(page.getByRole('link', { name: 'Product 2' })).toBeVisible({ timeout: 30_000 });
  mock.fail = (method) => (method === 'DELETE' ? 500 : undefined);
  page.once('dialog', (d) => void d.accept());
  await page
    .getByRole('row')
    .filter({ hasText: 'Product 2' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page.getByText(/Failed to delete product/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Product 2' })).toBeVisible();
  expect(mock.find('products', 2)).toBeDefined();
  await done();
});
