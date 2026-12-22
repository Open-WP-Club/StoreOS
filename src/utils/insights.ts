import { isLowStock } from './lowStock';
import { salesByProduct } from './reorderReport';
import { tx, statusLabel } from './i18n';
import { formatDate } from './dateTime';
import type { WooCommerceOrder, WooCommerceProduct } from '../types';

export type InsightKind =
  'lowStock' | 'stagnant' | 'ordersAttention' | 'incomplete' | 'highRefunds';
export interface InsightItem {
  id: number;
  label: string;
  detail: string;
  route: string;
}
export interface Insight {
  kind: InsightKind;
  severity: 'high' | 'medium' | 'low';
  count: number;
  items: InsightItem[];
  note?: string;
}
export interface InsightThresholds {
  stagnantDays: number;
  pendingHours: number;
  refundMinOrders: number;
  refundRatePct: number;
}
export const DEFAULT_INSIGHT_THRESHOLDS: InsightThresholds = {
  stagnantDays: 60,
  pendingHours: 24,
  refundMinOrders: 3,
  refundRatePct: 20,
};

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MAX_ITEMS = 5;
/** Unpaid/failed/on-hold orders older than this are dead weight, not something to act on. */
export const ATTENTION_MAX_DAYS = 30;
const LIMITS: Record<keyof InsightThresholds, [number, number]> = {
  stagnantDays: [7, 365],
  pendingHours: [1, 720],
  refundMinOrders: [1, 100],
  refundRatePct: [1, 100],
};

/** Keeps only finite numbers, rounded and clamped to the UI ranges; everything else is dropped. */
export function clampThresholds(v: unknown): Partial<InsightThresholds> {
  const out: Partial<InsightThresholds> = {};
  if (!v || typeof v !== 'object') return out;
  for (const k of Object.keys(LIMITS) as Array<keyof InsightThresholds>) {
    const n = (v as Record<string, unknown>)[k];
    if (typeof n !== 'number' || !Number.isFinite(n)) continue;
    const [lo, hi] = LIMITS[k];
    out[k] = Math.min(hi, Math.max(lo, Math.round(n)));
  }
  return out;
}

const time = (s: unknown): number => (typeof s === 'string' ? Date.parse(s) : NaN);
/** GMT timestamp when present (store-local `date_created` has no offset), else the local one. */
const orderTime = (o: Pick<WooCommerceOrder, 'date_created' | 'date_created_gmt'>): number => {
  const g = o.date_created_gmt;
  if (typeof g === 'string' && g) {
    const t = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(g) ? g : `${g}Z`);
    if (Number.isFinite(t)) return t;
  }
  return time(o.date_created);
};
const blank = (s: unknown): boolean =>
  typeof s !== 'string' ||
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim() === '';

/** null = the cached orders do not reach back `days` days, so "no sales" proves nothing. */
export function stagnantProducts(
  products: WooCommerceProduct[],
  orders: WooCommerceOrder[],
  days: number,
  now: number
): WooCommerceProduct[] | null {
  let oldest = Infinity;
  for (const o of orders) {
    const t = time(o.date_created);
    if (t < oldest) oldest = t;
  }
  const since = now - days * DAY;
  if (!(oldest <= since)) return null;
  const sold = salesByProduct(orders, now, days);
  return products.filter((p) => {
    if (p.status !== 'publish' || p.stock_status !== 'instock') return false;
    const created = time(p.date_created);
    if (!(created <= since)) return false;
    return !(sold.get(p.id) ?? 0);
  });
}

export function ordersNeedingAttention(
  orders: WooCommerceOrder[],
  pendingHours: number,
  now: number
): WooCommerceOrder[] {
  const oldest = now - ATTENTION_MAX_DAYS * DAY;
  const hits: Array<{ o: WooCommerceOrder; t: number }> = [];
  for (const o of orders) {
    const t = orderTime(o);
    if (!Number.isFinite(t) || t < oldest) continue;
    if (
      (o.status === 'pending' && t <= now - pendingHours * HOUR) ||
      o.status === 'failed' ||
      o.status === 'on-hold'
    )
      hits.push({ o, t });
  }
  // Newest first, so the 5 listed are the ones still worth acting on.
  return hits.sort((a, b) => b.t - a.t).map((h) => h.o);
}

export function incompleteProducts(
  products: WooCommerceProduct[]
): Array<{ product: WooCommerceProduct; missing: Array<'image' | 'price' | 'description'> }> {
  const out: Array<{
    product: WooCommerceProduct;
    missing: Array<'image' | 'price' | 'description'>;
  }> = [];
  for (const product of products) {
    if (product.status !== 'publish') continue;
    const missing: Array<'image' | 'price' | 'description'> = [];
    if (!product.images?.length) missing.push('image');
    if (product.type === 'simple' && blank(product.price) && blank(product.regular_price))
      missing.push('price');
    if (blank(product.description) && blank(product.short_description)) missing.push('description');
    if (missing.length) out.push({ product, missing });
  }
  return out;
}

const NOT_DEMAND = new Set(['cancelled', 'failed', 'trash', 'pending', 'checkout-draft']);

/** Approximation: an order counts as refunded when its status is `refunded` or it has refunds[]. */
export function highRefundProducts(
  orders: WooCommerceOrder[],
  minOrders: number,
  ratePct: number
): Array<{ productId: number; name: string; refunded: number; total: number }> {
  const stats = new Map<number, { name: string; refunded: number; total: number }>();
  for (const o of orders) {
    if (NOT_DEMAND.has(o.status)) continue;
    const isRefunded = o.status === 'refunded' || (o.refunds?.length ?? 0) > 0;
    const seen = new Set<number>();
    for (const li of o.line_items ?? []) {
      if (!li.product_id || seen.has(li.product_id)) continue;
      seen.add(li.product_id);
      const s = stats.get(li.product_id) ?? { name: String(li.name ?? ''), refunded: 0, total: 0 };
      s.total++;
      if (isRefunded) s.refunded++;
      stats.set(li.product_id, s);
    }
  }
  const out = [];
  for (const [productId, s] of stats) {
    if (s.refunded >= minOrders && (s.refunded / s.total) * 100 >= ratePct)
      out.push({ productId, ...s });
  }
  return out.sort((a, b) => b.refunded / b.total - a.refunded / a.total || b.refunded - a.refunded);
}

const productItem = (p: WooCommerceProduct, detail: string): InsightItem => ({
  id: p.id,
  label: p.name || `#${p.id}`,
  detail,
  route: `/products/${p.id}`,
});

export function computeInsights(input: {
  products: WooCommerceProduct[];
  orders: WooCommerceOrder[];
  lowStockThreshold: number;
  thresholds: InsightThresholds;
  now: number;
}): Insight[] {
  const { products, orders, lowStockThreshold, now } = input;
  const th = { ...DEFAULT_INSIGHT_THRESHOLDS, ...clampThresholds(input.thresholds) };
  const out: Insight[] = [];
  const cap = <T>(a: T[], f: (x: T) => InsightItem): InsightItem[] => a.slice(0, MAX_ITEMS).map(f);

  const low = products
    .filter((p) => p.status !== 'draft' && isLowStock(p, lowStockThreshold))
    .sort((a, b) => (a.stock_quantity ?? 0) - (b.stock_quantity ?? 0));
  if (low.length)
    out.push({
      kind: 'lowStock',
      severity: 'high',
      count: low.length,
      items: cap(low, (p) => productItem(p, tx('analytics.insightDetailStock', p.stock_quantity))),
    });

  const att = ordersNeedingAttention(orders, th.pendingHours, now);
  if (att.length)
    out.push({
      kind: 'ordersAttention',
      severity: 'high',
      count: att.length,
      note: tx('analytics.insightNoteOrders'),
      items: cap(att, (o) => ({
        id: o.id,
        label: `#${o.number ?? o.id}`,
        detail: tx(
          'analytics.insightDetailOrder',
          statusLabel(String(o.status)),
          formatDate(o.date_created)
        ),
        route: `/orders/${o.id}`,
      })),
    });

  const refunds = highRefundProducts(orders, th.refundMinOrders, th.refundRatePct);
  if (refunds.length)
    out.push({
      kind: 'highRefunds',
      severity: 'medium',
      count: refunds.length,
      note: tx('analytics.insightNoteRefunds'),
      items: cap(refunds, (r) => ({
        id: r.productId,
        label: r.name || `#${r.productId}`,
        detail: tx('analytics.insightDetailRefunds', r.refunded, r.total),
        route: `/products/${r.productId}`,
      })),
    });

  const stagnant = stagnantProducts(products, orders, th.stagnantDays, now);
  if (stagnant === null) {
    if (products.length)
      out.push({
        kind: 'stagnant',
        severity: 'low',
        count: 0,
        items: [],
        note: tx('analytics.insightNotEnoughHistory'),
      });
  } else if (stagnant.length) {
    out.push({
      kind: 'stagnant',
      severity: 'low',
      count: stagnant.length,
      items: cap(stagnant, (p) =>
        productItem(p, tx('analytics.insightDetailStagnant', th.stagnantDays))
      ),
    });
  }

  const inc = incompleteProducts(products);
  if (inc.length)
    out.push({
      kind: 'incomplete',
      severity: 'low',
      count: inc.length,
      items: cap(inc, ({ product, missing }) =>
        productItem(
          product,
          tx(
            'analytics.insightDetailMissing',
            missing
              .map((m) =>
                tx(
                  m === 'image'
                    ? 'analytics.insightMissingImage'
                    : m === 'price'
                      ? 'analytics.insightMissingPrice'
                      : 'analytics.insightMissingDescription'
                )
              )
              .join(', ')
          )
        )
      ),
    });

  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
