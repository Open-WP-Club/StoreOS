import http from 'node:http';
import type { AddressInfo } from 'node:net';

export const CK = 'ck_test_e2e';
export const CS = 'cs_test_e2e';

/** Loosely typed API payload; the specs only read a few well-known keys. */
export interface Item {
  id?: number;
  sku?: string;
  slug?: string;
  name?: string;
  [key: string]: unknown;
}

type Resource = 'orders' | 'products' | 'customers' | 'categories' | 'coupons';

export interface MockWoo {
  url: string;
  /** Requests seen, e.g. "GET /wp-json/wc/v3/orders". */
  log: string[];
  /** URLs of authenticated requests (for asserting on query params). */
  queries: URL[];
  /** Mutating requests with parsed JSON bodies. */
  calls: Array<{ method: string; path: string; body: Item }>;
  /** Items created through the API. Specs may also push here to seed extra items. */
  created: {
    orders: Item[];
    products: Item[];
    categories: Item[];
    coupons: Item[];
    refunds: Item[];
  };
  /** Generated items; specs may edit them before the app loads them. */
  seed: { orders: Item[]; products: Item[]; customers: Item[] };
  attributes: Item[];
  terms: Record<number, Item[]>;
  notes: Record<number, Item[]>;
  /** Variations per parent product id (seed these). */
  variations: Record<number, Item[]>;
  /** Server-side view of one item (undefined once deleted). */
  find: (resource: Resource, id: number) => Item | undefined;
  /** Fault injection: answer matching wc/v3 requests with this HTTP status. */
  fail: ((method: string, rest: string) => number | undefined) | null;
  /** Number of requests rejected for bad credentials. */
  denied: () => number;
  close: () => Promise<void>;
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

const order = (id: number): Item => ({
  id,
  number: String(id),
  status: ['processing', 'completed', 'on-hold'][id % 3],
  currency: 'USD',
  date_created: hoursAgo(id),
  date_modified: hoursAgo(id),
  total: (10 + (id % 90)).toFixed(2),
  billing: { first_name: `Buyer${id}`, last_name: 'Test', email: `buyer${id}@example.test` },
  shipping: {},
  line_items: [
    { id: id * 10, name: `Item ${id}`, product_id: id, quantity: 1, total: '10.00', taxes: [] },
  ],
  fee_lines: [],
  meta_data: [],
  payment_method_title: 'Test',
});

const product = (id: number): Item => ({
  id,
  name: `Product ${id}`,
  sku: `SKU-${id}`,
  type: 'simple',
  status: 'publish',
  price: '9.99',
  regular_price: '9.99',
  sale_price: '',
  manage_stock: true,
  stock_quantity: id % 50,
  stock_status: id % 50 ? 'instock' : 'outofstock',
  date_modified: hoursAgo(id),
  categories: [],
  images: [],
  attributes: [],
  meta_data: [],
});

const customer = (id: number): Item => ({
  id,
  email: `cust${id}@example.test`,
  first_name: `Cust${id}`,
  last_name: 'Test',
  username: `cust${id}`,
  orders_count: id % 7,
  total_spent: String(id % 500),
  date_created: hoursAgo(id),
  billing: {},
  shipping: {},
});

const money = (v: unknown) => Number(v ?? 0) || 0;
const now = () => new Date().toISOString();
const slugify = (s: unknown) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');

class ApiError {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly message: string
  ) {}
}
const notFound = () => new ApiError(404, 'woocommerce_rest_invalid_id', 'Invalid ID.');

const remove = (list: Item[], id: number) => {
  const i = list.findIndex((x) => x.id === id);
  return i < 0 ? undefined : list.splice(i, 1)[0];
};

/** Local fake WooCommerce REST API (wc/v3) with fake ck_test/cs_test credentials. */
export async function startMockWoo(
  counts: { orders?: number; products?: number; customers?: number } = {}
): Promise<MockWoo> {
  const gen = (n: number, make: (id: number) => Item) =>
    Array.from({ length: n }, (_, i) => make(i + 1));
  const seed = {
    orders: gen(counts.orders ?? 120, order),
    products: gen(counts.products ?? 120, product),
    customers: gen(counts.customers ?? 120, customer),
  };
  const log: string[] = [];
  const queries: URL[] = [];
  const calls: MockWoo['calls'] = [];
  const created: MockWoo['created'] = {
    orders: [],
    products: [],
    categories: [],
    coupons: [],
    refunds: [],
  };
  const variations: MockWoo['variations'] = {};
  const attributes: Item[] = [];
  const terms: Record<number, Item[]> = {};
  const notes: Record<number, Item[]> = {};
  let nextId = 9000;
  let denied = 0;

  const lists = (r: Resource): Item[][] => {
    if (r === 'categories' || r === 'coupons') return [created[r]];
    if (r === 'customers') return [seed.customers];
    return [seed[r], created[r]];
  };
  const all = (r: Resource) => lists(r).flat();
  const find = (r: Resource, id: number) => all(r).find((x) => x.id === id);

  /** WooCommerce derives price and stock_status, and merges meta_data by key. */
  const patch = (item: Item, body: Item) => {
    const meta = (item.meta_data ?? []) as Item[];
    const incoming = body.meta_data as Item[] | undefined;
    Object.assign(item, body, { id: item.id, date_modified: now() });
    if (incoming) {
      item.meta_data = [
        ...meta.filter((m) => !incoming.some((n) => n.key === m.key)),
        ...incoming.map((m) => ({ ...m, id: m.id ?? nextId++ })),
      ];
    }
    if ('regular_price' in body || 'sale_price' in body) {
      item.price = String(item.sale_price || item.regular_price || '');
    }
    if (item.manage_stock && 'stock_quantity' in body) {
      item.stock_status = money(item.stock_quantity) > 0 ? 'instock' : 'outofstock';
    }
    return item;
  };

  const createProduct = (body: Item) => {
    if (body.sku && all('products').some((p) => p.sku === body.sku)) {
      return new ApiError(400, 'product_invalid_sku', 'Invalid or duplicated SKU.');
    }
    const base = { ...product(1), id: nextId++, name: '', sku: '', date_created: now() };
    const item = patch(base, body);
    created.products.push(item);
    return item;
  };

  const createCoupon = (body: Item) => {
    const code = String(body.code ?? '').toLowerCase(); // WooCommerce stores codes lowercased
    if (created.coupons.some((c) => c.code === code)) {
      return new ApiError(
        400,
        'woocommerce_rest_coupon_code_already_exists',
        'The coupon code already exists'
      );
    }
    const item: Item = { usage_count: 0, date_created: now(), ...body, code, id: nextId++ };
    created.coupons.push(item);
    return item;
  };

  const createCategory = (body: Item) => {
    const item: Item = {
      count: 0,
      parent: 0,
      description: '',
      display: 'default',
      ...body,
      slug: body.slug || slugify(body.name),
      id: nextId++,
    };
    created.categories.push(item);
    return item;
  };

  const createOrder = (body: Item) => {
    const lines = ((body.line_items ?? []) as Item[]).map((l) => {
      const parentId = Object.keys(variations)
        .map(Number)
        .find((p) => variations[p]!.some((v) => v.id === l.product_id));
      const parent = parentId ? find('products', parentId) : undefined;
      const sold = parentId
        ? variations[parentId]!.find((v) => v.id === l.product_id)
        : find('products', money(l.product_id));
      const subtotal = money(l.subtotal ?? money(sold?.price) * money(l.quantity));
      if (sold?.manage_stock && body.set_paid) {
        patch(sold, { stock_quantity: money(sold.stock_quantity) - money(l.quantity) });
      }
      return {
        id: nextId++,
        name: parent?.name ?? sold?.name ?? `Product ${l.product_id}`,
        product_id: parentId ?? l.product_id,
        variation_id: parentId ? l.product_id : 0,
        quantity: l.quantity,
        subtotal: subtotal.toFixed(2),
        total: money(l.total ?? subtotal).toFixed(2),
        total_tax: '0.00',
        taxes: [],
      };
    });
    const fees: Item[] = ((body.fee_lines ?? []) as Item[]).map((f) => ({ ...f, id: nextId++ }));
    const sum = [...lines, ...fees].reduce((a, l) => a + money((l as Item).total), 0);
    const buyer = find('customers', money(body.customer_id));
    const id = nextId++;
    const item: Item = {
      ...order(1),
      billing: {
        first_name: buyer?.first_name ?? '',
        last_name: buyer?.last_name ?? '',
        email: buyer?.email ?? '',
      },
      status: 'pending',
      ...body,
      id,
      number: String(id),
      date_created: now(),
      date_modified: now(),
      line_items: lines,
      fee_lines: fees,
      total: sum.toFixed(2),
      currency_symbol: '$',
    };
    created.orders.push(item);
    return item;
  };

  const refundsOf = (orderId: number) => created.refunds.filter((r) => r.order_id === orderId);

  const createRefund = (o: Item, body: Item) => {
    const already = refundsOf(o.id!).reduce((a, r) => a + money(r.amount), 0);
    const amount = money(body.amount);
    if (amount <= 0 || amount > money(o.total) - already + 0.001) {
      return new ApiError(
        400,
        'woocommerce_rest_cannot_create_order_refund',
        'Invalid refund amount.'
      );
    }
    const lines = ((body.line_items ?? []) as Item[]).map((l) => {
      const src = (o.line_items as Item[]).find((x) => x.id === l.id);
      const p = src && find('products', money(src.product_id));
      if (body.api_restock && p?.manage_stock) {
        patch(p, { stock_quantity: money(p.stock_quantity) + money(l.quantity) });
      }
      return {
        id: nextId++,
        name: src?.name,
        product_id: src?.product_id,
        quantity: -money(l.quantity),
        total: (-money(l.refund_total)).toFixed(2),
        total_tax: '0.00',
        meta_data: [{ key: '_refunded_item_id', value: String(l.id) }],
      };
    });
    const refund: Item = {
      id: nextId++,
      order_id: o.id,
      amount: amount.toFixed(2),
      total: (-amount).toFixed(2),
      reason: body.reason ?? '',
      date_created: now(),
      line_items: lines,
    };
    created.refunds.push(refund);
    if (money(o.total) - already - amount < 0.001) o.status = 'refunded';
    return refund;
  };

  const matches = (r: Resource, item: Item, term: string) => {
    const b = (item.billing ?? {}) as Item;
    const fields = {
      orders: [item.number, b.first_name, b.last_name, b.email, b.phone],
      customers: [item.first_name, item.last_name, item.email, item.username],
      coupons: [item.code],
      products: [item.name, item.sku],
      categories: [item.name, item.slug],
    }[r];
    const text = fields.join(' ').toLowerCase();
    return term
      .toLowerCase()
      .split(/\s+/)
      .every((w) => text.includes(w));
  };

  const listOf = (r: Resource, q: URLSearchParams) => {
    const search = q.get('search');
    const sku = q.get('sku');
    const code = q.get('code');
    const status = q.get('status');
    const modified = q.get('modified_after');
    const after = q.get('after');
    // Like WooCommerce, products?sku= also finds variations (type "variation" + parent_id).
    const bySku =
      r === 'products' && sku
        ? Object.entries(variations).flatMap(([parentId, list]) =>
            list.map((v): Item => ({
              ...v,
              type: 'variation',
              parent_id: Number(parentId),
              name: find('products', Number(parentId))?.name,
            }))
          )
        : [];
    return [...all(r), ...bySku].filter(
      (x) =>
        (!search || matches(r, x, search)) &&
        (!sku || x.sku === sku) &&
        (!code || x.code === code.toLowerCase()) &&
        (!status || status === 'any' || x.status === status) &&
        (!modified || Date.parse(String(x.date_modified)) > Date.parse(modified)) &&
        (!after || Date.parse(String(x.date_created)) > Date.parse(after))
    );
  };

  const pageOf = (list: Item[], u: URL, res: http.ServerResponse) => {
    const perPage = Math.min(Number(u.searchParams.get('per_page') ?? 10), 100);
    const page = Number(u.searchParams.get('page') ?? 1);
    res.setHeader('x-wp-total', String(list.length));
    res.setHeader('x-wp-totalpages', String(Math.max(1, Math.ceil(list.length / perPage))));
    return list.slice((page - 1) * perPage, page * perPage);
  };

  /** Route one authenticated wc/v3 request. `undefined` = unknown endpoint (empty list). */
  const route = (
    method: string,
    rest: string,
    u: URL,
    body: Item,
    res: http.ServerResponse
  ): unknown => {
    let m: RegExpExecArray | null;
    if (rest === 'system_status') {
      return {
        environment: { wc_version: '9.0.0', wp_version: '6.6', php_version: '8.3' },
        database: {},
        active_plugins: [],
        theme: {},
        settings: { currency: 'USD', currency_symbol: '$' },
      };
    }

    if ((m = /^products\/attributes(?:\/(\d+))?(\/terms(?:\/(\d+))?)?$/.exec(rest))) {
      const isTerm = !!m[2];
      const list = isTerm ? (terms[Number(m[1])] ??= []) : attributes;
      const id = Number((isTerm ? m[3] : m[1]) ?? 0);
      if (!id) {
        if (method !== 'POST') return pageOf(list, u, res);
        const slug = String(body.slug || slugify(body.name));
        const item: Item = {
          ...(isTerm ? { count: 0, description: '' } : { type: 'select', order_by: 'menu_order' }),
          ...body,
          slug: isTerm ? slug : `pa_${slug.replace(/^pa_/, '')}`,
          id: nextId++,
        };
        list.push(item);
        return item;
      }
      const item = list.find((x) => x.id === id);
      if (!item) return notFound();
      if (method === 'DELETE') return remove(list, id);
      return method === 'PUT' ? Object.assign(item, body, { id }) : item;
    }

    if ((m = /^products\/(\d+)\/variations(?:\/(\d+))?$/.exec(rest))) {
      const list = variations[Number(m[1])] ?? [];
      if (!m[2]) return pageOf(list, u, res);
      const item = list.find((x) => x.id === Number(m![2]));
      if (!item) return notFound();
      return method === 'PUT' ? patch(item, body) : item;
    }

    if ((m = /^orders\/(\d+)\/(refunds|notes)(?:\/(\d+))?$/.exec(rest))) {
      const o = find('orders', Number(m[1]));
      if (!o) return notFound();
      if (m[2] === 'refunds') return method === 'POST' ? createRefund(o, body) : refundsOf(o.id!);
      const list = (notes[o.id!] ??= []);
      if (method === 'POST') {
        const note = { customer_note: false, ...body, id: nextId++, date_created: now() };
        list.unshift(note);
        return note;
      }
      return method === 'DELETE' ? remove(list, Number(m[3])) : list;
    }

    m = /^(products\/categories|products|orders|customers|coupons)(?:\/(\d+|batch))?$/.exec(rest);
    if (!m) return undefined;
    const r = (m[1] === 'products/categories' ? 'categories' : m[1]) as Resource;
    const create = {
      products: createProduct,
      categories: createCategory,
      coupons: createCoupon,
      orders: createOrder,
      customers: (b: Item) => b,
    }[r];
    const del = (id: number) =>
      lists(r)
        .map((l) => remove(l, id))
        .find(Boolean);

    if (m[2] === 'batch') {
      // Like WooCommerce: HTTP 200 with a per-item `error` for the entries that failed.
      const wrap = (id: number, out: unknown) =>
        out instanceof ApiError ? { id, error: { code: out.code, message: out.message } } : out;
      return {
        create: ((body.create ?? []) as Item[]).map((c) => wrap(0, create(c))),
        update: ((body.update ?? []) as Item[]).map((c) => {
          const item = find(r, c.id!);
          return item ? patch(item, c) : wrap(c.id!, notFound());
        }),
        delete: ((body.delete ?? []) as number[]).map((id) => del(id) ?? wrap(id, notFound())),
      };
    }
    if (!m[2]) {
      return method === 'POST' ? create(body) : pageOf(listOf(r, u.searchParams), u, res);
    }
    const id = Number(m[2]);
    const item = find(r, id);
    if (!item) return notFound();
    if (method === 'DELETE') return del(id);
    if (method === 'PUT') return patch(item, body);
    if (r !== 'orders') return item;
    return { ...item, refunds: refundsOf(id).map((x) => ({ id: x.id, total: x.total })) };
  };

  const handle = (req: http.IncomingMessage, res: http.ServerResponse, rawBody: string) => {
    const u = new URL(req.url ?? '/', 'http://x');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', '*');
    res.setHeader('Access-Control-Expose-Headers', 'x-wp-total, x-wp-totalpages');
    if (req.method === 'OPTIONS') return void res.writeHead(204).end();
    log.push(`${req.method} ${u.pathname}`);

    if (!u.pathname.startsWith('/wp-json/')) {
      res.setHeader('content-type', 'text/html');
      return void res.end('<title>Mock WP Admin</title><h1>Mock WP Admin</h1>');
    }
    res.setHeader('content-type', 'application/json');

    // Public, credential-less endpoints (the store-logo lookup reads the site root + media).
    if (u.pathname === '/wp-json/' || u.pathname.startsWith('/wp-json/wp/v2/')) {
      return void res.end('{"name":"E2E Store"}');
    }

    // http stores use OAuth1 (Authorization header or query), https use query-string keys.
    const auth = `${req.headers.authorization ?? ''} ${u.search}`;
    if (!new RegExp(`${CK}(?![A-Za-z0-9_])`).test(auth)) {
      denied++;
      res.writeHead(401);
      return void res.end(
        '{"code":"woocommerce_rest_cannot_view","message":"Sorry, you cannot list resources."}'
      );
    }
    queries.push(u);
    const method = req.method ?? 'GET';
    const rest = u.pathname.replace('/wp-json/wc/v3/', '');
    const body = rawBody ? JSON.parse(rawBody) : {};
    if (method !== 'GET') calls.push({ method, path: u.pathname, body });

    const forced = mock.fail?.(method, rest);
    const out = forced
      ? new ApiError(forced, 'internal_server_error', 'Mock server error')
      : (route(method, rest, u, body, res) ?? []);
    if (out instanceof ApiError) {
      res.writeHead(out.status);
      return void res.end(JSON.stringify({ code: out.code, message: out.message }));
    }
    res.end(JSON.stringify(out));
  };

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => handle(req, res, body));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  const mock: MockWoo = {
    url: `http://localhost:${port}`,
    log,
    queries,
    calls,
    created,
    seed,
    attributes,
    terms,
    notes,
    variations,
    find,
    fail: null,
    denied: () => denied,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
  return mock;
}
