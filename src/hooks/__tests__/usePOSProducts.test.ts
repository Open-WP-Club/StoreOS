import { vi, Mock } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { usePOSProducts } from '../usePOSProducts';
import { useStoreConfig, useCache } from '../../stores';
import WooCommerceService from '../../services/woocommerce';
import { createMockStore, createMockProduct } from '../../__test_utils__';
import type { WooCommerceProduct } from '../../types';
import type { KeyboardEvent } from 'react';
import useOffline from '../../stores/offlineStore';
import useAppSettings from '../../stores/appSettingsStore';

vi.mock('../../stores', () => ({
  useStoreConfig: vi.fn(),
  useCache: vi.fn(),
}));
vi.mock('../../services/woocommerce');
const mockToast = { error: vi.fn(), success: vi.fn(), warning: vi.fn() };
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => mockToast }));

// Mock IntersectionObserver
const mockObserve = vi.fn();
const mockDisconnect = vi.fn();
global.IntersectionObserver = vi.fn().mockImplementation(() => ({
  observe: mockObserve,
  disconnect: mockDisconnect,
  unobserve: vi.fn(),
}));

describe('usePOSProducts', () => {
  const mockStore = createMockStore({
    loadingSettings: {
      batchSize: 50,
      batchDelay: 500,
      retryDelaySeconds: 5,
      posInfiniteScroll: true,
    },
  });
  const mockGetProducts = vi.fn();
  const mockAddToCart = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });

    (useStoreConfig as unknown as Mock).mockImplementation(
      (selector?: (state: unknown) => unknown) => {
        const state = { getCurrentStore: () => mockStore };
        return selector ? selector(state) : state;
      }
    );

    (useCache as unknown as Mock).mockImplementation((selector?: (state: unknown) => unknown) => {
      const state = { cache: { products: { data: null } } };
      return selector ? selector(state) : state;
    });

    (WooCommerceService as Mock).mockImplementation(function () {
      return {
        getProducts: mockGetProducts,
      };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should start with loading state', async () => {
    mockGetProducts.mockResolvedValue({ success: true, data: [], headers: {} });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    expect(result.current.loading).toBe(true);

    // Wait for async effects to settle
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
  });

  it('should load products from API', async () => {
    const products = [
      createMockProduct({ id: 1, name: 'P1', status: 'publish', stock_status: 'instock' }),
      createMockProduct({ id: 2, name: 'P2', status: 'publish', stock_status: 'instock' }),
    ];
    mockGetProducts.mockResolvedValue({
      success: true,
      data: products,
      headers: { 'x-wp-total': '2', 'x-wp-totalpages': '1' },
    });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.products).toHaveLength(2);
    expect(result.current.totalProducts).toBe(2);
  });

  it('should use cache when available', async () => {
    const cachedProducts = [
      createMockProduct({ id: 1, status: 'publish', stock_status: 'instock' }),
      createMockProduct({ id: 2, status: 'publish', stock_status: 'instock' }),
    ] as WooCommerceProduct[];

    (useCache as unknown as Mock).mockImplementation((selector?: (state: unknown) => unknown) => {
      const state = { cache: { products: { data: cachedProducts } } };
      return selector ? selector(state) : state;
    });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.products).toHaveLength(2);
    expect(mockGetProducts).not.toHaveBeenCalled();
  });

  it('should filter products by search term', async () => {
    const products = [
      createMockProduct({ id: 1, name: 'Apple', status: 'publish', stock_status: 'instock' }),
      createMockProduct({ id: 2, name: 'Banana', status: 'publish', stock_status: 'instock' }),
    ] as WooCommerceProduct[];

    (useCache as unknown as Mock).mockImplementation((selector?: (state: unknown) => unknown) => {
      const state = { cache: { products: { data: products } } };
      return selector ? selector(state) : state;
    });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setSearchTerm('apple');
    });

    expect(result.current.filteredProducts).toHaveLength(1);
    expect(result.current.filteredProducts[0]!.name).toBe('Apple');
  });

  it('should filter out out-of-stock products', async () => {
    const products = [
      createMockProduct({ id: 1, status: 'publish', stock_status: 'instock' }),
      createMockProduct({ id: 2, status: 'publish', stock_status: 'outofstock' }),
    ] as WooCommerceProduct[];

    (useCache as unknown as Mock).mockImplementation((selector?: (state: unknown) => unknown) => {
      const state = { cache: { products: { data: products } } };
      return selector ? selector(state) : state;
    });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.filteredProducts).toHaveLength(1);
  });

  it('should extract categories from products', async () => {
    const products = [
      createMockProduct({
        id: 1,
        status: 'publish',
        stock_status: 'instock',
        categories: [{ id: 1, name: 'Drinks', slug: 'drinks' }],
      }),
      createMockProduct({
        id: 2,
        status: 'publish',
        stock_status: 'instock',
        categories: [{ id: 2, name: 'Food', slug: 'food' }],
      }),
    ] as WooCommerceProduct[];

    (useCache as unknown as Mock).mockImplementation((selector?: (state: unknown) => unknown) => {
      const state = { cache: { products: { data: products } } };
      return selector ? selector(state) : state;
    });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.categories).toContain('Drinks');
    expect(result.current.categories).toContain('Food');
  });

  it('should filter by selected category', async () => {
    const products = [
      createMockProduct({
        id: 1,
        name: 'Cola',
        status: 'publish',
        stock_status: 'instock',
        categories: [{ id: 1, name: 'Drinks', slug: 'drinks' }],
      }),
      createMockProduct({
        id: 2,
        name: 'Pizza',
        status: 'publish',
        stock_status: 'instock',
        categories: [{ id: 2, name: 'Food', slug: 'food' }],
      }),
    ] as WooCommerceProduct[];

    (useCache as unknown as Mock).mockImplementation((selector?: (state: unknown) => unknown) => {
      const state = { cache: { products: { data: products } } };
      return selector ? selector(state) : state;
    });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setSelectedCategory('Drinks');
    });

    expect(result.current.filteredProducts).toHaveLength(1);
    expect(result.current.filteredProducts[0]!.name).toBe('Cola');
  });

  it('should handle API error with retry countdown', async () => {
    mockGetProducts.mockResolvedValue({ success: false, error: 'API Error' });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.loadError).toBe('API Error');
    expect(result.current.retryCountdown).toBeGreaterThan(0);
  });

  it('should cancel retry', async () => {
    mockGetProducts.mockResolvedValue({ success: false, error: 'API Error' });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loadError).toBe('API Error');
    });

    act(() => {
      result.current.cancelRetry();
    });

    expect(result.current.retryCountdown).toBe(0);
    expect(result.current.loadError).toBeNull();
  });

  it('should handle barcode scan (Enter key) and add to cart', async () => {
    const products = [
      createMockProduct({
        id: 1,
        name: 'Product',
        sku: 'BAR123',
        status: 'publish',
        stock_status: 'instock',
      }),
    ] as WooCommerceProduct[];

    (useCache as unknown as Mock).mockImplementation((selector?: (state: unknown) => unknown) => {
      const state = { cache: { products: { data: products } } };
      return selector ? selector(state) : state;
    });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setSearchTerm('BAR123');
    });

    act(() => {
      result.current.handleSearchKeyDown({ key: 'Enter' } as KeyboardEvent<HTMLInputElement>);
    });

    expect(mockAddToCart).toHaveBeenCalledWith(expect.objectContaining({ sku: 'BAR123' }));
  });

  it('Enter in the search box matches a barcode stored in product meta', async () => {
    const scanned = createMockProduct({
      id: 7,
      sku: 'S7',
      meta_data: [{ id: 1, key: '_ean', value: '4006381333931' }],
    });
    const data = [scanned];
    (useCache as unknown as Mock).mockImplementation((selector?: (state: unknown) => unknown) => {
      const state = { cache: { products: { data } } };
      return selector ? selector(state) : state;
    });
    const pick = vi.fn();
    const { result } = renderHook(() => usePOSProducts(mockAddToCart, pick));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setSearchTerm('4006381333931'));
    act(() =>
      result.current.handleSearchKeyDown({ key: 'Enter' } as KeyboardEvent<HTMLInputElement>)
    );
    expect(pick).toHaveBeenCalledWith(scanned);
  });

  describe('barcode API fallback', () => {
    const scan = async (code: string): Promise<void> => {
      const { result } = renderHook(() => usePOSProducts(mockAddToCart));
      await waitFor(() => expect(result.current.loading).toBe(false));
      act(() => result.current.setSearchTerm(code));
      act(() =>
        result.current.handleSearchKeyDown({ key: 'Enter' } as KeyboardEvent<HTMLInputElement>)
      );
    };

    beforeEach(() => {
      useOffline.setState({ isOnline: true });
      mockGetProducts.mockResolvedValue({ success: true, data: [], headers: {} });
    });

    it('adds a variation found by SKU via the API', async () => {
      const variation = createMockProduct({ id: 99, sku: 'VAR-1', parent_id: 5 });
      mockGetProducts.mockImplementation(async (params: { sku?: string }) => ({
        success: true,
        data: params.sku ? [variation] : [],
        headers: {},
      }));
      await scan('VAR-1');
      await waitFor(() => expect(mockAddToCart).toHaveBeenCalledWith(variation));
      expect(mockGetProducts).toHaveBeenCalledWith({ sku: 'VAR-1' });
    });

    it('toasts when the SKU is not found', async () => {
      await scan('NOPE');
      await waitFor(() =>
        expect(mockToast.warning).toHaveBeenCalledWith(expect.stringContaining('NOPE'))
      );
      expect(mockAddToCart).not.toHaveBeenCalled();
    });

    const lookup = async (
      code: string,
      cache: WooCommerceProduct[] = [],
      api?: (params: Record<string, string>) => Promise<unknown>
    ): Promise<{ status: string; result: { current: ReturnType<typeof usePOSProducts> } }> => {
      (useCache as unknown as Mock).mockImplementation((sel?: (st: unknown) => unknown) => {
        const state = { cache: { products: { data: cache } } };
        return sel ? sel(state) : state;
      });
      const { result } = renderHook(() => usePOSProducts(mockAddToCart));
      await waitFor(() => expect(result.current.loading).toBe(false));
      mockGetProducts.mockReset();
      mockGetProducts.mockImplementation(
        api ?? (async () => ({ success: true, data: [], headers: {} }))
      );
      let status = '';
      await act(async () => {
        status = await result.current.lookupScannedCode(code);
      });
      return { status, result };
    };

    it('global scan falls back to the API by SKU when the cache misses', async () => {
      const p = createMockProduct({ id: 5, sku: 'ABC-1' });
      const { status } = await lookup('ABC-1', [], async () => ({
        success: true,
        data: [p],
        headers: {},
      }));
      expect(status).toBe('added');
      expect(mockGetProducts).toHaveBeenCalledWith({ sku: 'ABC-1' });
      expect(mockAddToCart).toHaveBeenCalledWith(p);
    });

    it('falls back to global_unique_id after a SKU miss', async () => {
      const p = createMockProduct({ id: 6, sku: 'X', global_unique_id: '4006381333931' });
      const { status } = await lookup('4006381333931', [], async (params) => ({
        success: true,
        data: params.global_unique_id ? [p] : [],
        headers: {},
      }));
      expect(status).toBe('added');
      expect(mockGetProducts).toHaveBeenCalledWith({ global_unique_id: '4006381333931' });
    });

    it('global scan matches global_unique_id in the cache', async () => {
      const p = createMockProduct({ id: 7, sku: 'S', global_unique_id: '5901234123457' });
      const { status } = await lookup('5901234123457', [p]);
      expect(status).toBe('added');
      expect(mockGetProducts).not.toHaveBeenCalled();
      expect(mockAddToCart).toHaveBeenCalledWith(p);
    });

    it('API result must match the code exactly', async () => {
      const { status } = await lookup('ABC', [], async () => ({
        success: true,
        data: [createMockProduct({ id: 8, sku: 'ABC-1' })],
        headers: {},
      }));
      expect(status).toBe('unknown');
      expect(mockAddToCart).not.toHaveBeenCalled();
    });

    it('offline miss shows the not-cached error and calls no API', async () => {
      useOffline.setState({ isOnline: false });
      const { status } = await lookup('OFF-1');
      expect(status).toBe('offline');
      expect(mockGetProducts).not.toHaveBeenCalled();
      expect(mockToast.error).toHaveBeenCalledWith(expect.stringContaining('OFF-1'));
    });

    it('search-field Enter and global scan use the same lookup', async () => {
      const variation = createMockProduct({ id: 99, sku: 'VAR-1', parent_id: 5 });
      const api = async (params: Record<string, string>): Promise<unknown> => ({
        success: true,
        data: params.sku ? [variation] : [],
        headers: {},
      });
      mockGetProducts.mockImplementation(api);
      await scan('VAR-1');
      await waitFor(() => expect(mockAddToCart).toHaveBeenCalledWith(variation));
      mockAddToCart.mockClear();
      await lookup('VAR-1', [], api);
      expect(mockAddToCart).toHaveBeenCalledWith(variation);
    });

    it('success is announced via scanNotice, with no toast', async () => {
      const p = createMockProduct({ id: 5, name: 'Tee', sku: 'T-1' });
      const { result } = await lookup('T-1', [p]);
      expect(result.current.scanNotice).toMatchObject({ id: 5, name: 'Tee' });
      expect(mockToast.success).not.toHaveBeenCalled();
    });

    it('a variable product found via the API opens the picker, never the parent', async () => {
      const pick = vi.fn();
      const parent = createMockProduct({
        id: 20,
        sku: 'HOOD',
        type: 'variable',
        variations: [1, 2],
      });
      mockGetProducts.mockResolvedValue({ success: true, data: [], headers: {} });
      const { result } = renderHook(() => usePOSProducts(mockAddToCart, pick));
      await waitFor(() => expect(result.current.loading).toBe(false));
      mockGetProducts.mockResolvedValue({ success: true, data: [parent], headers: {} });
      let status = '';
      await act(async () => {
        status = await result.current.lookupScannedCode('HOOD');
      });
      expect(status).toBe('picker');
      expect(pick).toHaveBeenCalledWith(parent);
      expect(mockAddToCart).not.toHaveBeenCalled();
    });

    it('an out-of-stock item found via the API warns but is still added', async () => {
      const oos = createMockProduct({ id: 21, sku: 'OOS', stock_status: 'outofstock' });
      const { status } = await lookup('OOS', [], async () => ({
        success: true,
        data: [oos],
        headers: {},
      }));
      expect(status).toBe('added');
      expect(mockAddToCart).toHaveBeenCalledWith(oos);
      expect(mockToast.warning).toHaveBeenCalled();
    });

    it.each([['the PIN lock engages'], ['the store changes']])(
      'drops a pending lookup when %s meanwhile',
      async (what) => {
        const p = createMockProduct({ id: 22, sku: 'LATE' });
        const { result, rerender } = renderHook(() => usePOSProducts(mockAddToCart));
        await waitFor(() => expect(result.current.loading).toBe(false));
        let release: () => void = () => undefined;
        const gate = new Promise<void>((r) => (release = r));
        mockGetProducts.mockReset();
        mockGetProducts.mockImplementation(async () => {
          await gate;
          return { success: true, data: [p], headers: {} };
        });
        let pending: Promise<string> = Promise.resolve('');
        act(() => {
          pending = result.current.lookupScannedCode('LATE');
        });
        if (what === 'the PIN lock engages') {
          useAppSettings.setState({ pinEnabled: true, pinCode: 'h', isLocked: true });
        } else {
          const other = createMockStore({ id: 'other-store' });
          (useStoreConfig as unknown as Mock).mockImplementation(
            (selector?: (state: unknown) => unknown) => {
              const state = { getCurrentStore: () => other };
              return selector ? selector(state) : state;
            }
          );
          rerender();
        }
        release();
        let status = '';
        await act(async () => {
          status = await pending;
        });
        useAppSettings.setState({ pinEnabled: false, pinCode: null, isLocked: false });
        expect(status).toBe('unknown');
        expect(mockAddToCart).not.toHaveBeenCalled();
      }
    );

    it('does nothing while the app is locked', async () => {
      useAppSettings.setState({ pinEnabled: true, pinCode: 'h', isLocked: true });
      const { status } = await lookup('LOCK-1', [createMockProduct({ id: 3, sku: 'LOCK-1' })]);
      useAppSettings.setState({ pinEnabled: false, pinCode: null, isLocked: false });
      expect(status).toBe('unknown');
      expect(mockAddToCart).not.toHaveBeenCalled();
      expect(mockGetProducts).not.toHaveBeenCalled();
    });

    it('toasts when there is no current store', async () => {
      (useStoreConfig as unknown as Mock).mockImplementation(
        (selector?: (state: unknown) => unknown) => {
          const state = { getCurrentStore: () => undefined };
          return selector ? selector(state) : state;
        }
      );
      const { status } = await lookup('ANY-1');
      expect(status).toBe('unknown');
      expect(mockToast.error).toHaveBeenCalled();
    });

    it('toasts on API error', async () => {
      mockGetProducts.mockResolvedValue({ success: false, error: 'boom' });
      await scan('ERR');
      await waitFor(() =>
        expect(mockToast.error).toHaveBeenCalledWith(expect.stringContaining('boom'))
      );
    });

    it('skips the API lookup when offline', async () => {
      useOffline.setState({ isOnline: false });
      await scan('OFF');
      expect(mockGetProducts).not.toHaveBeenCalledWith({ sku: 'OFF' });
      expect(mockToast.error).toHaveBeenCalled();
    });
  });

  it('should not load when no store configured', async () => {
    (useStoreConfig as unknown as Mock).mockImplementation(
      (selector?: (state: unknown) => unknown) => {
        const state = { getCurrentStore: () => undefined };
        return selector ? selector(state) : state;
      }
    );

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(mockGetProducts).not.toHaveBeenCalled();
  });

  it('should toggle category dropdown', async () => {
    mockGetProducts.mockResolvedValue({ success: true, data: [], headers: {} });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    // Wait for async effects to settle first
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setShowCategoryDropdown(true);
    });

    expect(result.current.showCategoryDropdown).toBe(true);
  });

  it('should filter categories by search term', async () => {
    const products = [
      createMockProduct({
        id: 1,
        status: 'publish',
        stock_status: 'instock',
        categories: [{ id: 1, name: 'Electronics', slug: 'electronics' }],
      }),
      createMockProduct({
        id: 2,
        status: 'publish',
        stock_status: 'instock',
        categories: [{ id: 2, name: 'Clothing', slug: 'clothing' }],
      }),
    ] as WooCommerceProduct[];

    (useCache as unknown as Mock).mockImplementation((selector?: (state: unknown) => unknown) => {
      const state = { cache: { products: { data: products } } };
      return selector ? selector(state) : state;
    });

    const { result } = renderHook(() => usePOSProducts(mockAddToCart));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    act(() => {
      result.current.setCategorySearch('elec');
    });

    expect(result.current.filteredCategories).toContain('Electronics');
    expect(result.current.filteredCategories).not.toContain('Clothing');
  });
});
