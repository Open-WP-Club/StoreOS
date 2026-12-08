import type WooCommerceService from '../services/woocommerce';
import type { ApiResponse, CreateRefundRequest, OrderLineItem, WooCommerceOrder } from '../types';
import { allocate } from './refunds';
import { buildReceipt, type Receipt } from './receipt';
import { CLIENT_ID_META, RECENT_TRANSACTIONS_KEY, POS_TX_EVENT } from './posOfflineSale';
import { tx } from './i18n';

export const POS_RETURNS_KEY = 'pos_returns';
export const POS_RETURNS_EVENT = 'pos-returns-changed';

export type ReturnMethod = 'cash' | 'original';
export const RETURN_METHOD_LABEL: Record<ReturnMethod, string> = {
  get cash() {
    return tx('pos.cash2');
  },
  get original() {
    return tx('pos.backToOriginalMethod');
  },
};

export interface PosReturn {
  orderId: number;
  refundId: number;
  /** Store the return belongs to; absent on old records (treated as the current store). */
  storeId?: string;
  /** Positive refunded amount incl. tax. */
  total: number;
  method: ReturnMethod;
  restocked: boolean;
  timestamp: string;
  items: Array<{ productId: number; name: string; quantity: number; amount: number }>;
}

/** "#1234", "1234" -> 1234; anything else -> null. */
export function parseOrderNumber(input: string): number | null {
  const m = /^\s*#?(\d{1,10})\s*$/.exec(input);
  const n = m ? Number(m[1]) : NaN;
  return n > 0 ? n : null;
}

/** Refund via payment gateway only when returning to the original method. */
export const apiRefundFor = (method: ReturnMethod): boolean => method === 'original';

/** Summarise a built refund request into a stored return record. */
export function toPosReturn(
  order: Pick<WooCommerceOrder, 'id' | 'line_items'>,
  request: CreateRefundRequest,
  refundId: number,
  method: ReturnMethod,
  storeId?: string,
  timestamp = new Date().toISOString()
): PosReturn {
  const byId = new Map<number, OrderLineItem>(order.line_items.map((li) => [li.id, li]));
  return {
    orderId: order.id,
    refundId,
    ...(storeId && { storeId }),
    total: Math.abs(parseFloat(request.amount)) || 0,
    method,
    restocked: !!request.api_restock,
    timestamp,
    items: request.line_items.map((l) => ({
      productId: byId.get(l.id)?.product_id ?? 0,
      name: byId.get(l.id)?.name ?? `#${l.id}`,
      quantity: l.quantity,
      // Incl. tax, so receipt lines add up to the refunded total.
      amount:
        [l, ...l.refund_tax].reduce(
          (s, p) => s + Math.round((parseFloat(p.refund_total) || 0) * 100),
          0
        ) / 100,
    })),
  };
}

export function returnsInRange(list: PosReturn[], start: number, end: number): PosReturn[] {
  return list.filter((r) => {
    const t = new Date(r.timestamp).getTime();
    return t >= start && t < end;
  });
}

function loadAll(): PosReturn[] {
  try {
    const v = JSON.parse(localStorage.getItem(POS_RETURNS_KEY) ?? '[]');
    return Array.isArray(v) ? (v as PosReturn[]) : [];
  } catch {
    return [];
  }
}

/** Returns for a store; records without storeId count for every store (legacy). */
export function loadReturns(storeId?: string): PosReturn[] {
  return loadAll().filter((r) => !storeId || !r.storeId || r.storeId === storeId);
}

/** Persist a return (newest first, capped) and mark a fully-returned POS transaction. */
export function saveReturn(r: PosReturn, fullyRefunded = false): void {
  try {
    localStorage.setItem(POS_RETURNS_KEY, JSON.stringify([r, ...loadAll()].slice(0, 200)));
    if (fullyRefunded) {
      const txs = JSON.parse(localStorage.getItem(RECENT_TRANSACTIONS_KEY) ?? '[]') as Array<{
        id: number;
        storeId?: string;
        refunded?: boolean;
      }>;
      const same = (t: { id: number; storeId?: string }): boolean =>
        t.id === r.orderId && (!t.storeId || !r.storeId || t.storeId === r.storeId);
      localStorage.setItem(
        RECENT_TRANSACTIONS_KEY,
        JSON.stringify(txs.map((t) => (same(t) ? { ...t, refunded: true } : t)))
      );
    }
  } catch {
    // Intentional: history is best-effort; the refund already exists on the server.
  }
  // Refresh in-memory lists before they can overwrite what we just wrote.
  window.dispatchEvent(new Event(POS_TX_EVENT));
  window.dispatchEvent(new Event(POS_RETURNS_EVENT));
}

/** Refunds sent but not confirmed: the server may have completed them and the response got lost. */
const UNCONFIRMED_KEY = 'pos_returns_unconfirmed';
interface Unconfirmed {
  clientId: string;
  record: PosReturn;
  fully: boolean;
}

function loadUnconfirmed(): Unconfirmed[] {
  try {
    const v = JSON.parse(localStorage.getItem(UNCONFIRMED_KEY) ?? '[]');
    return Array.isArray(v) ? (v as Unconfirmed[]) : [];
  } catch {
    return [];
  }
}

function storeUnconfirmed(list: Unconfirmed[]): void {
  try {
    localStorage.setItem(UNCONFIRMED_KEY, JSON.stringify(list.slice(-50)));
  } catch {
    // Intentional: best-effort, like the return history itself.
  }
}

/**
 * Record any earlier refund of this order that the server turns out to have made.
 * Call with the order's server refunds; never creates a refund. Returns how many were recorded.
 */
export function confirmReturns(
  orderId: number,
  storeId: string,
  refunds: Array<{ id: number; meta_data?: Array<{ key: string; value: unknown }> }>
): number {
  let recorded = 0;
  const left = loadUnconfirmed().filter((u) => {
    if (u.record.orderId !== orderId || u.record.storeId !== storeId) return true;
    const hit = refunds.find((r) =>
      r.meta_data?.some((m) => m.key === CLIENT_ID_META && m.value === u.clientId)
    );
    if (!hit) return true;
    saveReturn({ ...u.record, refundId: hit.id }, u.fully);
    recorded++;
    return false;
  });
  if (recorded) storeUnconfirmed(left);
  return recorded;
}

/**
 * The one way POS creates a refund: server first, then record it in `pos_returns`.
 * Never queued offline. `items` overrides the record's items for amount-only refunds.
 */
export async function submitReturn(
  service: Pick<WooCommerceService, 'createRefund'>,
  order: Pick<WooCommerceOrder, 'id' | 'line_items'>,
  request: CreateRefundRequest,
  opts: { method: ReturnMethod; storeId: string; fully: boolean; items?: PosReturn['items'] }
): Promise<ApiResponse<PosReturn>> {
  const clientId = crypto.randomUUID();
  const record = toPosReturn(order, request, 0, opts.method, opts.storeId);
  if (opts.items) record.items = opts.items;
  storeUnconfirmed([...loadUnconfirmed(), { clientId, record, fully: opts.fully }]);
  const res = await service.createRefund(order.id, {
    ...request,
    meta_data: [{ key: CLIENT_ID_META, value: clientId }],
  });
  if (!res.success) return res;
  storeUnconfirmed(loadUnconfirmed().filter((u) => u.clientId !== clientId));
  const done = { ...record, refundId: res.data.id };
  saveReturn(done, opts.fully);
  return { success: true, data: done };
}

/** What a sale still has left after the returns recorded on this till. */
export function remainingSale(
  tx: {
    id: number;
    total: number;
    storeId?: string;
    items?: Array<{
      productId: number;
      name: string;
      quantity: number;
      price: number;
      discount?: number;
    }>;
  },
  storeId = tx.storeId
): { total: number; items: PosReturn['items'] } {
  const prior = loadReturns(storeId).filter((r) => r.orderId === tx.id);
  const returned = new Map<number, number>();
  for (const i of prior.flatMap((r) => r.items)) {
    returned.set(i.productId, (returned.get(i.productId) ?? 0) + i.quantity);
  }
  const items = (tx.items ?? []).flatMap((i) => {
    const used = Math.min(returned.get(i.productId) ?? 0, i.quantity);
    returned.set(i.productId, (returned.get(i.productId) ?? 0) - used);
    const quantity = i.quantity - used;
    if (quantity <= 0) return [];
    const amount = ((i.price * i.quantity - (i.discount ?? 0)) * quantity) / i.quantity;
    return [{ productId: i.productId, name: i.name, quantity, amount }];
  });
  const total = prior.reduce((left, r) => left - r.total, tx.total);
  const left = Math.max(0, Math.round(total * 100) / 100);
  // A sale-level discount is not on the lines: scale them down to what is actually left.
  const weights = items.map((i) => Math.round(i.amount * 100));
  if (weights.reduce((s, w) => s + w, 0) <= Math.round(left * 100)) return { total: left, items };
  const parts = allocate(Math.round(left * 100), weights);
  return { total: left, items: items.map((i, n) => ({ ...i, amount: (parts[n] ?? 0) / 100 })) };
}

/** Refund receipt: negative amounts, flagged kind 'refund'. */
export function buildReturnReceipt(r: PosReturn, storeName: string, vatRate?: number): Receipt {
  return buildReceipt({
    storeName,
    kind: 'refund',
    items: r.items.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      price: i.quantity > 0 ? -i.amount / i.quantity : -i.amount,
    })),
    total: -r.total,
    paymentMethod: RETURN_METHOD_LABEL[r.method],
    orderId: r.orderId,
    date: r.timestamp,
    vatRate,
  });
}
