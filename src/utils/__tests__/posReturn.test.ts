import { setCurrentLanguage } from '../i18n';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  apiRefundFor,
  buildReturnReceipt,
  loadReturns,
  parseOrderNumber,
  returnsInRange,
  saveReturn,
  toPosReturn,
  POS_RETURNS_KEY,
  remainingSale,
  submitReturn,
  confirmReturns,
} from '../posReturn';
import { renderReceiptHtml } from '../receipt';
import { RECENT_TRANSACTIONS_KEY } from '../posOfflineSale';
import { createMockOrder, createMockLineItem } from '../../__test_utils__/mockFactories';

beforeAll(() => setCurrentLanguage('bg'));

const order = createMockOrder({
  id: 55,
  line_items: [
    createMockLineItem({ id: 7, product_id: 99, name: 'Widget', quantity: 2, total: '50.00' }),
  ],
});
const request = {
  amount: '25.00',
  line_items: [{ id: 7, quantity: 1, refund_total: '25.00', refund_tax: [] }],
  api_restock: true,
};

describe('posReturn', () => {
  beforeEach(() => localStorage.clear());

  it('parses order numbers', () => {
    expect(parseOrderNumber(' #1234 ')).toBe(1234);
    expect(parseOrderNumber('77')).toBe(77);
    expect(parseOrderNumber('abc')).toBeNull();
    expect(parseOrderNumber('0')).toBeNull();
  });

  it('only uses the gateway for the original method', () => {
    expect(apiRefundFor('cash')).toBe(false);
    expect(apiRefundFor('original')).toBe(true);
  });

  it('builds a return record from a refund request', () => {
    const r = toPosReturn(order, request, 9, 'cash', undefined, '2026-01-01T10:00:00.000Z');
    expect(r).toMatchObject({ orderId: 55, refundId: 9, total: 25, restocked: true });
    expect(r.items).toEqual([{ productId: 99, name: 'Widget', quantity: 1, amount: 25 }]);
  });

  it('saves returns, marks a full return and filters by range', () => {
    localStorage.setItem(RECENT_TRANSACTIONS_KEY, JSON.stringify([{ id: 55 }, { id: 56 }]));
    const r = toPosReturn(order, request, 9, 'cash', undefined, '2026-01-01T10:00:00.000Z');
    saveReturn(r, true);
    expect(loadReturns()).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(RECENT_TRANSACTIONS_KEY)!)).toEqual([
      { id: 55, refunded: true },
      { id: 56 },
    ]);
    const t = new Date('2026-01-01T00:00:00.000Z').getTime();
    expect(returnsInRange([r], t, t + 86400000)).toHaveLength(1);
    expect(returnsInRange([r], t + 86400000, t + 2 * 86400000)).toHaveLength(0);
    localStorage.setItem(POS_RETURNS_KEY, 'garbage');
    expect(loadReturns()).toEqual([]);
  });

  it('builds a negative refund receipt', () => {
    const r = toPosReturn(order, request, 9, 'cash');
    const receipt = buildReturnReceipt(r, 'Shop');
    expect(receipt.kind).toBe('refund');
    expect(receipt.total).toBe(-25);
    expect(receipt.lines[0]?.total).toBe(-25);
    const html = renderReceiptHtml(receipt);
    expect(html).toContain('ВЪЗСТАНОВЯВАНЕ');
    expect(html).not.toContain('Благодарим');
  });

  it('scopes returns and transaction marking per store', () => {
    localStorage.setItem(
      RECENT_TRANSACTIONS_KEY,
      JSON.stringify([{ id: 55, storeId: 'b' }, { id: 55, storeId: 'a' }, { id: 55 }])
    );
    const a = toPosReturn(order, request, 1, 'cash', 'a');
    const legacy = { ...toPosReturn(order, request, 2, 'cash'), storeId: undefined };
    saveReturn(a, true);
    saveReturn(legacy);
    expect(loadReturns('a')).toHaveLength(2);
    expect(loadReturns('b')).toHaveLength(1); // only the legacy record
    const txs = JSON.parse(localStorage.getItem(RECENT_TRANSACTIONS_KEY)!);
    expect(txs).toEqual([
      { id: 55, storeId: 'b' },
      { id: 55, storeId: 'a', refunded: true },
      { id: 55, refunded: true },
    ]);
  });

  it('notifies the transaction list when saving', () => {
    const fn = vi.fn();
    window.addEventListener('pos-transactions-changed', fn);
    saveReturn(toPosReturn(order, request, 1, 'cash', 'a'));
    window.removeEventListener('pos-transactions-changed', fn);
    expect(fn).toHaveBeenCalled();
  });

  it('scales remaining item amounts down to what was paid after a sale discount', () => {
    const items = [
      { productId: 1, name: 'A', quantity: 1, price: 30 },
      { productId: 2, name: 'B', quantity: 1, price: 10 },
    ];
    const r = remainingSale({ id: 1, total: 36, items });
    expect(r.items.map((i) => i.amount)).toEqual([27, 9]);
  });
});

describe('lost refund responses', () => {
  const sale = { id: 77, line_items: [] };
  const full = { amount: '10.00', line_items: [], api_restock: false };
  const opts = { method: 'original' as const, storeId: 's1', fully: true };
  beforeEach(() => localStorage.clear());

  it('records a refund the server completed, exactly once', async () => {
    const createRefund = vi.fn().mockResolvedValue({ success: false, code: 'timeout', error: 't' });
    await submitReturn({ createRefund }, sale, full, opts);
    expect(loadReturns('s1')).toEqual([]);
    const server = [{ id: 5, meta_data: createRefund.mock.calls[0]![1].meta_data }];

    expect(confirmReturns(77, 's1', [{ id: 4, meta_data: [] }])).toBe(0);
    expect(confirmReturns(77, 's1', server)).toBe(1);
    expect(confirmReturns(77, 's1', server)).toBe(0);
    expect(loadReturns('s1')).toMatchObject([{ orderId: 77, refundId: 5, total: 10 }]);
  });

  it('keeps nothing pending after a confirmed refund', async () => {
    const createRefund = vi.fn().mockResolvedValue({ success: true, data: { id: 9 } });
    await submitReturn({ createRefund }, sale, full, opts);
    const meta_data = createRefund.mock.calls[0]![1].meta_data;
    expect(confirmReturns(77, 's1', [{ id: 9, meta_data }])).toBe(0);
    expect(loadReturns('s1')).toHaveLength(1);
  });
});
