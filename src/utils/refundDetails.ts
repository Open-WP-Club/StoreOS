import WooCommerceService from '../services/woocommerce';
import { STORES, getFromCache, saveToCache } from './indexedDBCache';
import type { Order, OrderRefundDetail, WooCommerceStore } from '../types';

const CONCURRENCY = 4;
// Refunds never change once made, so the refund ids in the key are the only invalidation needed.
// Persisted per store in IndexedDB (one blob, under the legacy orders store to avoid a DB
// version bump) so offline after a restart still has the exact refund lines.
// ponytail: one blob per store, rewritten after each fetch; split per order if it grows large.
const cache = new Map<string, OrderRefundDetail[]>();
const hydrated = new Set<string>();
const blobKey = (storeId: string): string => `refunds:${storeId}`;

async function hydrate(storeId: string): Promise<void> {
  if (hydrated.has(storeId)) return;
  hydrated.add(storeId);
  const saved = await getFromCache<Record<string, OrderRefundDetail[]>>(
    STORES.ORDERS,
    blobKey(storeId),
    Infinity
  );
  for (const [k, v] of Object.entries(saved ?? {})) if (!cache.has(k)) cache.set(k, v);
}

function persist(storeId: string): Promise<boolean> {
  const prefix = `${storeId}:`;
  const blob = Object.fromEntries([...cache].filter(([k]) => k.startsWith(prefix)));
  return saveToCache(STORES.ORDERS, blobKey(storeId), blob);
}

/** Refund details by order id; orders that cannot be fetched are simply absent. */
export async function loadRefundDetails(
  store: WooCommerceStore,
  orders: Order[]
): Promise<Map<number, OrderRefundDetail[]>> {
  const out = new Map<number, OrderRefundDetail[]>();
  await hydrate(store.id);
  const todo: Array<{ id: number; key: string }> = [];
  for (const o of orders) {
    const key = `${store.id}:${o.id}:${o.refunds.map((r) => r.id).join(',')}`;
    const hit = cache.get(key);
    if (hit) out.set(o.id, hit);
    else todo.push({ id: o.id, key });
  }
  if (!todo.length || !navigator.onLine) return out;

  let fetched = false;
  const service = new WooCommerceService(store);
  const worker = async (): Promise<void> => {
    for (let next = todo.pop(); next; next = todo.pop()) {
      const res = await service.getOrderRefunds(next.id);
      if (!res.success) {
        if (res.code === 'offline' || res.code === 'invalid_credentials') todo.length = 0;
        continue;
      }
      cache.set(next.key, res.data);
      fetched = true;
      out.set(next.id, res.data);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (fetched) await persist(store.id);
  return out;
}
