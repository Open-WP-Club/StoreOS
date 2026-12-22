import {
  stagnantProducts,
  ordersNeedingAttention,
  incompleteProducts,
  highRefundProducts,
  computeInsights,
  clampThresholds,
  DEFAULT_INSIGHT_THRESHOLDS,
} from '../insights';
import { createMockProduct, createMockOrder, createMockLineItem } from '../../__test_utils__';
import useAppSettings from '../../stores/appSettingsStore';
import { createBackup, restoreBackup } from '../backup';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-22T12:00:00Z');
const ago = (ms: number): string => new Date(NOW - ms).toISOString();

const item = (productId: number, quantity = 1) =>
  createMockLineItem({ product_id: productId, quantity });

describe('stagnantProducts', () => {
  it('returns null when order history is shorter than the window', () => {
    const p = createMockProduct({ date_created: ago(200 * DAY) });
    const o = createMockOrder({ date_created: ago(10 * DAY), line_items: [item(999)] });
    expect(stagnantProducts([p], [o], 60, NOW)).toBeNull();
    expect(stagnantProducts([p], [], 60, NOW)).toBeNull();
  });

  it('lists in-stock published products older than the window with no sales in it', () => {
    const old = createMockProduct({ id: 1, date_created: ago(100 * DAY) });
    const fresh = createMockProduct({ id: 2, date_created: ago(10 * DAY) });
    const sold = createMockProduct({ id: 3, date_created: ago(100 * DAY) });
    const oos = createMockProduct({
      id: 4,
      date_created: ago(100 * DAY),
      stock_status: 'outofstock',
    });
    const draft = createMockProduct({ id: 5, date_created: ago(100 * DAY), status: 'draft' });
    const orders = [
      createMockOrder({ date_created: ago(90 * DAY), line_items: [item(99)] }),
      createMockOrder({ date_created: ago(5 * DAY), status: 'completed', line_items: [item(3)] }),
    ];
    const r = stagnantProducts([old, fresh, sold, oos, draft], orders, 60, NOW);
    expect(r?.map((p) => p.id)).toEqual([1]);
  });

  it('survives missing dates', () => {
    const p = createMockProduct({ id: 1, date_created: undefined as never });
    const o = createMockOrder({ date_created: ago(90 * DAY) });
    const bad = createMockOrder({ date_created: undefined as never });
    expect(stagnantProducts([p], [o, bad], 60, NOW)).toEqual([]);
  });
});

describe('ordersNeedingAttention', () => {
  it('pending older than 24 h, failed and on-hold of the last 7 days', () => {
    const orders = [
      createMockOrder({ id: 1, status: 'pending', date_created: ago(30 * 3600_000) }),
      createMockOrder({ id: 2, status: 'pending', date_created: ago(2 * 3600_000) }),
      createMockOrder({ id: 3, status: 'failed', date_created: ago(3 * DAY) }),
      createMockOrder({ id: 4, status: 'failed', date_created: ago(9 * DAY) }),
      createMockOrder({ id: 5, status: 'on-hold', date_created: ago(1 * DAY) }),
      createMockOrder({ id: 6, status: 'completed', date_created: ago(1 * DAY) }),
      createMockOrder({ id: 7, status: 'failed', date_created: undefined as never }),
    ];
    expect(ordersNeedingAttention(orders, 24, NOW).map((o) => o.id)).toEqual([1, 3, 5]);
  });
});

describe('incompleteProducts', () => {
  it('flags missing image, price (simple only) and description; ignores drafts', () => {
    const a = createMockProduct({ id: 1, images: [], price: '', regular_price: '' });
    const v = createMockProduct({
      id: 2,
      type: 'variable',
      price: '',
      regular_price: '',
      images: [{ id: 1, src: 'x' } as never],
    });
    const d = createMockProduct({ id: 3, status: 'draft', images: [] });
    const desc = createMockProduct({
      id: 4,
      images: [{ id: 1, src: 'x' } as never],
      description: '<p> </p>',
      short_description: '',
    });
    const nullPrice = createMockProduct({
      id: 5,
      price: null as never,
      regular_price: null as never,
    });
    const r = incompleteProducts([a, v, d, desc, nullPrice]);
    expect(r.map((x) => [x.product.id, x.missing])).toEqual([
      [1, ['image', 'price']],
      [4, ['description']],
      [5, ['image', 'price']],
    ]);
  });
});

describe('highRefundProducts', () => {
  const mk = (n: number, refunded: number, pid = 7) =>
    Array.from({ length: n }, (_, i) =>
      createMockOrder({
        status: i < refunded ? 'refunded' : 'completed',
        line_items: [item(pid), item(pid)],
      })
    );
  it('needs both the minimum count and the rate', () => {
    expect(highRefundProducts(mk(20, 3), 3, 20)).toEqual([]);
    expect(highRefundProducts(mk(2, 2), 3, 20)).toEqual([]);
    const r = highRefundProducts(mk(10, 3), 3, 20);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ productId: 7, refunded: 3, total: 10 });
  });
  it('counts non-empty refunds[] and an order once per product', () => {
    const orders = Array.from({ length: 3 }, () =>
      createMockOrder({ line_items: [item(7), item(7)], refunds: [{ id: 1 } as never] })
    );
    expect(highRefundProducts(orders, 3, 20)[0]).toMatchObject({ refunded: 3, total: 3 });
  });
});

describe('computeInsights', () => {
  const base = { lowStockThreshold: 5, thresholds: DEFAULT_INSIGHT_THRESHOLDS, now: NOW };
  it('skips empty kinds, caps items at 5, sorts high severity first', () => {
    const products = Array.from({ length: 8 }, (_, i) =>
      createMockProduct({
        id: 100 + i,
        stock_quantity: 2,
        images: [],
        date_created: ago(5 * DAY),
      })
    );
    const orders = [createMockOrder({ status: 'failed', date_created: ago(DAY) })];
    const r = computeInsights({ products, orders, ...base });
    const kinds = r.map((i) => i.kind);
    expect(kinds).toEqual(['lowStock', 'ordersAttention', 'stagnant', 'incomplete']);
    const low = r[0]!;
    expect(low.count).toBe(8);
    expect(low.items).toHaveLength(5);
    expect(low.items[0]!.route).toMatch(/^\/products\/\d+$/);
    expect(r.find((i) => i.kind === 'ordersAttention')?.note).toBeTruthy();
    expect(computeInsights({ products: [], orders: [], ...base })).toEqual([]);
  });
  it('shows a not-enough-history stagnant entry without items', () => {
    const r = computeInsights({
      products: [createMockProduct({ stock_quantity: 50 })],
      orders: [],
      ...base,
    });
    const s = r.find((i) => i.kind === 'stagnant');
    expect(s).toMatchObject({ count: 0, items: [] });
    expect(s?.note).toBeTruthy();
  });
  it('is fast on large inputs', () => {
    const products = Array.from({ length: 5000 }, (_, i) => createMockProduct({ id: i + 1 }));
    const orders = Array.from({ length: 5000 }, (_, i) =>
      createMockOrder({ date_created: ago((i % 100) * DAY), line_items: [item((i % 5000) + 1)] })
    );
    const t = Date.now();
    computeInsights({ products, orders, ...base });
    expect(Date.now() - t).toBeLessThan(2000);
  });
});

describe('clampThresholds', () => {
  it('clamps and ignores junk', () => {
    expect(
      clampThresholds({
        stagnantDays: 1,
        pendingHours: 99999,
        refundMinOrders: 0,
        refundRatePct: 500,
      })
    ).toEqual({ stagnantDays: 7, pendingHours: 720, refundMinOrders: 1, refundRatePct: 100 });
    expect(clampThresholds({ stagnantDays: NaN, pendingHours: 'x' as never })).toEqual({});
  });
});

describe('dismissals', () => {
  beforeEach(() => useAppSettings.setState({ dismissedInsights: {} }));
  it('dismissInsight hides one kind for one store for 7 days', () => {
    const s = useAppSettings.getState();
    s.dismissInsight('a', 'lowStock', NOW);
    const g = useAppSettings.getState();
    expect(g.isInsightDismissed('a', 'lowStock', NOW + DAY)).toBe(true);
    expect(g.isInsightDismissed('b', 'lowStock', NOW + DAY)).toBe(false);
    expect(g.isInsightDismissed('a', 'stagnant', NOW + DAY)).toBe(false);
    expect(g.isInsightDismissed('a', 'lowStock', NOW + 8 * DAY)).toBe(false);
  });
  it('stays bounded and drops expired entries', () => {
    for (let i = 0; i < 300; i++) {
      useAppSettings.getState().dismissInsight(`s${i}`, 'lowStock', NOW + i);
    }
    expect(Object.keys(useAppSettings.getState().dismissedInsights).length).toBeLessThanOrEqual(
      100
    );
    useAppSettings.getState().dismissInsight('x', 'lowStock', NOW + 30 * DAY);
    expect(Object.keys(useAppSettings.getState().dismissedInsights)).toEqual(['x:lowStock']);
  });
});

describe('backup', () => {
  it('restores insightThresholds with clamping and does not restore dismissedInsights', () => {
    useAppSettings.setState({ dismissedInsights: { 'a:lowStock': NOW } });
    const b = createBackup({ includeProducts: false });
    expect(JSON.stringify(b)).not.toContain('dismissedInsights');
    b.data.appSettings!.insightThresholds = {
      stagnantDays: 9999,
      pendingHours: -5,
      refundMinOrders: '3' as never,
      refundRatePct: 33.7,
      evil: 1,
    } as never;
    useAppSettings.setState({ dismissedInsights: {} });
    restoreBackup(b);
    const s = useAppSettings.getState();
    expect(s.insightThresholds).toEqual({
      stagnantDays: 365,
      pendingHours: 1,
      refundMinOrders: DEFAULT_INSIGHT_THRESHOLDS.refundMinOrders,
      refundRatePct: 34,
    });
    expect(s.dismissedInsights).toEqual({});
  });
  it('ignores hostile shapes', () => {
    for (const bad of [null, 'x', 5, [], { stagnantDays: {} }]) {
      useAppSettings.setState({ insightThresholds: { ...DEFAULT_INSIGHT_THRESHOLDS } });
      const b = createBackup({ includeProducts: false });
      b.data.appSettings!.insightThresholds = bad as never;
      restoreBackup(b);
      expect(useAppSettings.getState().insightThresholds).toEqual(DEFAULT_INSIGHT_THRESHOLDS);
    }
  });
});
