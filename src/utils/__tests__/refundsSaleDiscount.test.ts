import { describe, it, expect } from 'vitest';
import { getRefundableItems, buildRefundRequest } from '../refunds';
import { createMockLineItem } from '../../__test_utils__/mockFactories';
import type { OrderRefundDetail, WooCommerceOrder } from '../../types';

const line = (id: number, quantity: number, total: string, tax: string) =>
  createMockLineItem({
    id,
    quantity,
    total,
    total_tax: tax,
    taxes: [{ id: 1, total: tax, subtotal: tax }],
  });

// 3 x 10 + 1 x 10, VAT 20%, 10.00 sale discount (+2.00 VAT) as a negative fee: paid 36.00.
const items = [line(1, 3, '30.00', '6.00'), line(2, 1, '10.00', '2.00')];
const order = {
  total: '36.00',
  shipping_total: '0.00',
  shipping_tax: '0.00',
  fee_lines: [{ total: '-10.00', total_tax: '-2.00' }],
} as unknown as WooCommerceOrder;

const asRefund = (
  amount: string,
  lines: Array<{ id: number; quantity: number; refund_total: string; tax: string }>
): OrderRefundDetail => ({
  id: 1,
  reason: '',
  total: `-${amount}`,
  amount,
  line_items: lines.map((l) => ({
    id: 100 + l.id,
    quantity: -l.quantity,
    total: `-${l.refund_total}`,
    total_tax: `-${l.tax}`,
    meta_data: [{ id: 1, key: '_refunded_item_id', value: String(l.id) }],
  })),
});

/** Return the given quantities one step at a time; gives the amount refunded at each step. */
function returnInSteps(o: WooCommerceOrder, steps: Array<Record<number, number>>): number[] {
  const refunds: OrderRefundDetail[] = [];
  return steps.map((step) => {
    const selections = Object.fromEntries(
      Object.entries(step).map(([id, quantity]) => [id, { quantity }])
    );
    const r = buildRefundRequest(getRefundableItems(items, refunds, o), selections, {
      restock: false,
    });
    if (!r.ok) throw new Error(r.error);
    refunds.push(
      asRefund(
        r.request.amount,
        r.request.line_items.map((l) => ({
          ...l,
          tax: l.refund_tax.reduce((s, t) => s + Number(t.refund_total), 0).toFixed(2),
        }))
      )
    );
    return r.total;
  });
}

describe('refunds with a sale-level discount fee', () => {
  it('returns only what was paid for an item', () => {
    expect(returnInSteps(order, [{ 2: 1 }])).toEqual([9]);
  });

  it('returning everything at once equals the amount paid', () => {
    expect(returnInSteps(order, [{ 1: 3, 2: 1 }])).toEqual([36]);
  });

  it('stepwise returns sum exactly to the amount paid despite rounding', () => {
    const odd = {
      ...order,
      total: '34.79',
      fee_lines: [{ total: '-11.01', total_tax: '-2.20' }],
    } as unknown as WooCommerceOrder;
    const totals = returnInSteps(odd, [{ 1: 1 }, { 1: 1 }, { 2: 1 }, { 1: 1 }]);
    expect(totals.reduce((s, n) => s + Math.round(n * 100), 0)).toBe(3479);
  });

  it('never exceeds what is left after an amount-only refund', () => {
    const rows = getRefundableItems(items, [asRefund('30.00', [])], order);
    const r = buildRefundRequest(rows, { 1: { quantity: 3 } }, { restock: false });
    expect(r.ok && r.request.amount).toBe('6.00');
  });
});
