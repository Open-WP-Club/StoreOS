import WooCommerceService from '../services/woocommerce';
import type { Order, OrderRefundDetail, WooCommerceStore } from '../types';

const CONCURRENCY = 4;
// Refunds never change once made, so the refund ids in the key are the only invalidation needed.
// ponytail: in memory only, so offline after a restart falls back to the estimate; persist in
// IndexedDB if that matters.
const cache = new Map<string, OrderRefundDetail[]>();

/** Refund details by order id; orders that cannot be fetched are simply absent. */
export async function loadRefundDetails(
  store: WooCommerceStore,
  orders: Order[]
): Promise<Map<number, OrderRefundDetail[]>> {
  const out = new Map<number, OrderRefundDetail[]>();
  const todo: Array<{ id: number; key: string }> = [];
  for (const o of orders) {
    const key = `${store.id}:${o.id}:${o.refunds.map((r) => r.id).join(',')}`;
    const hit = cache.get(key);
    if (hit) out.set(o.id, hit);
    else todo.push({ id: o.id, key });
  }
  if (!todo.length || !navigator.onLine) return out;

  const service = new WooCommerceService(store);
  const worker = async (): Promise<void> => {
    for (let next = todo.pop(); next; next = todo.pop()) {
      const res = await service.getOrderRefunds(next.id);
      if (!res.success) {
        if (res.code === 'offline' || res.code === 'invalid_credentials') todo.length = 0;
        continue;
      }
      cache.set(next.key, res.data);
      out.set(next.id, res.data);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return out;
}
