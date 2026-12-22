import { expect } from '@playwright/test';
import { test, launchApp } from './app';
import { open, goto, body } from './journey';

test('suppliers: add and edit, then order and receive stock in two deliveries', async () => {
  const { page, mock, done } = await open();
  await goto(page, 'purchase-orders');
  await page.getByLabel('Supplier name').fill('Acme');
  await page.getByLabel('Supplier email').fill('sales@acme.test');
  await page.getByRole('button', { name: 'Add supplier' }).click();
  await page.getByRole('button', { name: /^(Edit|Редактирай) Acme$/ }).click();
  await page.getByLabel('Supplier name').fill('Acme Ltd');
  await page.getByRole('button', { name: /^(Save|Запази)$/ }).click();
  await expect(page.getByRole('button', { name: 'Delete supplier Acme Ltd' })).toBeVisible();

  await page.getByLabel('New order supplier').selectOption({ label: 'Acme Ltd' });
  await page.getByRole('button', { name: 'New purchase order' }).click();
  await page.getByLabel('Add product').selectOption({ label: 'Product 2' });
  await page.getByRole('button', { name: 'Add line' }).click();
  await page.getByLabel('Quantity Product 2').fill('10');
  await page.getByLabel('Unit cost Product 2').fill('3.5');
  await expect(page.getByText('Total: 35.00')).toBeVisible();
  await page.getByRole('button', { name: 'Mark as ordered' }).click();

  await page.getByLabel('Receive Product 2').fill('4');
  await page.getByRole('button', { name: 'Receive stock' }).click();
  expect(await body(mock, 'PUT', 'products/2')).toMatchObject({
    stock_quantity: 6,
    stock_status: 'instock',
  });
  await expect(page.getByText('Stock received').first()).toBeVisible();
  await expect(page.getByRole('heading', { name: /Partially received/ })).toBeVisible();
  expect((await body(mock, 'PUT', 'products/2', 2)).meta_data).toBeTruthy(); // unit cost

  await page.getByRole('button', { name: 'Receive stock' }).click(); // defaults to the rest
  expect(await body(mock, 'PUT', 'products/2', 3)).toMatchObject({ stock_quantity: 12 });
  await expect(page.getByRole('heading', { name: /\(Received\)/ })).toBeVisible();
  expect(mock.find('products', 2)?.stock_quantity).toBe(12);
  await done();
});

test('customers: segments are derived from orders and filter the table', async () => {
  const { page, done } = await open({ orders: 2, customers: 3 }, (m) => {
    const of = (i: number, customer: number, daysAgo: number) =>
      Object.assign(m.seed.orders[i]!, {
        status: 'completed',
        customer_id: customer,
        billing: { email: `cust${customer}@example.test` },
        date_created: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
      });
    of(0, 1, 2); // one recent order: New
    of(1, 2, 120); // one old order: One-time
  });
  await goto(page, 'customers');
  const row = (n: number) => page.getByRole('row').filter({ hasText: `cust${n}@example.test` });
  await expect(row(1)).toContainText('New', { timeout: 30_000 });
  await expect(row(2)).toContainText('One-time');
  await expect(row(3)).toContainText('No orders');
  await page.getByRole('button', { name: 'One-time', exact: true }).click();
  await expect(row(2)).toBeVisible();
  await expect(row(1)).toHaveCount(0);
  await expect(row(3)).toHaveCount(0);
  await page.getByRole('button', { name: 'All segments' }).click();
  await expect(row(1)).toBeVisible();
  await done();
});

test('settings: language and theme persist, PIN locks the next launch', async () => {
  const { page, profile, mock, app } = await open();
  await goto(page, 'settings');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('button', { name: 'Create Backup' })).toBeVisible();
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await page.getByRole('button', { name: 'Enable PIN' }).click();
  const dialog = page.getByRole('dialog');
  const pins = dialog.getByPlaceholder('••••');
  await pins.nth(0).fill('2468');
  await pins.nth(1).fill('2468');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Disable PIN' })).toBeVisible();
  // Secure-storage writes are async (hash, then encrypt): wait until the PIN is really on disk before
  // "quitting", or a slow machine closes the browser first and the next launch starts unlocked.
  await expect
    .poll(async () => {
      const raw = await page.evaluate(() => localStorage.getItem('woocommerce-app-settings'));
      if (!raw?.startsWith('enc:v1:')) return false;
      const st = JSON.parse(app.bridge.decrypt(raw.slice('enc:v1:'.length))).state;
      return st.pinEnabled === true && !!st.pinCode && st.language === 'en';
    })
    .toBe(true);
  await app.close();

  const second = await launchApp(profile);
  const p = second.page;
  const hint = p.getByText(/Type digits on the keyboard/);
  await expect(hint).toBeVisible();
  const enter = async (pin: string) => {
    for (const digit of pin) await p.getByRole('button', { name: digit, exact: true }).click();
  };
  await enter('1111');
  await expect(p.getByText('Incorrect PIN code')).toBeVisible();
  await enter('2468');
  await expect(hint).toHaveCount(0);
  await expect(p.getByRole('button', { name: 'Switch to light mode' })).toBeVisible();
  await goto(p, 'settings');
  await expect(p.getByRole('button', { name: 'Create Backup' })).toBeVisible();
  await second.close();
  await mock.close();
});
