// Executes MCP relay calls sent by Go (src/types/electron.d.ts McpCall). Go already validated
// them; this re-checks everything because the page is where the store keys live. Only the ops
// in SCHEMAS exist, each maps to one fixed WooCommerceService method in run() (a switch: no
// dynamic method names, no eval). Writes go straight to the store: never the offline queue.
import WooCommerceService from '../services/woocommerce';
import { isStockAtOrBelow } from '../utils/stock';
import type {
  CustomerQueryParams,
  OrderQueryParams,
  OrderStatus,
  ProductQueryParams,
  Store,
} from '../types';
import type { McpCall } from '../types/electron';

export type McpResult = { ok: true; data: string } | { ok: false; error: string };

export interface McpDeps {
  /** Only the stores the user allowed for MCP. */
  stores: Store[];
  /** Every store, for Go's settings dialog only (`stores.all`: id, name, url). */
  allStores?: Store[];
  isLocked: () => boolean;
  makeService?: (s: Store) => WooCommerceService;
}

/** Go's relay limit. */
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
// A little under Go's 15 s / 20 s, so the answer arrives before Go gives up.
const READ_TIMEOUT_MS = 14_000;
const WRITE_TIMEOUT_MS = 19_000;
const LOW_STOCK_PAGES = 10;

type Check = (v: unknown) => boolean;
const int =
  (min: number, max: number): Check =>
  (v) =>
    Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    typeof v === 'string' && values.includes(v);
const text =
  (max: number): Check =>
  (v) =>
    typeof v === 'string' && v.trim() !== '' && [...v].length <= max;
const matches =
  (re: RegExp): Check =>
  (v) =>
    typeof v === 'string' && re.test(v);
const is =
  (value: unknown): Check =>
  (v) =>
    v === value;

const id = int(1, Number.MAX_SAFE_INTEGER);
const perPage = int(1, 50);
const utc = matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
const day = matches(/^\d{4}-\d{2}-\d{2}$/);
const ORDER_STATUSES = [
  'any',
  'pending',
  'processing',
  'on-hold',
  'completed',
  'cancelled',
  'refunded',
  'failed',
  'trash',
  'checkout-draft',
];

/** op → [required args, optional args]. Write ops are marked. */
const SCHEMAS = new Map<
  string,
  { required: Record<string, Check>; optional?: Record<string, Check>; write?: true }
>([
  ['stores', { required: {} }],
  ['stores.all', { required: {} }],
  [
    'orders.list',
    {
      required: { per_page: perPage },
      optional: { status: oneOf(...ORDER_STATUSES), after: utc, before: utc },
    },
  ],
  ['orders.get', { required: { id } }],
  [
    'products.list',
    {
      required: { per_page: perPage },
      optional: {
        search: text(100),
        sku: text(100),
        stock_status: oneOf('instock', 'outofstock', 'onbackorder'),
      },
    },
  ],
  ['products.get', { required: { id }, optional: { parent_id: id } }],
  ['products.lowStock', { required: { threshold: int(0, 1000) } }],
  [
    'reports.sales',
    {
      required: {},
      optional: {
        period: oneOf('week', 'month', 'last_month', 'year'),
        date_min: day,
        date_max: day,
      },
    },
  ],
  ['customers.list', { required: { per_page: perPage }, optional: { search: text(100) } }],
  [
    'orders.setStatus',
    {
      required: { id, status: oneOf('pending', 'processing', 'on-hold', 'completed', 'cancelled') },
      write: true,
    },
  ],
  [
    'products.setStock',
    {
      required: { id, stock_quantity: int(0, 1_000_000), manage_stock: is(true) },
      optional: { parent_id: id },
      write: true,
    },
  ],
  ['orders.addNote', { required: { id, note: text(1000), customer_note: is(false) }, write: true }],
]);

function validArgs(op: string, args: unknown): args is Record<string, unknown> {
  const schema = SCHEMAS.get(op);
  if (!schema || typeof args !== 'object' || args === null || Array.isArray(args)) return false;
  const proto = Object.getPrototypeOf(args) as unknown;
  if (proto !== Object.prototype && proto !== null) return false;
  const a = args as Record<string, unknown>;
  const all = { ...schema.optional, ...schema.required };
  for (const key of Object.keys(a)) {
    const check = Object.hasOwn(all, key) ? all[key] : undefined;
    if (!check?.(a[key])) return false;
  }
  if (!Object.keys(schema.required).every((key) => Object.hasOwn(a, key))) return false;
  if (op === 'reports.sales') {
    const range = Object.hasOwn(a, 'date_min') || Object.hasOwn(a, 'date_max');
    if (range && (Object.hasOwn(a, 'period') || !a.date_min || !a.date_max)) return false;
  }
  return true;
}

class StoreFailed extends Error {}
class TimedOut extends Error {}

const unwrap = <T>(r: { success: true; data: T } | { success: false; error: unknown }): T => {
  if (!r.success) throw new StoreFailed();
  return r.data;
};

async function lowStock(svc: WooCommerceService, threshold: number) {
  const items: unknown[] = [];
  for (let page = 1; page <= LOW_STOCK_PAGES; page++) {
    const batch = unwrap(await svc.getProducts({ stock_status: 'instock', per_page: 100, page }));
    items.push(...batch.filter((p) => isStockAtOrBelow(p.stock_quantity, threshold)));
    if (batch.length < 100) return { items, truncated: false };
  }
  return { items, truncated: true };
}

// a is validated by validArgs for this op; the casts only restate the schema.
async function run(op: string, a: Record<string, unknown>, svc: WooCommerceService) {
  const n = (key: string) => a[key] as number;
  const s = (key: string) => a[key] as string;
  switch (op) {
    case 'orders.list':
      return unwrap(await svc.getOrders(a as OrderQueryParams));
    case 'orders.get':
      return unwrap(await svc.getOrder(n('id')));
    case 'products.list':
      return unwrap(await svc.getProducts(a as ProductQueryParams));
    case 'products.get':
      return a.parent_id !== undefined
        ? unwrap(await svc.getProductVariation(n('parent_id'), n('id')))
        : unwrap(await svc.getProduct(n('id')));
    case 'products.lowStock':
      return lowStock(svc, n('threshold'));
    case 'reports.sales':
      return unwrap(await svc.getSalesReport(a as { period?: string }));
    case 'customers.list':
      return unwrap(await svc.getCustomers(a as CustomerQueryParams));
    case 'orders.setStatus':
      return unwrap(await svc.updateOrder(n('id'), { status: s('status') as OrderStatus }));
    case 'products.setStock': {
      // Not updateStock(): that always sets stock_status instock.
      const data = { stock_quantity: n('stock_quantity'), manage_stock: true };
      return a.parent_id !== undefined
        ? unwrap(await svc.updateProductVariation(n('parent_id'), n('id'), data))
        : unwrap(await svc.updateProduct(n('id'), data));
    }
    case 'orders.addNote':
      return unwrap(await svc.addOrderNote(n('id'), s('note'), false));
    default:
      throw new StoreFailed();
  }
}

const fail = (error: string): McpResult => ({ ok: false, error });

export async function runMcpCall(call: McpCall, deps: McpDeps): Promise<McpResult> {
  if (deps.isLocked()) return fail('locked');
  const op = typeof call.op === 'string' ? call.op : '';
  const schema = SCHEMAS.get(op);
  if (!schema) return fail('unknown operation');
  if (!validArgs(op, call.args)) return fail('invalid arguments');

  let result: unknown;
  if (op === 'stores' || op === 'stores.all') {
    // The store objects hold the keys: project in TS, never pass them on. Go binds each allowed
    // store to its URL, so a changed URL needs a new approval.
    const list = op === 'stores' ? deps.stores : (deps.allStores ?? deps.stores);
    result = list.map((st) => ({ id: st.id, name: st.name, url: st.url }));
  } else {
    const matches = deps.stores.filter((st) => st.id === call.storeId);
    const store = matches[0];
    // Exactly one store with the id, at the URL Go checked: checked on the very object the
    // service is built from, before anything (read or write) is sent.
    if (!store || matches.length !== 1) return fail('unknown store');
    if (typeof call.storeUrl !== 'string' || store.url !== call.storeUrl) {
      return fail('store changed');
    }
    const svc = (deps.makeService ?? ((st: Store) => new WooCommerceService(st)))(store);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new TimedOut()),
        schema.write ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS
      );
    });
    try {
      result = await Promise.race([run(op, call.args, svc), timeout]);
    } catch (e) {
      // Never pass the service's error text on: it can name URLs or the request.
      return fail(e instanceof TimedOut ? 'timeout' : 'store request failed');
    } finally {
      clearTimeout(timer);
    }
  }

  const data = JSON.stringify(result ?? null);
  if (new TextEncoder().encode(data).length > MAX_RESPONSE_BYTES) return fail('response too large');
  const keys = deps.stores.flatMap((st) => [st.consumerKey, st.consumerSecret]);
  // Tripwire for this app's own keys only. Key-like text written by customers is redacted in Go;
  // refusing it here would let one note blank a tool for the whole store.
  if (keys.some((k) => k && k.length >= 8 && data.includes(k))) {
    return fail('response refused');
  }
  return { ok: true, data };
}
