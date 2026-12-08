import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './app';
import { open, goto, body } from './journey';
import type { Item } from './mockWoo';

const productRow = (page: Page, sku: string) =>
  page.getByRole('row').filter({ has: page.getByText(sku, { exact: true }) });

test('product edit page: change name, price, SKU and stock', async () => {
  const { page, mock, done } = await open();
  await goto(page, 'products/1');
  await page.getByLabel(/Product Name/).fill('Edited Widget');
  await page.getByLabel(/Regular Price/).fill('12.50');
  await page.getByRole('button', { name: 'Inventory', exact: true }).last().click();
  await page.getByLabel(/^SKU/).fill('EDIT-1');
  await page.getByLabel('Stock Quantity').fill('42');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  expect(await body(mock, 'PUT', 'products/1')).toMatchObject({
    name: 'Edited Widget',
    regular_price: '12.50',
    sku: 'EDIT-1',
    stock_quantity: 42,
  });
  await expect(page.getByText('Product updated successfully!')).toBeVisible();
  await done();
});

// APP BUG: useProductEditForm saves to the server but never writes the response to useCache, so the
// Products list keeps the old name/price/SKU until a later sync.
test.fixme('products list shows what was just saved on the edit page', async () => {
  const { page, done } = await open();
  await goto(page, 'products/1');
  await page.getByLabel(/Product Name/).fill('Edited Widget');
  await page.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.getByText('Product updated successfully!')).toBeVisible();
  await goto(page, 'products');
  await expect(page.getByRole('link', { name: 'Edited Widget' })).toBeVisible();
  await done();
});

test('product clone then delete, quick price edit and inventory stock update', async () => {
  const { page, mock, done } = await open();
  page.on('dialog', (d) => void d.accept());
  await goto(page, 'products');
  await productRow(page, 'SKU-1').getByRole('button', { name: 'Clone' }).click();
  expect(await body(mock, 'POST', 'products')).toMatchObject({
    name: 'Product 1 (Copy)',
    status: 'draft',
    sku: '',
    regular_price: '9.99',
  });
  const copy = page.getByRole('row').filter({ hasText: 'Product 1 (Copy)' });
  await expect(copy).toBeVisible();
  const id = mock.created.products[0]!.id!;
  await copy.getByRole('button', { name: 'Delete' }).click();
  await expect.poll(() => mock.find('products', id)).toBeUndefined();
  await expect(copy).toHaveCount(0);

  const row = productRow(page, 'SKU-2');
  await row.getByRole('button', { name: '9.99' }).click();
  await row.getByRole('spinbutton').fill('15.00');
  await row.getByRole('button', { name: 'Save' }).click();
  expect(await body(mock, 'PUT', 'products/2')).toEqual({ regular_price: '15.00' });
  await expect(row.getByRole('button', { name: '15.00' })).toBeVisible();

  await goto(page, 'inventory');
  const qty = productRow(page, 'SKU-3').getByRole('spinbutton');
  await qty.fill('0');
  await qty.press('Enter');
  expect(await body(mock, 'PUT', 'products/3')).toMatchObject({
    stock_quantity: 0,
    stock_status: 'outofstock',
  });
  await expect(productRow(page, 'SKU-3')).toContainText('outofstock');
  await done();
});

test('bulk edit raises the price of the selected products by a percentage', async () => {
  const { page, mock, done } = await open();
  await goto(page, 'products');
  await productRow(page, 'SKU-1').getByRole('checkbox').check();
  await productRow(page, 'SKU-2').getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Bulk Edit' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Regular Price').check();
  const selects = dialog.getByRole('combobox');
  await selects.nth(0).selectOption('increase');
  await selects.nth(1).selectOption('percent');
  await dialog.getByPlaceholder('Value').fill('10');
  await dialog.getByRole('button', { name: 'Preview Changes' }).click();
  await expect(dialog.getByText('10.99').first()).toBeVisible();
  expect(mock.calls).toHaveLength(0);
  await dialog.getByRole('button', { name: /Apply|Save|Update/ }).click();
  const sentBody = (await body(mock, 'POST', 'products/batch')) as { update: Item[] };
  expect(sentBody.update.map((u) => u.regular_price)).toEqual(['10.99', '10.99']);
  await expect(page.getByText('Successfully updated 2 products')).toBeVisible();
  await expect(productRow(page, 'SKU-1')).toContainText('10.99');
  await expect(productRow(page, 'SKU-3')).toContainText('9.99');
  await done();
});

test('categories: create parent and child, rename, delete', async () => {
  const { page, mock, done } = await open();
  await goto(page, 'categories');
  const add = async (name: string, parent?: string) => {
    await page.getByRole('button', { name: 'Add Category' }).first().click();
    await page.getByPlaceholder('Category name').fill(name);
    if (parent) await page.getByLabel('Parent Category').selectOption({ label: parent });
    await page.getByRole('button', { name: 'Create', exact: true }).click();
  };
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await add('Shoes');
  expect(await body(mock, 'POST', 'products/categories')).toMatchObject({
    name: 'Shoes',
    parent: 0,
  });
  await expect(row('Shoes')).toBeVisible();
  await add('Boots', 'Shoes');
  const child = await body(mock, 'POST', 'products/categories', 2);
  const [shoes, boots] = mock.created.categories;
  expect(child.parent).toBe(shoes!.id);

  await row('Shoes').getByRole('button', { name: 'Edit' }).click();
  await page.getByPlaceholder('Category name').fill('Footwear');
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  expect(await body(mock, 'PUT', `products/categories/${shoes!.id}`)).toMatchObject({
    name: 'Footwear',
  });
  await expect(row('Footwear')).toBeVisible();

  await row('Footwear').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(page.getByText('Category deleted')).toBeVisible();
  expect(mock.created.categories.map((c) => c.id)).toEqual([boots!.id]);
  await done();
});

test('attributes: create attribute and term, rename and delete them', async () => {
  const { page, mock, done } = await open();
  await goto(page, 'attributes');
  await page.getByRole('button', { name: 'Add Attribute' }).first().click();
  await page.getByPlaceholder('e.g., Color, Size').fill('Color');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByText('Attribute created')).toBeVisible();
  const attr = mock.attributes[0]!;
  expect(attr.name).toBe('Color');
  const termsPath = `products/attributes/${attr.id}/terms`;

  await page.getByRole('button', { name: 'Term', exact: true }).click();
  await page.getByPlaceholder('e.g., Red, Large').fill('Red');
  await page.getByRole('button', { name: 'Add Term' }).click();
  expect(await body(mock, 'POST', termsPath)).toMatchObject({ name: 'Red' });
  await expect(page.getByText('Term created')).toBeVisible();
  const header = page
    .locator('div')
    .filter({ has: page.getByText('Color', { exact: true }) })
    .filter({ has: page.getByRole('button', { name: 'Term', exact: true }) })
    .last();
  await header.getByRole('button').first().click(); // expand
  await expect(page.getByText('(red)')).toBeVisible();
  const term = mock.terms[attr.id!]![0]!;

  // The row icon buttons have no accessible name; pick the innermost row, edit then delete.
  const rowOf = (marker: Locator) =>
    page
      .locator('div')
      .filter({ has: marker })
      .filter({ has: page.getByRole('button') })
      .last();
  await rowOf(page.getByText('(red)')).getByRole('button').first().click();
  await page.getByPlaceholder('e.g., Red, Large').fill('Crimson');
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  expect(await body(mock, 'PUT', `${termsPath}/${term.id}`)).toMatchObject({ name: 'Crimson' });
  const crimson = page.getByText('Crimson', { exact: true });
  await expect(crimson).toBeVisible();
  await rowOf(crimson).getByRole('button').last().click();
  await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect.poll(() => mock.terms[attr.id!]).toHaveLength(0);

  await header.getByRole('button').last().click();
  await page.getByRole('button', { name: 'Delete', exact: true }).last().click();
  await expect(page.getByText('Attribute deleted')).toBeVisible();
  expect(mock.attributes).toHaveLength(0);
  await done();
});

test('coupons: create, edit, delete and bulk generate', async () => {
  const { page, mock, done } = await open();
  page.on('dialog', (d) => void d.accept());
  await goto(page, 'coupons');
  await page.getByRole('button', { name: 'Create Coupon' }).first().click();
  const form = page.getByRole('dialog');
  await form.getByLabel(/Coupon Code/).fill('SUMMER20');
  await form.getByLabel(/Discount Type/).selectOption('percent');
  await form.getByPlaceholder('e.g., 20').fill('20');
  await form.getByRole('button', { name: 'Create Coupon' }).click();
  expect(await body(mock, 'POST', 'coupons')).toMatchObject({
    code: 'SUMMER20',
    discount_type: 'percent',
    amount: '20',
  });
  await expect(page.getByText('Coupon created successfully')).toBeVisible();
  const id = mock.created.coupons[0]!.id!;
  const row = page.getByRole('row').filter({ hasText: /summer20/i });

  await row.getByRole('button', { name: 'Edit coupon' }).click();
  await page.getByRole('dialog').getByPlaceholder('e.g., 20').fill('25');
  await page.getByRole('button', { name: 'Update Coupon' }).click();
  expect(await body(mock, 'PUT', `coupons/${id}`)).toMatchObject({ amount: '25' });
  await expect(row).toContainText('25');

  await row.getByRole('button', { name: 'Delete coupon' }).click();
  await expect(page.getByText('Coupon deleted successfully')).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(mock.created.coupons).toHaveLength(0);

  await page.getByRole('button', { name: 'Bulk Generate' }).click();
  const bulk = page.getByRole('dialog');
  await bulk.getByLabel(/Number|Count|Quantity/).fill('3');
  await bulk.getByLabel('Code Prefix').fill('VIP');
  await bulk.getByPlaceholder(/e\.g\., (20|10\.00)/).fill('5');
  await bulk.getByRole('button', { name: 'Generate 3 Coupons' }).click();
  await expect(page.getByText('Generation Complete')).toBeVisible();
  const batch = (await body(mock, 'POST', 'coupons/batch')) as { create: Item[] };
  const codes = batch.create.map((c) => String(c.code));
  expect(new Set(codes).size).toBe(3);
  for (const code of codes) expect(code).toMatch(/^VIP-/);
  expect(mock.created.coupons).toHaveLength(3);
  await done();
});
