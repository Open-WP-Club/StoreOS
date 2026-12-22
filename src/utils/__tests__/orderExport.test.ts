import { describe, it, expect } from 'vitest';
import { orderExportColumns, CUSTOMER_EXPORT_COLUMNS } from '../orderExport';
import { convertToCSV } from '../csvExport';
import { autoMapHeaders } from '../csvImport';
import { CUSTOMER_IMPORT_FIELDS } from '../customerImport';
import type { WooCommerceOrder, WooCommerceCustomer } from '../../types';

const order = (o: Record<string, unknown>): WooCommerceOrder => o as unknown as WooCommerceOrder;

describe('order export', () => {
  it('one row per order with items joined and shipping address', () => {
    const csv = convertToCSV(
      [
        order({
          id: 7,
          status: 'processing',
          total: '25.00',
          currency: 'EUR',
          payment_method_title: 'Card',
          billing: { first_name: 'Ivan', last_name: 'P', email: 'i@example.bg', phone: '123' },
          shipping: { address_1: 'Main 1', city: 'Sofia', postcode: '1000', country: 'BG' },
          line_items: [
            { name: 'A', quantity: 2 },
            { name: 'B', quantity: 1 },
          ],
        }),
      ],
      orderExportColumns()
    );
    const lines = csv.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('A x2 | B x1');
    expect(lines[1]).toContain('"Main 1, Sofia, 1000, BG"');
    expect(lines[1]).toContain('EUR');
  });

  it('neutralizes a formula in a customer name', () => {
    const csv = convertToCSV(
      [order({ id: 1, billing: { first_name: '=HYPERLINK("http://x")' }, line_items: [] })],
      orderExportColumns()
    );
    expect(csv.split('\n')[1]).toContain(`"'=HYPERLINK(""http://x"")"`);
  });

  it('composite cell parts with leading triggers are neutralized individually', () => {
    const csv = convertToCSV(
      [
        order({
          id: 1,
          billing: {},
          shipping: { address_1: '=cmd', city: '@x', country: 'BG' },
          line_items: [
            { name: '=1+1', quantity: 1 },
            { name: 'ok', quantity: 2 },
            { name: '-2', quantity: 1 },
          ],
        }),
      ],
      orderExportColumns()
    );
    expect(csv).toContain("'=1+1 x1 | ok x2 | '-2 x1");
    expect(csv).toContain("'=cmd, '@x, BG");
  });

  it('pins the orders CSV: ISO date and raw total, column order', () => {
    const cols = orderExportColumns();
    expect(cols.map((c) => c.key)).toEqual([
      'id',
      'date_created',
      'status',
      'billing.first_name',
      'billing.last_name',
      'billing.email',
      'billing.phone',
      'total',
      'currency',
      'payment_method_title',
      'line_items',
      'shipping',
    ]);
    const csv = convertToCSV(
      [order({ id: 3, date_created: '2026-12-01T10:20:30', total: '1234.50', billing: {} })],
      cols
    );
    expect(csv.split('\n')[1]).toMatch(/^3,2026-12-01T10:20:30,,,,,,1234\.50,/);
  });

  it('customer export headers round-trip through the customer import mapping', () => {
    const headers = CUSTOMER_EXPORT_COLUMNS.map((c) => c.label ?? c.key);
    const m = autoMapHeaders(headers, CUSTOMER_IMPORT_FIELDS);
    for (const { field } of CUSTOMER_IMPORT_FIELDS) expect(m[field]).toBeGreaterThanOrEqual(0);
    const csv = convertToCSV(
      [
        {
          email: 'a@b.bg',
          first_name: 'A',
          last_name: 'B',
          billing: { city: 'Sofia' },
        } as unknown as WooCommerceCustomer,
      ],
      CUSTOMER_EXPORT_COLUMNS
    );
    expect(csv.split('\n')[0]).toBe(headers.join(','));
  });
});
