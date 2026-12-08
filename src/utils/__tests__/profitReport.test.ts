import { describe, it, expect } from 'vitest';
import { computeProfit } from '../profitReport';
import { getCost, costMeta, productMargin, META_COST } from '../costPrice';
import { baseTaxRates } from '../marginTax';
import { sortItems } from '../listView';
import type { Order, OrderRefundDetail, WooCommerceTaxRate } from '../../types';

const order = (
  status: string,
  items: Array<[number, number, string]>,
  date = '2026-01-10T00:00:00'
): Order =>
  ({
    status,
    date_created: date,
    line_items: items.map(([product_id, quantity, total]) => ({
      product_id,
      quantity,
      total,
      name: `P${product_id}`,
    })),
  }) as unknown as Order;
const prod = (id: number, cost?: string) => ({
  id,
  meta_data: cost === undefined ? [] : [{ key: META_COST, value: cost }],
});

describe('costPrice', () => {
  it('reads and writes cost meta', () => {
    expect(getCost(prod(1, '2.5'))).toBe(2.5);
    expect(getCost(prod(1))).toBeNull();
    expect(getCost(prod(1, 'abc'))).toBeNull();
    expect(costMeta(3)).toEqual({ key: META_COST, value: '3' });
    expect(costMeta(null).value).toBe('');
  });
});

describe('computeProfit', () => {
  const since = new Date('2026-01-01');
  it('computes revenue, COGS, margin and excludes non-completed/old orders', () => {
    const r = computeProfit(
      [
        order('completed', [
          [1, 2, '20'],
          [2, 1, '10'],
        ]),
        order('cancelled', [[1, 5, '50']]),
        order('refunded', [[1, 5, '50']]),
        order('completed', [[1, 1, '10']], '2025-01-01T00:00:00'),
      ],
      [prod(1, '4'), prod(2)],
      since
    );
    expect(r.revenue).toBe(30);
    expect(r.cogs).toBe(8);
    expect(r.grossProfit).toBe(22);
    expect(r.margin).toBeCloseTo(73.33, 1);
    expect(r.missingCost).toBe(1);
    expect(r.products[0]?.productId).toBe(1);
  });
  it('handles no sales', () => {
    expect(computeProfit([], [], since).margin).toBeNull();
  });
});

describe('partial refunds', () => {
  const since = new Date('2026-01-01');
  const refunded = (status: string, refunds: string[]): Order => ({
    ...order(status, [
      [1, 1, '60'],
      [2, 1, '40'],
    ]),
    total: '120',
    total_tax: '20',
    refunds: refunds.map((total, id) => ({ id, total, reason: '' })),
  });
  const products = [prod(1, '10'), prod(2, '10')];

  it('without details, subtracts refunds net of tax from revenue and leaves COGS', () => {
    const r = computeProfit([refunded('completed', ['-12', '-12'])], products, since);
    expect(r.revenue).toBeCloseTo(80);
    expect(r.cogs).toBe(20);
    expect(r.products.find((p) => p.productId === 1)?.revenue).toBeCloseTo(48);
  });
  it('never goes below zero and ignores fully refunded orders', () => {
    expect(computeProfit([refunded('completed', ['-500'])], products, since).revenue).toBe(0);
    const full = computeProfit([refunded('refunded', ['-120'])], products, since);
    expect(full.revenue).toBe(0);
    expect(full.cogs).toBe(0);
  });
});

describe('productMargin', () => {
  it('is null without cost or price', () => {
    expect(productMargin({ ...prod(1, '4'), price: '10' })).toBe(60);
    expect(productMargin({ ...prod(1, '15'), price: '10' })).toBe(-50);
    expect(productMargin({ ...prod(1), price: '10' })).toBeNull();
    expect(productMargin({ ...prod(1, '4'), price: '' })).toBeNull();
  });
});

describe('exact refunds', () => {
  const since = new Date('2026-01-01');
  const o = {
    ...order('completed', []),
    id: 7,
    total: '130',
    total_tax: '20',
    line_items: [
      { id: 11, product_id: 1, quantity: 3, total: '60', name: 'A' },
      { id: 12, product_id: 2, quantity: 1, total: '40', name: 'B' },
    ],
    refunds: [{ id: 1, total: '-34', reason: '' }],
  } as unknown as Order;
  const products = [prod(1, '10'), prod(2, '10')];
  const detail = (extra: Partial<OrderRefundDetail>): Map<number, OrderRefundDetail[]> =>
    new Map([[7, [{ id: 1, reason: '', total: '', line_items: [], ...extra }]]]);

  it('takes refunded quantity out of COGS and the exact amount off that line only', () => {
    const r = computeProfit(
      [o],
      products,
      since,
      detail({
        amount: '34',
        line_items: [
          {
            id: 99,
            quantity: -1,
            total: '-20',
            total_tax: '-4',
            meta_data: [{ id: 1, key: '_refunded_item_id', value: '11' }],
          },
        ],
        shipping_lines: [{ total: '-10', total_tax: '0' }],
      })
    );
    expect(r.revenue).toBeCloseTo(80);
    expect(r.cogs).toBe(30);
    expect(r.products.find((p) => p.productId === 2)?.revenue).toBe(40);
    expect(r.estimatedRefunds).toBe(0);
  });

  it('spreads an amount-only refund proportionally and keeps COGS', () => {
    const r = computeProfit([o], products, since, detail({ amount: '13' }));
    expect(r.revenue).toBeCloseTo(89);
    expect(r.cogs).toBe(40);
  });

  it('counts orders whose details are missing', () => {
    expect(computeProfit([o], products, since).estimatedRefunds).toBe(1);
  });
});

describe('tax-aware margin', () => {
  const rate = (extra: Partial<WooCommerceTaxRate>): WooCommerceTaxRate => ({
    ...({ country: 'BG', state: '', rate: '20' } as WooCommerceTaxRate),
    priority: 1,
    order: 0,
    class: 'standard',
    ...extra,
  });

  it('picks the base location rate per class', () => {
    const rates = baseTaxRates(
      [
        rate({ country: '', rate: '5' }),
        rate({}),
        rate({ country: 'DE', rate: '19' }),
        rate({ class: 'reduced-rate', rate: '9' }),
        rate({ priority: 2, rate: '10', compound: true }),
      ],
      'BG'
    );
    expect(rates.standard).toBeCloseTo(0.32);
    expect(rates['reduced-rate']).toBeCloseTo(0.09);
  });

  it('strips tax only from taxable tax-inclusive prices', () => {
    const tax = { pricesIncludeTax: true, rates: { standard: 0.2 } };
    const p = { ...prod(1, '5'), price: '12' };
    expect(productMargin(p, tax)).toBeCloseTo(50);
    expect(productMargin({ ...p, tax_status: 'none' }, tax)).toBeCloseTo(58.33, 1);
    expect(productMargin(p, { ...tax, pricesIncludeTax: false })).toBeCloseTo(58.33, 1);
  });

  it('sorts unknown margins last in both directions', () => {
    const get = { m: (n: number) => n };
    expect(sortItems([NaN, 2, 1], { key: 'm', dir: 'asc' }, get)).toEqual([1, 2, NaN]);
    expect(sortItems([NaN, 1, 2], { key: 'm', dir: 'desc' }, get)).toEqual([2, 1, NaN]);
  });
});
