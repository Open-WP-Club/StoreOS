import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Real DataManager + real cache store + (fake) IndexedDB; only the network is faked.
const api = vi.hoisted(() => ({
  getAllOrders: vi.fn(),
  getAllProducts: vi.fn(),
  getOrdersSince: vi.fn(),
  getProductsSince: vi.fn(),
}));
vi.mock('../../services/woocommerce', () => ({
  default: class {
    constructor() {
      return api;
    }
  },
}));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => ({ error: vi.fn() }) }));

const order = (id: number, status: string) => ({ id, status, billing: {} });
const product = (id: number) => ({ id, date_modified: '2020-01-01T00:00:00' });

// Same shape as paginatedFetch: report the batch, then resolve with the same objects.
const serve =
  (items: unknown[]) => async (_p: unknown, onBatch: (info: Record<string, unknown>) => void) => {
    onBatch({ allData: items, currentPage: 1, totalPages: 1, totalItems: items.length });
    return { success: true, data: items };
  };

/** Fresh JS memory (= app restart); IndexedDB survives. */
async function boot() {
  cleanup();
  vi.resetModules();
  const { useStoreConfig, useCache } = await import('../../stores');
  useStoreConfig.setState({
    stores: [
      {
        id: 's1',
        name: 'S',
        url: 'https://x.test',
        consumerKey: 'a',
        consumerSecret: 'b',
      } as never,
    ],
    currentStoreId: 's1',
  });
  const { default: DataManager } = await import('../DataManager');
  return { useCache, DataManager };
}

const settle = () => new Promise((r) => setTimeout(r, 150));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  api.getAllProducts.mockImplementation(serve([product(1), product(2)]));
  api.getProductsSince.mockResolvedValue({ success: true, data: [] });
  api.getOrdersSince.mockResolvedValue({ success: true, data: [] });
});

describe('cache survives an app restart', () => {
  it('drops a half-written v4 cache but keeps the offline queue', async () => {
    await new Promise<void>((resolve) => {
      const req = indexedDB.open('woocommerce-cache', 4);
      req.onupgradeneeded = () => {
        for (const s of ['products', 'orders', 'customers', 'coupons', 'offline_queue'])
          req.result.createObjectStore(s);
        for (const s of ['products', 'orders', 'customers', 'coupons'])
          req.result.createObjectStore(`${s}_items`, { keyPath: 'id' });
        const meta = { data: null, timestamp: Date.now() };
        req.transaction!.objectStore('orders').put(meta, 'meta:s1_recent');
        req.transaction!.objectStore('offline_queue').put({ ...meta, data: ['op'] }, 'q');
      };
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
    vi.resetModules();
    const idb = await import('../../utils/indexedDBCache');
    expect(await idb.getCollection('orders', 's1_recent', 60_000)).toBeNull();
    expect(await idb.getFromCache('offline_queue', 'q', 60_000)).toEqual(['op']);
  });

  it.each([
    ['all completed', [order(1, 'completed'), order(2, 'completed')]],
    ['mixed', [order(1, 'processing'), order(2, 'completed')]],
    ['all active', [order(1, 'processing'), order(2, 'on-hold')]],
  ])('orders (%s) and products are on disk after the first load', async (_n, orders) => {
    api.getAllOrders.mockImplementation(serve(orders));
    const first = await boot();
    render(<first.DataManager />);
    await waitFor(() => expect(api.getAllProducts).toHaveBeenCalled());
    await settle();

    const second = await boot();
    const cached = await second.useCache.getState().getCachedData('orders');
    expect(cached?.map((o) => o.id).sort()).toEqual([1, 2]);
    expect(await second.useCache.getState().getCachedData('products')).toHaveLength(2);
  });

  it('keeps refreshing after a restart that was served from cache', async () => {
    api.getAllOrders.mockImplementation(serve([order(1, 'completed')]));
    const first = await boot();
    render(<first.DataManager />);
    await waitFor(() => expect(api.getAllProducts).toHaveBeenCalled());
    await settle();

    const second = await boot();
    api.getAllOrders.mockClear();
    render(<second.DataManager />);
    await settle();
    expect(api.getAllOrders).not.toHaveBeenCalled();

    const later = Date.now() + 6 * 60 * 1000;
    const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
    document.dispatchEvent(new Event('visibilitychange'));
    await waitFor(() => expect(api.getAllOrders).toHaveBeenCalled());
    clock.mockRestore();
  });

  it.each(['orders', 'products'] as const)(
    'refetches %s when only half of the split cache is on disk',
    async (type) => {
      api.getAllOrders.mockImplementation(serve([order(1, 'completed')]));
      vi.resetModules();
      const { saveCollection, saveToCache } = await import('../../utils/indexedDBCache');
      await saveCollection(type, 's1_recent', []);
      if (type === 'products') await saveToCache('products', 's1_lastSync', '2020-01-01T00:00:00');
      api.getProductsSince.mockResolvedValue({ success: true, data: [product(9)] });

      const app = await boot();
      render(<app.DataManager />);
      await waitFor(() => expect(app.useCache.getState().cache[type].data?.length).toBeTruthy());
      await settle();
      expect(type === 'orders' ? api.getAllOrders : api.getAllProducts).toHaveBeenCalled();
    }
  );
});
