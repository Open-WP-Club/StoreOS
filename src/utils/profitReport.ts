import { getCost } from './costPrice';
import type { Order, OrderRefundDetail } from '../types';

export interface ProductProfit {
  productId: number;
  name: string;
  quantity: number;
  revenue: number;
  cogs: number;
  profit: number;
  /** percent of revenue, null when revenue is 0 */
  margin: number | null;
}

export interface ProfitReport {
  revenue: number;
  cogs: number;
  grossProfit: number;
  margin: number | null;
  /** products sold in the period with no cost set (their COGS counts as 0) */
  missingCost: number;
  /** refunded orders whose line detail was unavailable (refunds estimated, COGS kept) */
  estimatedRefunds: number;
  /** sorted by profit, best first */
  products: ProductProfit[];
}

type CostedProduct = { id: number; meta_data?: Array<{ key: string; value: unknown }> };

export function refundedAmount(order: Order): number {
  return (order.refunds ?? []).reduce((s, r) => s + Math.abs(parseFloat(r.total) || 0), 0);
}

const abs = (v: string | number | undefined): number => Math.abs(parseFloat(String(v ?? 0)) || 0);

/**
 * Share of line revenue left after refunding `refunded` (tax included) with no line detail:
 * strip tax at the order's average rate and spread it over the lines.
 */
function keptShare(order: Order, refunded: number, lines: number): number {
  const total = parseFloat(order.total) || 0;
  if (!refunded || total <= 0 || lines <= 0) return 1;
  const exTax = refunded * (1 - (parseFloat(order.total_tax) || 0) / total);
  return Math.max(0, 1 - exTax / lines);
}

/** Ex-tax revenue and quantity still sold per line of one order, in line_items order. */
function keptLines(
  order: Order,
  details: OrderRefundDetail[] | undefined
): Array<{ revenue: number; quantity: number }> {
  const lines = (order.line_items ?? []).map((li) => ({
    id: li.id,
    revenue: parseFloat(li.total) || 0,
    quantity: li.quantity,
  }));
  // Money refunded that no line, shipping or fee accounts for: estimated proportionally.
  let loose = details ? 0 : refundedAmount(order);
  for (const refund of details ?? []) {
    let itemized = 0;
    for (const li of refund.line_items ?? []) {
      const itemId = Number(li.meta_data?.find((m) => m.key === '_refunded_item_id')?.value);
      const line = lines.find((l) => l.id === itemId);
      if (!line) continue;
      line.revenue = Math.max(0, line.revenue - abs(li.total));
      line.quantity = Math.max(0, line.quantity - abs(li.quantity));
      itemized += abs(li.total) + abs(li.total_tax);
    }
    for (const other of [...(refund.shipping_lines ?? []), ...(refund.fee_lines ?? [])]) {
      itemized += abs(other.total) + abs(other.total_tax);
    }
    const rest = abs(refund.amount ?? refund.total) - itemized;
    if (rest > 0.005) loose += rest;
  }
  const remaining = lines.reduce((s, l) => s + l.revenue, 0);
  const share = keptShare(order, loose, remaining);
  return lines.map((l) => ({ revenue: l.revenue * share, quantity: l.quantity }));
}

/** Orders that count towards profit in the period and have refunds to look up. */
export function ordersWithRefunds(orders: Order[], since: Date): Order[] {
  return orders.filter(
    (o) => o.status === 'completed' && new Date(o.date_created) >= since && o.refunds?.length
  );
}

/**
 * Gross profit from orders x cached product cost. Only `completed` orders count, matching
 * FinancialAnalyticsPage (cancelled/refunded/failed/etc. are excluded). Line revenue is the
 * line total excluding tax, less refunds. Variations use the parent product's cost.
 * With `refunds` (order id -> GET orders/{id}/refunds) refunded quantities leave COGS and
 * per-line amounts are exact; without it revenue is estimated and COGS is kept.
 */
export function computeProfit(
  orders: Order[],
  products: CostedProduct[],
  since: Date,
  refunds: ReadonlyMap<number, OrderRefundDetail[]> = new Map()
): ProfitReport {
  const costs = new Map(products.map((p) => [p.id, getCost(p)]));
  const byProduct = new Map<number, ProductProfit>();
  const noCost = new Set<number>();
  for (const o of orders) {
    if (o.status !== 'completed' || new Date(o.date_created) < since) continue;
    const kept = keptLines(o, refunds.get(o.id));
    for (const [i, li] of (o.line_items ?? []).entries()) {
      const { revenue = 0, quantity = 0 } = kept[i] ?? {};
      const cost = costs.get(li.product_id) ?? null;
      if (cost === null) noCost.add(li.product_id);
      const row = byProduct.get(li.product_id) ?? {
        productId: li.product_id,
        name: li.name,
        quantity: 0,
        revenue: 0,
        cogs: 0,
        profit: 0,
        margin: null,
      };
      row.quantity += quantity;
      row.revenue += revenue;
      row.cogs += (cost ?? 0) * quantity;
      byProduct.set(li.product_id, row);
    }
  }
  const list = [...byProduct.values()].map((r) => ({
    ...r,
    profit: r.revenue - r.cogs,
    margin: r.revenue > 0 ? ((r.revenue - r.cogs) / r.revenue) * 100 : null,
  }));
  const revenue = list.reduce((s, r) => s + r.revenue, 0);
  const cogs = list.reduce((s, r) => s + r.cogs, 0);
  return {
    revenue,
    cogs,
    grossProfit: revenue - cogs,
    margin: revenue > 0 ? ((revenue - cogs) / revenue) * 100 : null,
    missingCost: noCost.size,
    estimatedRefunds: ordersWithRefunds(orders, since).filter((o) => !refunds.has(o.id)).length,
    products: list.sort((a, b) => b.profit - a.profit),
  };
}
