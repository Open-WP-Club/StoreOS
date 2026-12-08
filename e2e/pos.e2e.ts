import { expect, type Page } from '@playwright/test';
import { test, setOffline } from './app';
import { open, goto, body, sent } from './journey';
import type { Item, MockWoo } from './mockWoo';

const prices = (m: MockWoo) => {
  Object.assign(m.seed.products[0]!, {
    price: '10.00',
    regular_price: '10.00',
    stock_quantity: 20,
  });
  Object.assign(m.seed.products[1]!, {
    price: '20.00',
    regular_price: '20.00',
    stock_quantity: 20,
  });
};
const add = (page: Page, name: string) => page.getByText(name, { exact: true }).first().click();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pay = async (page: Page) => {
  await button(page, 'Плащане').click();
  await page.getByRole('button', { name: 'Карта' }).first().click();
  await button(page, 'Завърши').click();
};
const openPos = async (prepare = prices) => {
  const ctx = await open({}, prepare);
  await goto(ctx.page, 'pos');
  return ctx;
};

test('POS: cash sale with discount, card sale, daily report totals, full refund', async () => {
  const { page, mock, done } = await openPos();
  await add(page, 'Product 1');
  await button(page, 'Увеличи количеството на Product 1').click();
  await add(page, 'Product 2');
  await page.getByPlaceholder('Отстъпка', { exact: true }).fill('10');
  await button(page, 'Плащане').click();
  await page.getByRole('button', { name: 'Каса' }).first().click();
  await page.getByPlaceholder('Платена сума').fill('50');
  await expect(page.getByText('Ресто: 14')).toBeVisible();
  await button(page, 'Завърши').click();

  expect(await body(mock, 'POST', 'orders')).toMatchObject({
    status: 'completed',
    set_paid: true,
    payment_method: 'cash',
    line_items: [
      { product_id: 1, quantity: 2 },
      { product_id: 2, quantity: 1 },
    ],
    fee_lines: [{ total: '-4.00' }],
  });
  await expect(page.getByText(/създадена успешно/)).toBeVisible();
  const orderId = mock.created.orders[0]!.id!;
  expect(mock.created.orders[0]!.total).toBe('36.00');

  await add(page, 'Product 1');
  await pay(page);
  await expect.poll(() => mock.created.orders.length).toBe(2);

  await button(page, 'Дневен отчет').click();
  const report = page.getByRole('dialog');
  await expect(report.getByText('46', { exact: true })).toBeVisible();
  await expect(report.getByText('23', { exact: true })).toBeVisible(); // average of 2 orders
  await expect(report.getByText('36', { exact: true }).first()).toBeVisible(); // cash
  await button(page, 'Затвори').click();

  await button(page, 'Последни транзакции').click();
  const history = page.getByRole('dialog');
  await history.getByRole('button', { name: 'Възстанови' }).last().click(); // oldest = cash sale
  await page.getByRole('dialog').last().getByRole('button', { name: 'Възстанови' }).last().click();
  expect(await body(mock, 'POST', `orders/${orderId}/refunds`)).toMatchObject({ amount: '36.00' });
  await expect(page.getByText(/е възстановена успешно/)).toBeVisible();
  expect(mock.find('orders', orderId)?.status).toBe('refunded');
  await expect(page.getByText('Възстановена', { exact: true })).toBeVisible();
  await done();
});

test('POS: barcode scan, variation picker and variation SKU search sell the right items', async () => {
  const { page, mock, done } = await openPos((m) => {
    prices(m);
    m.seed.products[0]!.meta_data = [{ key: '_barcode', value: '4006381333931' }];
    Object.assign(m.seed.products[2]!, { name: 'Shirt', type: 'variable', variations: [301, 302] });
    const variation = (id: number, option: string, price: string): Item => ({
      id,
      sku: `SHIRT-${option}`,
      price,
      regular_price: price,
      stock_status: 'instock',
      manage_stock: true,
      stock_quantity: 5,
      attributes: [{ name: 'Size', option }],
    });
    m.variations[3] = [variation(301, 'S', '11.00'), variation(302, 'L', '13.00')];
  });
  await expect(page.getByText('Shirt', { exact: true }).first()).toBeVisible({ timeout: 30_000 });

  await page.getByRole('heading').first().click(); // leave the autofocused search box
  await page.keyboard.type('4006381333931'); // scanner: a fast burst ending in Enter
  await page.keyboard.press('Enter');
  await expect(button(page, 'Премахни Product 1')).toBeVisible();

  const search = page.getByRole('textbox').first();
  await search.fill('SKU-2');
  await search.press('Enter');
  await expect(button(page, 'Премахни Product 2')).toBeVisible();
  await search.fill('SHIRT-S'); // a variation SKU, resolved by the server
  await search.press('Enter');
  await expect(button(page, 'Премахни Shirt')).toBeVisible();

  await add(page, 'Shirt');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /SHIRT-L/ })
    .click();
  await expect(button(page, 'Премахни Shirt - L')).toBeVisible();
  await pay(page);
  const sale = (await body(mock, 'POST', 'orders')) as { line_items: Item[] };
  expect(sale.line_items.map((l) => l.product_id)).toEqual([1, 2, 301, 302]);
  await expect.poll(() => mock.created.orders[0]?.total).toBe('54.00');
  await done();
});

// APP BUG: the POS search box is autofocused, useBarcodeScanner ignores bursts typed into text
// inputs, and the box's Enter handler matches SKU only. So on a freshly opened POS, scanning a
// product whose barcode is in meta (_barcode/_ean/...) reports "not found".
test.fixme('POS: scanning a meta barcode works with the search box focused', async () => {
  const { page, done } = await openPos((m) => {
    m.seed.products[0]!.meta_data = [{ key: '_barcode', value: '4006381333931' }];
  });
  await expect(page.getByText('Product 1', { exact: true }).first()).toBeVisible();
  await page.keyboard.type('4006381333931');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Премахни Product 1')).toBeVisible();
  await done();
});

test('POS: return found by customer search refunds one item and restocks it', async () => {
  const { page, mock, done } = await openPos((m) => {
    prices(m);
    Object.assign(m.seed.orders[0]!, {
      status: 'completed',
      total: '40.00',
      billing: { first_name: 'Maria', last_name: 'Ivanova', email: 'maria@example.test' },
      line_items: [
        { id: 10, name: 'Product 2', product_id: 2, quantity: 2, total: '40.00', taxes: [] },
      ],
    });
  });
  await button(page, 'Връщане на артикул').click();
  const dialog = page.getByRole('dialog', { name: 'Връщане на артикул' });
  await dialog.getByRole('textbox').first().fill('Ivanova');
  await dialog.getByRole('button', { name: 'Търси' }).click();
  await dialog.getByRole('button', { name: /Maria Ivanova/ }).click();
  expect(mock.queries.some((q) => q.searchParams.get('search') === 'Ivanova')).toBe(true);
  await dialog.getByLabel('Количество за връщане: Product 2').fill('1');
  await dialog.getByRole('button', { name: 'Върни', exact: true }).click();
  expect(await body(mock, 'POST', 'orders/1/refunds')).toMatchObject({
    amount: '20.00',
    api_refund: false,
    api_restock: true,
    line_items: [{ id: 10, quantity: 1, refund_total: '20.00' }],
  });
  await expect(dialog.getByText(/Върнати 20.*по поръчка #1/)).toBeVisible();
  expect(mock.find('products', 2)?.stock_quantity).toBe(21);
  await done();
});

test('POS: two offline sales replay once each, also after a second reconnect', async () => {
  const { page, mock, done } = await openPos();
  await add(page, 'Product 1');
  await setOffline(page, true);
  await pay(page);
  await add(page, 'Product 2');
  await pay(page);
  await button(page, 'Последни транзакции').click();
  await expect(page.getByText('Чака синхронизация')).toHaveCount(2);
  await button(page, 'Затвори').click();
  expect(sent(mock, 'POST', 'orders')).toHaveLength(0);

  await setOffline(page, false);
  await expect.poll(() => mock.created.orders.length, { timeout: 30_000 }).toBe(2);
  await button(page, 'Последни транзакции').click();
  await expect(page.getByText('Чака синхронизация')).toHaveCount(0);
  await expect(page.getByText(`Поръчка #${mock.created.orders[0]!.id}`)).toBeVisible();
  await setOffline(page, true);
  await setOffline(page, false);
  const ids = mock.created.orders.map(
    (o) => (o.meta_data as Item[]).find((m) => m.key === '_storeos_client_id')?.value
  );
  expect(new Set(ids).size).toBe(2);
  expect(sent(mock, 'POST', 'orders')).toHaveLength(2);
  await done();
});
