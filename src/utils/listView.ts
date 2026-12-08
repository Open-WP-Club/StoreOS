import { productMargin } from './costPrice';
import type { Customer, Order, Product, SortState } from '../types';
import { tx } from './i18n';

/** Optional (hideable) columns per list. Identity columns (id/name/actions) are always shown. */
export const ORDER_COLUMNS = [
  {
    key: 'customer',
    get label() {
      return tx('orders.customer');
    },
  },
  {
    key: 'date',
    get label() {
      return tx('orders.date');
    },
  },
  {
    key: 'status',
    get label() {
      return tx('orders.status');
    },
  },
  {
    key: 'total',
    get label() {
      return tx('orders.total');
    },
  },
] as const;
export const PRODUCT_COLUMNS = [
  {
    key: 'sku',
    get label() {
      return tx('products.sku');
    },
  },
  {
    key: 'price',
    get label() {
      return tx('products.price');
    },
  },
  {
    key: 'margin',
    get label() {
      return tx('products.margin');
    },
  },
  {
    key: 'stockStatus',
    get label() {
      return tx('products.stockStatus');
    },
  },
  {
    key: 'stockQty',
    get label() {
      return tx('products.stockQty');
    },
  },
] as const;
export const CUSTOMER_COLUMNS = [
  {
    key: 'email',
    get label() {
      return tx('orders.email');
    },
  },
  {
    key: 'phone',
    get label() {
      return tx('products.phone2');
    },
  },
  {
    key: 'orders',
    get label() {
      return tx('common.orders');
    },
  },
  {
    key: 'spent',
    get label() {
      return tx('products.totalSpent');
    },
  },
  {
    key: 'registered',
    get label() {
      return tx('products.registered');
    },
  },
] as const;

type Getter<T> = (item: T) => string | number;

export const ORDER_SORT: Record<string, Getter<Order>> = {
  date: (o) => Date.parse(o.date_created) || 0,
  total: (o) => parseFloat(o.total) || 0,
  status: (o) => o.status,
};
export const PRODUCT_SORT: Record<string, Getter<Product>> = {
  name: (p) => p.name.toLowerCase(),
  price: (p) => parseFloat(p.price) || 0,
  stock: (p) => (p.manage_stock ? (p.stock_quantity ?? 0) : -1),
  // NaN = unknown, sorted last. Pages override this with the tax-aware margin.
  margin: (p) => productMargin(p) ?? NaN,
};
export const CUSTOMER_SORT: Record<string, Getter<Customer>> = {
  name: (c) => `${c.first_name} ${c.last_name}`.trim().toLowerCase(),
  orders: (c) => c.orders_count || 0,
  spent: (c) => parseFloat(c.total_spent || '0') || 0,
  registered: (c) => Date.parse(c.date_created) || 0,
};

/** none -> asc -> desc -> none */
export function nextSort(cur: SortState | null, key: string): SortState | null {
  if (cur?.key !== key) return { key, dir: 'asc' };
  return cur.dir === 'asc' ? { key, dir: 'desc' } : null;
}

/** Stable sort on a copy (NaN keys last either way); null/unknown sort returns the input untouched. */
export function sortItems<T>(
  items: T[],
  sort: SortState | null,
  getters: Record<string, Getter<T>>
): T[] {
  const get = sort && getters[sort.key];
  if (!sort || !get) return items;
  const m = sort.dir === 'asc' ? 1 : -1;
  // Decorate-sort-undecorate: getters (Date.parse, toLowerCase, template strings) run once per
  // item instead of ~2 * n log n times.
  const keyed = items.map((item) => ({ item, k: get(item) }));
  keyed.sort(
    (a, b) =>
      Number(Number.isNaN(a.k)) - Number(Number.isNaN(b.k)) || (a.k < b.k ? -m : a.k > b.k ? m : 0)
  );
  return keyed.map((e) => e.item);
}

/** Coerce untrusted (persisted) sort to a valid one for this list, else default (null). */
export function normalizeSort(raw: unknown, allowed: string[]): SortState | null {
  const s = raw as Partial<SortState> | null | undefined;
  if (!s || typeof s.key !== 'string' || !allowed.includes(s.key)) return null;
  return { key: s.key, dir: s.dir === 'desc' ? 'desc' : 'asc' };
}

/** Coerce untrusted hidden-column list to known optional keys (default []). */
export function normalizeHidden(raw: unknown, allowed: string[]): string[] {
  return Array.isArray(raw) ? raw.filter((k): k is string => allowed.includes(k)) : [];
}

export function toggleHidden(hidden: string[], key: string): string[] {
  return hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
}
