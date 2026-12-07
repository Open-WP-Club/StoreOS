import { describe, it, expect } from 'vitest';
import { computeProfit } from '../profitReport';
import { getCost, costMeta, productMargin, META_COST } from '../costPrice';
import type { Order } from '../../types';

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

  it('subtracts refunds net of tax from revenue and leaves COGS', () => {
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
