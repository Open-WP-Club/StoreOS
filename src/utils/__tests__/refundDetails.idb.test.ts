import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import type { Order, WooCommerceStore } from '../../types';

const getOrderRefunds = vi.fn();
vi.mock('../../services/woocommerce', () => ({
  default: class {
    getOrderRefunds = (id: number) => getOrderRefunds(id);
  },
}));

const store = { id: 'persist-store' } as WooCommerceStore;
const order = { id: 7, refunds: [{ id: 70 }] } as unknown as Order;

describe('loadRefundDetails persistence', () => {
  it('survives a restart: details come back from IndexedDB without a fetch', async () => {
    getOrderRefunds.mockResolvedValue({ success: true, data: [{ id: 99 }] });
    vi.resetModules();
    const { loadRefundDetails: first } = await import('../refundDetails');
    await first(store, [order]);
    expect(getOrderRefunds).toHaveBeenCalledTimes(1);

    vi.resetModules(); // fresh in-memory cache, same IndexedDB
    const { loadRefundDetails: second } = await import('../refundDetails');
    const again = await second(store, [order]);
    expect(getOrderRefunds).toHaveBeenCalledTimes(1);
    expect(again.get(7)).toEqual([{ id: 99 }]);
  });
});
