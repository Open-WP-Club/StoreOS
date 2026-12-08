import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import useStoreConfig from '../storeConfigStore';
import useCache from '../cacheStore';
import { usePOSStore } from '../posStore';
import type { WooCommerceProduct, WooCommerceStore } from '../../types';

const store = (id: string) => ({ id, name: id, url: `https://${id}.test` }) as WooCommerceStore;
const product = (id: number, name: string) =>
  ({ id, name, price: '1', date_created: '2020-01-01' }) as WooCommerceProduct;

describe('switching stores', () => {
  beforeEach(() => {
    useStoreConfig.setState({ stores: [store('a'), store('b')], currentStoreId: 'a' });
    usePOSStore.getState().clearCart();
  });

  it('re-renders subscribers of the selected store', () => {
    const { result } = renderHook(() => useStoreConfig((s) => s.getCurrentStore()));
    act(() => useStoreConfig.getState().setCurrentStore('b'));
    expect(result.current?.id).toBe('b');
  });

  it('empties the memory cache and the POS cart', async () => {
    await useCache.getState().setCachedData('products', [product(1, 'Alpha')], 'a');
    usePOSStore.getState().addToCart(product(1, 'Alpha'));

    useStoreConfig.getState().setCurrentStore('b');

    expect(useCache.getState().cache.products.data).toBeNull();
    expect(usePOSStore.getState().cart).toEqual([]);
  });

  it('drops a late write and lastSync from the previous store', async () => {
    useStoreConfig.getState().setCurrentStore('b');

    await useCache.getState().setCachedData('products', [product(1, 'Alpha')], 'a');
    await useCache.getState().setProductsLastSync('2030-01-01', 'a');

    expect(useCache.getState().cache.products.data).toBeNull();
    expect(useCache.getState().cache.products.lastSync).toBeFalsy();
  });
});
