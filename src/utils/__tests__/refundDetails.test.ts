import { describe, it, expect, vi, beforeEach } from 'vitest';
import { loadRefundDetails } from '../refundDetails';
import type { Order, WooCommerceStore } from '../../types';

const getOrderRefunds = vi.fn();
vi.mock('../../services/woocommerce', () => ({
  default: class {
    getOrderRefunds = (id: number) => getOrderRefunds(id);
  },
}));

const store = { id: 's1' } as WooCommerceStore;
const order = (id: number): Order => ({ id, refunds: [{ id: id * 10 }] }) as unknown as Order;

describe('loadRefundDetails', () => {
  let running = 0;
  let peak = 0;
  beforeEach(() => {
    getOrderRefunds.mockImplementation(async (id: number) => {
      peak = Math.max(peak, ++running);
      await Promise.resolve();
      running--;
      return id === 3 ? { success: false, error: 'boom' } : { success: true, data: [] };
    });
  });

  it('bounds concurrency, skips failures and caches successes', async () => {
    const orders = Array.from({ length: 10 }, (_, i) => order(i + 1));
    const first = await loadRefundDetails(store, orders);
    expect(first.size).toBe(9);
    expect(peak).toBe(4);
    getOrderRefunds.mockClear();
    await loadRefundDetails(store, orders);
    expect(getOrderRefunds.mock.calls).toEqual([[3]]);
  });
});
