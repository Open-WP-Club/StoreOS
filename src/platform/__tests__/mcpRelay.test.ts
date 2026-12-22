import { runMcpCall, MAX_RESPONSE_BYTES } from '../mcpRelay';
import useOffline from '../../stores/offlineStore';
import type WooCommerceService from '../../services/woocommerce';
import type { Store } from '../../types';
import type { McpCall } from '../../types/electron';

const store = (id: string): Store => ({
  id,
  name: `Shop ${id}`,
  url: `https://${id}.test`,
  consumerKey: `ck_test_${id}`,
  consumerSecret: `cs_test_${id}`,
  createdAt: '2026-01-01T00:00:00Z',
  loadingSettings: {} as Store['loadingSettings'],
});

const ok = <T>(data: T) => Promise.resolve({ success: true as const, data });

function fakeService() {
  return {
    getOrders: vi.fn(() => ok([{ id: 1 }])),
    getOrder: vi.fn((id: number) => ok({ id })),
    getProducts: vi.fn(() => ok([{ id: 2 }])),
    getProduct: vi.fn((id: number) => ok({ id })),
    getProductVariation: vi.fn((p: number, id: number) => ok({ id, parent_id: p })),
    getSalesReport: vi.fn(() => ok([{ total_sales: '1.00' }])),
    getCustomers: vi.fn(() => ok([{ id: 3 }])),
    updateOrder: vi.fn((id: number) => ok({ id })),
    updateProduct: vi.fn((id: number) => ok({ id })),
    updateProductVariation: vi.fn((p: number, id: number) => ok({ id })),
    addOrderNote: vi.fn(() => ok({ id: 9 })),
    deleteOrder: vi.fn(),
    updateStock: vi.fn(),
    getLowStockProducts: vi.fn(),
  };
}

let svc: ReturnType<typeof fakeService>;
let locked: boolean;
const stores = [store('s1'), store('s2')];
const deps = () => ({
  stores,
  isLocked: () => locked,
  makeService: () => svc as unknown as WooCommerceService,
});
const call = (op: string, args: Record<string, unknown> = {}, storeId = 's1'): McpCall => ({
  id: '0123456789abcdef0123456789abcdef',
  op,
  storeId,
  storeUrl: `https://${storeId}.test`,
  args,
});
const run = (c: McpCall) => runMcpCall(c, deps());
const anyServiceCalled = () => Object.values(svc).some((f) => f.mock.calls.length > 0);

beforeEach(() => {
  svc = fakeService();
  locked = false;
});

describe('runMcpCall', () => {
  it('stores op never returns credentials', async () => {
    const r = await run(call('stores', {}, ''));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(JSON.parse(r.data)).toEqual([
      { id: 's1', name: 'Shop s1', url: 'https://s1.test' },
      { id: 's2', name: 'Shop s2', url: 'https://s2.test' },
    ]);
    expect(r.data).not.toMatch(/consumer|ck_test|cs_test/);
  });

  it('refuses a store whose URL is not the granted one, or an ambiguous id, before any request', async () => {
    for (const c of [
      { ...call('orders.get', { id: 1 }), storeUrl: 'https://evil.test' },
      { ...call('orders.setStatus', { id: 1, status: 'completed' }), storeUrl: undefined },
    ]) {
      expect(await run(c)).toEqual({ ok: false, error: 'store changed' });
    }
    const dup = await runMcpCall(call('orders.get', { id: 1 }), {
      ...deps(),
      stores: [store('s1'), { ...store('s1'), url: 'https://evil.test' }],
    });
    expect(dup).toEqual({ ok: false, error: 'unknown store' });
    expect(anyServiceCalled()).toBe(false);
  });

  it('stores.all lists every store (for the settings dialog), without credentials', async () => {
    const r = await runMcpCall(call('stores.all', {}, ''), {
      ...deps(),
      stores: [store('s1')],
      allStores: [store('s1'), store('s9')],
    });
    expect(r.ok && JSON.parse(r.data)).toEqual([
      { id: 's1', name: 'Shop s1', url: 'https://s1.test' },
      { id: 's9', name: 'Shop s9', url: 'https://s9.test' },
    ]);
    expect(r.ok && r.data).not.toMatch(/consumer|ck_test|cs_test/);
  });

  it('unknown op and prototype names are rejected', async () => {
    for (const op of [
      'constructor',
      '__proto__',
      'toString',
      'hasOwnProperty',
      'orders.delete',
      'deleteOrder',
      'updateStock',
      '',
    ]) {
      expect(await run(call(op, { id: 1 }))).toEqual({ ok: false, error: 'unknown operation' });
    }
    expect(await run({ ...call('orders.get'), op: 5 as unknown as string })).toMatchObject({
      ok: false,
    });
    expect(anyServiceCalled()).toBe(false);
  });

  it('refuses while locked', async () => {
    locked = true;
    expect(await run(call('orders.get', { id: 1 }))).toEqual({ ok: false, error: 'locked' });
    expect(await run(call('stores', {}, ''))).toEqual({ ok: false, error: 'locked' });
    expect(anyServiceCalled()).toBe(false);
  });

  it('unknown store id is an error', async () => {
    expect(await run(call('orders.get', { id: 1 }, 'nope'))).toEqual({
      ok: false,
      error: 'unknown store',
    });
    expect(await run(call('orders.get', { id: 1 }, '__proto__'))).toMatchObject({ ok: false });
    expect(anyServiceCalled()).toBe(false);
  });

  it('re-validates args', async () => {
    const bad: Array<[string, Record<string, unknown>]> = [
      ['orders.list', { per_page: 500 }],
      ['orders.list', { per_page: 0 }],
      ['orders.list', { per_page: 1.5 }],
      ['orders.list', { per_page: '10' }],
      ['orders.list', {}],
      ['orders.list', { per_page: 10, status: 'bogus' }],
      ['orders.list', { per_page: 10, after: 'yesterday' }],
      ['orders.list', { per_page: 10, extra: 1 }],
      ['orders.get', { id: -1 }],
      ['orders.get', { id: Number.MAX_SAFE_INTEGER + 1 }],
      ['products.list', { per_page: 10, search: 'x'.repeat(101) }],
      ['products.list', { per_page: 10, stock_status: 'gone' }],
      ['products.lowStock', { threshold: 1001 }],
      ['reports.sales', { period: 'decade' }],
      ['reports.sales', { period: 'week', date_min: '2026-01-01', date_max: '2026-01-02' }],
      ['reports.sales', { date_min: '2026-01-01' }],
      ['orders.setStatus', { id: 1, status: 'refunded' }],
      ['orders.setStatus', { id: 1, status: 'trash' }],
      ['products.setStock', { id: 1, stock_quantity: 5 }],
      ['products.setStock', { id: 1, stock_quantity: 5, manage_stock: false }],
      ['products.setStock', { id: 1, stock_quantity: -1, manage_stock: true }],
      ['products.setStock', { id: 1, stock_quantity: 5, manage_stock: true, stock_status: 'x' }],
      ['orders.addNote', { id: 1, note: 'hi', customer_note: true }],
      ['orders.addNote', { id: 1, note: '', customer_note: false }],
      ['orders.addNote', { id: 1, note: 'x'.repeat(1001), customer_note: false }],
      ['stores', { x: 1 }],
    ];
    for (const [op, args] of bad) {
      expect(await run(call(op, args, op === 'stores' ? '' : 's1'))).toEqual({
        ok: false,
        error: 'invalid arguments',
      });
    }
    expect(await run({ ...call('orders.get'), args: null as never })).toMatchObject({ ok: false });
    expect(await run({ ...call('orders.get'), args: [1] as never })).toMatchObject({ ok: false });
    expect(
      await run({
        ...call('orders.get'),
        args: JSON.parse('{"id":1,"__proto__":{"x":1}}') as Record<string, unknown>,
      })
    ).toMatchObject({ ok: false });
    const inherited = Object.assign(Object.create({ evil: 1 }) as object, { id: 1 });
    expect(await run({ ...call('orders.get'), args: inherited })).toMatchObject({ ok: false });
    expect(anyServiceCalled()).toBe(false);
  });

  it('maps each op to one fixed service method', async () => {
    await run(call('orders.list', { per_page: 20, status: 'processing' }));
    expect(svc.getOrders).toHaveBeenCalledWith({ per_page: 20, status: 'processing' });
    await run(call('products.get', { id: 7, parent_id: 3 }));
    expect(svc.getProductVariation).toHaveBeenCalledWith(3, 7);
    await run(call('products.get', { id: 3 }));
    expect(svc.getProduct).toHaveBeenCalledWith(3);
    await run(call('reports.sales', { date_min: '2026-01-01', date_max: '2026-01-31' }));
    expect(svc.getSalesReport).toHaveBeenCalledWith({
      date_min: '2026-01-01',
      date_max: '2026-01-31',
    });
    await run(call('orders.setStatus', { id: 4, status: 'completed' }));
    expect(svc.updateOrder).toHaveBeenCalledWith(4, { status: 'completed' });
    await run(call('products.setStock', { id: 8, stock_quantity: 0, manage_stock: true }));
    expect(svc.updateProduct).toHaveBeenCalledWith(8, { stock_quantity: 0, manage_stock: true });
    await run(
      call('products.setStock', { id: 8, parent_id: 2, stock_quantity: 4, manage_stock: true })
    );
    expect(svc.updateProductVariation).toHaveBeenCalledWith(2, 8, {
      stock_quantity: 4,
      manage_stock: true,
    });
    expect(svc.updateStock).not.toHaveBeenCalled();
    const r = await run(call('customers.list', { per_page: 5 }));
    expect(r).toEqual({ ok: true, data: '[{"id":3}]' });
  });

  it('add note is always private', async () => {
    await run(call('orders.addNote', { id: 4, note: 'packed', customer_note: false }));
    expect(svc.addOrderNote).toHaveBeenCalledWith(4, 'packed', false);
  });

  it('writes are never queued offline', async () => {
    const before = useOffline.getState().pendingOperations.length;
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    svc.updateOrder.mockResolvedValueOnce({ success: false, error: 'Network Error' } as never);
    const r = await run(call('orders.setStatus', { id: 4, status: 'completed' }));
    expect(svc.updateOrder).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ ok: false, error: 'store request failed' });
    expect(useOffline.getState().pendingOperations.length).toBe(before);
    vi.restoreAllMocks();
  });

  it('low_stock stops at 10 pages and reports truncated', async () => {
    let n = 0;
    svc.getProducts.mockImplementation(() =>
      ok(Array.from({ length: 100 }, () => ({ id: ++n, stock_quantity: n % 2 ? 1 : 50 })))
    );
    const r = await run(call('products.lowStock', { threshold: 5 }));
    expect(svc.getProducts).toHaveBeenCalledTimes(10);
    expect(svc.getProducts).toHaveBeenLastCalledWith({
      stock_status: 'instock',
      per_page: 100,
      page: 10,
    });
    expect(svc.getLowStockProducts).not.toHaveBeenCalled();
    if (!r.ok) throw new Error(r.error);
    const body = JSON.parse(r.data) as { items: unknown[]; truncated: boolean };
    expect(body.items).toHaveLength(500);
    expect(body.truncated).toBe(true);

    svc.getProducts.mockReset();
    svc.getProducts.mockImplementation(() => ok([{ id: 1, stock_quantity: 2 }]));
    const short = await run(call('products.lowStock', { threshold: 5 }));
    expect(svc.getProducts).toHaveBeenCalledTimes(1);
    expect(short).toEqual({
      ok: true,
      data: JSON.stringify({ items: [{ id: 1, stock_quantity: 2 }], truncated: false }),
    });
  });

  it('normalises store errors without leaking them', async () => {
    svc.getOrder.mockResolvedValueOnce({
      success: false,
      error: 'https://s1.test/wp-json?consumer_key=ck_test_s1 failed',
    } as never);
    expect(await run(call('orders.get', { id: 1 }))).toEqual({
      ok: false,
      error: 'store request failed',
    });
    svc.getOrder.mockRejectedValueOnce(new Error('ck_test_s1 boom'));
    expect(await run(call('orders.get', { id: 1 }))).toEqual({
      ok: false,
      error: 'store request failed',
    });
  });

  it('refuses a response with a store key in it or over the size cap', async () => {
    svc.getOrder.mockImplementationOnce(() => ok({ id: 1, leak: 'cs_test_s2' }));
    expect(await run(call('orders.get', { id: 1 }))).toEqual({
      ok: false,
      error: 'response refused',
    });
    // Key-like text that is not one of our keys passes through: Go redacts it, and refusing it
    // here would let a customer note blank the tool.
    const otherKey = 'ck_' + '0123456789'.repeat(4);
    svc.getOrder.mockImplementationOnce(() => ok({ id: 1, note: otherKey }));
    expect(await run(call('orders.get', { id: 1 }))).toMatchObject({ ok: true });
    svc.getOrders.mockImplementationOnce(() =>
      ok([{ id: 1, blob: 'x'.repeat(MAX_RESPONSE_BYTES) }])
    );
    expect(await run(call('orders.list', { per_page: 1 }))).toEqual({
      ok: false,
      error: 'response too large',
    });
  });

  it('times out a call that never answers', async () => {
    vi.useFakeTimers();
    svc.getOrder.mockReturnValueOnce(new Promise(() => {}) as never);
    const p = run(call('orders.get', { id: 1 }));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await p).toEqual({ ok: false, error: 'timeout' });
    vi.useRealTimers();
  });
});
