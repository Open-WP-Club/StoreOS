import { expect } from '@playwright/test';
import { test } from './app';
import { open, goto, body } from './journey';
import type { Item } from './mockWoo';

test('order detail: status change, internal note, tracking number', async () => {
  const { page, mock, done } = await open();
  await goto(page, 'orders/4');
  await page.getByLabel('Update Status').selectOption('processing');
  expect(await body(mock, 'PUT', 'orders/4')).toEqual({ status: 'processing' });
  await expect(page.getByText('Order status updated successfully')).toBeVisible();

  await page.getByPlaceholder('Добави бележка...').fill('Packed carefully');
  await page.getByRole('button', { name: 'Добави', exact: true }).click();
  expect(await body(mock, 'POST', 'orders/4/notes')).toMatchObject({
    note: 'Packed carefully',
    customer_note: false,
  });
  await expect(page.getByText('Бележката е добавена')).toBeVisible();
  await expect(page.getByText('Packed carefully')).toBeVisible();

  await page.getByLabel('Номер за проследяване').fill('TRK-123');
  await page.getByLabel('Куриер').fill('Speedy');
  await page.getByRole('button', { name: 'Запази и уведоми клиента' }).click();
  const tracking = (await body(mock, 'PUT', 'orders/4', 2)) as { meta_data: Item[] };
  expect(tracking.meta_data.find((m) => m.key === '_storeos_tracking')?.value).toMatchObject({
    number: 'TRK-123',
    carrier: 'Speedy',
  });
  const note = await body(mock, 'POST', 'orders/4/notes', 2);
  expect(note.customer_note).toBe(true);
  expect(note.note).toContain('TRK-123');
  await done();
});

test('partial refund of one of two units restocks and leaves only one refundable', async () => {
  const { page, mock, done } = await open({}, (m) => {
    Object.assign(m.seed.orders[3]!, {
      total: '20.00',
      line_items: [
        { id: 40, name: 'Item 4', product_id: 4, quantity: 2, total: '20.00', taxes: [] },
      ],
    });
  });
  await goto(page, 'orders/4');
  const openRefund = () => page.getByRole('button', { name: 'Refund', exact: true }).click();
  await openRefund();
  const dialog = page.getByRole('dialog', { name: /Refund order #4/ });
  const qty = dialog.getByLabel('Quantity to refund for Item 4');
  await qty.fill('1');
  await dialog.getByLabel(/Restock refunded items/).check();
  await dialog.getByRole('button', { name: 'Refund', exact: true }).click();
  expect(await body(mock, 'POST', 'orders/4/refunds')).toMatchObject({
    amount: '10.00',
    api_restock: true,
    line_items: [{ id: 40, quantity: 1, refund_total: '10.00' }],
  });
  await expect(page.getByText('Refund created')).toBeVisible();
  expect(mock.find('products', 4)?.stock_quantity).toBe(5);

  await openRefund();
  const row = dialog.getByRole('row').filter({ hasText: 'Item 4' });
  await expect(row.getByRole('cell').nth(1)).toHaveText('1 / 10'); // "Left": quantity / amount
  await done();
});
