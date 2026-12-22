/**
 * Real WooCommerceService against the disposable local store (`pnpm run woo:up`, then
 * `pnpm run test:woo`). Plain http, so the REST library signs with OAuth 1.0a on its own.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WooCommerceService from '../../src/services/woocommerce';
import { batchErrorIds } from '../../src/utils/batchResult';
import { CLIENT_ID_META } from '../../src/utils/offlineCreates';
import { replayOperation } from '../../src/utils/offlineReplay';
import { buildDiscountOrderParts, computeTotals } from '../../src/utils/posPricing';
import { submitReturn } from '../../src/utils/posReturn';
import { buildRefundRequest, getRefundableItems } from '../../src/utils/refunds';
import type {
  ApiResponse,
  PendingOperation,
  PendingOperationType,
  WooCommerceCustomer,
  WooCommerceStore,
} from '../../src/types';

// The app code under test expects a browser; these two are all it touches here.
vi.hoisted(() => {
  const items = new Map<string, string>();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
    removeItem: (k: string) => void items.delete(k),
  });
});

// The package is CommonJS; the app's bundler unwraps `default`, plain Node does not.
vi.mock('@woocommerce/woocommerce-rest-api', async () => {
  const { createRequire: req } = await import('node:module');
  return { default: req(import.meta.url)('@woocommerce/woocommerce-rest-api').default };
});

// Fixed on purpose: these tests create and delete data, so they must never point elsewhere.
const store = {
  id: 'woo-local',
  name: 'Local Woo',
  url: 'http://localhost:8889',
  consumerKey: `ck_${'0'.repeat(40)}`,
  consumerSecret: `cs_${'1'.repeat(40)}`,
} as WooCommerceStore;

class Harness extends WooCommerceService {
  /** Only for endpoints the app never calls (creating a review). */
  raw() {
    return this.getApi();
  }
}
const woo = new Harness(store);

const run = Date.now().toString(36);
/** Short on purpose: attribute slugs are limited to 28 characters. */
const uid = (name: string): string => `it-${run}-${name}`;

function ok<T>(res: ApiResponse<T>): T {
  if (!res.success) throw new Error(res.error);
  return res.data;
}

const cleanup: Array<() => Promise<unknown>> = [];
/** Create something and register its removal (run newest first). */
async function make<T>(
  res: Promise<ApiResponse<T>>,
  remove: (item: T) => Promise<unknown>
): Promise<T> {
  const item = ok(await res);
  cleanup.push(() => remove(item));
  return item;
}

const product = (name: string, extra: Record<string, unknown> = {}) =>
  make(
    woo.createProduct({
      name: uid(name),
      sku: uid(name),
      type: 'simple',
      regular_price: '12.00',
      ...extra,
    }),
    (p) => woo.deleteProduct(p.id)
  );

const op = (type: PendingOperationType, data: Record<string, unknown>): PendingOperation => ({
  id: uid(type),
  type,
  data,
  storeId: store.id,
  timestamp: Date.now(),
  retryCount: 0,
});

/** What happens when the response to the first attempt is lost: the same op runs again. */
async function replayTwice(operation: PendingOperation): Promise<void> {
  for (const attempt of [1, 2]) {
    const res = await replayOperation(woo, operation);
    expect(res, `${operation.type}, attempt ${attempt}`).toMatchObject({ success: true });
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const cents = (v: string | number | undefined) => Math.round(Number(v) * 100);

beforeAll(async () => {
  const res = await woo.testConnection();
  if (!res.success) throw new Error(`${store.url} not reachable (pnpm run woo:up): ${res.error}`);
});

afterAll(async () => {
  for (const remove of cleanup.reverse()) await remove();
});

describe('catalog', () => {
  it('creates, updates, restocks and deletes a product', async () => {
    const p = await product('crud');
    expect(ok(await woo.updateProduct(p.id, { regular_price: '15.50' })).price).toBe('15.50');
    expect(ok(await woo.updateStock(p.id, 7))).toMatchObject({
      manage_stock: true,
      stock_quantity: 7,
    });
    expect(ok(await woo.getProducts({ sku: uid('crud') })).map((x) => x.id)).toEqual([p.id]);
    ok(await woo.deleteProduct(p.id));
    expect((await woo.getProduct(p.id)).success).toBe(false);
  });

  it('handles categories, attributes, terms and finds a variation by SKU', async () => {
    const category = await make(woo.createProductCategory({ name: uid('cat') }), (c) =>
      woo.deleteProductCategory(c.id)
    );
    ok(await woo.updateProductCategory(category.id, { description: 'updated' }));
    const attribute = await make(woo.createProductAttribute({ name: uid('att') }), (a) =>
      woo.deleteProductAttribute(a.id)
    );
    const term = ok(await woo.createAttributeTerm(attribute.id, { name: 'Red' }));
    ok(await woo.updateAttributeTerm(attribute.id, term.id, { description: 'updated' }));
    expect(ok(await woo.getAttributeTerms(attribute.id)).map((t) => t.name)).toEqual(['Red']);

    const parent = await product('variable', {
      type: 'variable',
      categories: [{ id: category.id }],
      attributes: [{ id: attribute.id, variation: true, visible: true, options: ['Red'] }],
    });
    const variation = ok(
      await woo.createProductVariation(parent.id, {
        sku: uid('var-red'),
        regular_price: '9.00',
        attributes: [{ id: attribute.id, name: attribute.name, option: 'Red' }],
      })
    );
    ok(await woo.updateProductVariation(parent.id, variation.id, { regular_price: '10.00' }));
    const batch = ok(
      await woo.batchProductVariations(parent.id, {
        update: [{ id: variation.id, manage_stock: true, stock_quantity: 4 }],
      })
    );
    expect(batchErrorIds(batch, 'update')).toEqual([]);

    // The POS barcode path: products?sku= must also return variations.
    const found = ok(await woo.getProducts({ sku: uid('var-red') }));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: variation.id, parent_id: parent.id });
    ok(await woo.deleteProductVariation(parent.id, variation.id));
    ok(await woo.deleteAttributeTerm(attribute.id, term.id));
  });

  it('batch creates, updates and deletes products and coupons', async () => {
    const created = ok(
      await woo.batchProducts({
        create: [1, 2].map((n) => ({ name: uid(`batch${n}`), sku: uid(`batch${n}`) })),
      })
    ).create!;
    const ids = created.map((p) => p.id);
    cleanup.push(() => woo.batchProducts({ delete: ids }));
    const updated = ok(
      await woo.batchProducts({ update: ids.map((id) => ({ id, regular_price: '3.00' })) })
    ).update!;
    expect(updated.map((p) => p.price)).toEqual(['3.00', '3.00']);
    expect(ok(await woo.batchProducts({ delete: ids })).delete).toHaveLength(2);

    const coupon = ok(await woo.batchCoupons({ create: [{ code: uid('bc'), amount: '5' }] }))
      .create![0]!;
    ok(await woo.batchCoupons({ delete: [coupon.id] }));
  });

  it('delta sync returns only what changed', async () => {
    const old = await product('delta-old');
    await sleep(2000);
    const fresh = await product('delta-new');
    const since = new Date(Date.parse(`${fresh.date_modified_gmt}Z`) - 1000).toISOString();
    const ids = ok(await woo.getProductsSince(since)).map((p) => p.id);
    expect(ids).toContain(fresh.id);
    expect(ids).not.toContain(old.id);
  });
});

describe('coupons, taxes, customers, reviews', () => {
  it('coupon CRUD', async () => {
    const coupon = await make(woo.createCoupon({ code: uid('c'), amount: '10' }), (c) =>
      woo.deleteCoupon(c.id)
    );
    expect(ok(await woo.updateCoupon(coupon.id, { amount: '15' })).amount).toBe('15.00');
    expect(ok(await woo.getCoupons({ code: uid('c') })).map((c) => c.id)).toEqual([coupon.id]);
  });

  it('tax class and rate CRUD', async () => {
    const taxClass = await make(woo.createTaxClass({ name: uid('tax') }), (c) =>
      woo.deleteTaxClass(c.slug)
    );
    expect(ok(await woo.getTaxClasses()).map((c) => c.slug)).toContain(taxClass.slug);
    const rate = await make(
      woo.createTaxRate({ country: 'BG', rate: '9', name: uid('r'), class: taxClass.slug }),
      (r) => woo.deleteTaxRate(r.id)
    );
    expect(Number(ok(await woo.updateTaxRate(rate.id, { rate: '10' })).rate)).toBe(10);
    // seeded by setup.php
    expect(ok(await woo.getTaxRates()).some((r) => r.country === 'BG' && +r.rate === 20)).toBe(
      true
    );
  });

  it('customers', async () => {
    const customer = ok(
      await woo.batchCustomers({
        create: [
          {
            email: `${uid('cu')}@example.test`,
            username: uid('cu'),
            password: 'local-only-password',
          } as Partial<WooCommerceCustomer>,
        ],
      })
    ).create![0]!;
    cleanup.push(() => woo.batchCustomers({ delete: [customer.id] }));
    expect(ok(await woo.updateCustomer(customer.id, { first_name: 'Test' })).first_name).toBe(
      'Test'
    );
    expect(ok(await woo.getCustomer(customer.id)).first_name).toBe('Test');
    expect(ok(await woo.getCustomerOrders(customer.id))).toEqual([]);
  });

  it('reviews', async () => {
    const p = await product('reviewed');
    const api = await woo.raw();
    const { data } = await api.post('products/reviews', {
      product_id: p.id,
      review: 'Great',
      reviewer: 'Tester',
      reviewer_email: 'tester@example.test',
      rating: 4,
    });
    const id = data.id as number;
    cleanup.push(() => woo.deleteReview(id));
    expect(ok(await woo.getReviews({ product: [p.id] })).map((r) => r.id)).toEqual([id]);
    expect(ok(await woo.updateReview(id, { status: 'hold' })).status).toBe('hold');
    const batch = ok(await woo.batchUpdateReviews([{ id, status: 'approved' }]));
    expect(batchErrorIds(batch, 'update')).toEqual([]);
  });
});

describe('orders and refunds', () => {
  it('sale with a negative fee line, then partial and full refund with restock', async () => {
    const p = await product('sold', { manage_stock: true, stock_quantity: 10 });
    const cart = [{ productId: p.id, price: 12, quantity: 3 }];
    const sale = { type: 'percent' as const, value: 10 };
    const order = await make(
      woo.createOrder({
        status: 'processing',
        set_paid: true,
        ...buildDiscountOrderParts(cart, sale, computeTotals(cart, sale)),
      }),
      (o) => woo.deleteOrder(o.id)
    );
    expect(cents(order.fee_lines?.[0]?.total)).toBe(-360);
    const stock = async () => ok(await woo.getProduct(p.id)).stock_quantity;
    expect(await stock()).toBe(7);

    const refund = async (quantity: number, fully: boolean) => {
      const rows = getRefundableItems(
        order.line_items,
        ok(await woo.getOrderRefunds(order.id)),
        order
      );
      const built = buildRefundRequest(
        rows,
        { [order.line_items[0]!.id]: { quantity } },
        { restock: true, apiRefund: false }
      );
      if (!built.ok) throw new Error(built.error);
      ok(
        await submitReturn(woo, order, built.request, { method: 'cash', storeId: store.id, fully })
      );
      return cents(built.total);
    };

    const partial = await refund(1, false);
    expect(Math.abs(partial - cents(order.total) / 3)).toBeLessThanOrEqual(2);
    expect(await stock()).toBe(8);
    const rest = await refund(2, true);
    expect(partial + rest).toBe(cents(order.total));
    expect(await stock()).toBe(10);
    expect(ok(await woo.getOrder(order.id)).status).toBe('refunded');
  });

  it('updates, annotates, batches and delta syncs orders', async () => {
    const order = await make(woo.createOrder({ status: 'pending' }), (o) => woo.deleteOrder(o.id));
    expect(ok(await woo.updateOrder(order.id, { status: 'on-hold' })).status).toBe('on-hold');
    ok(await woo.addOrderNote(order.id, 'integration note'));
    expect(ok(await woo.getOrderNotes(order.id)).map((n) => n.note)).toContain('integration note');
    const batch = ok(await woo.batchOrders({ update: [{ id: order.id, status: 'completed' }] }));
    expect(batchErrorIds(batch, 'update')).toEqual([]);
    const since = new Date(Date.parse(`${order.date_created_gmt}Z`) - 1000).toISOString();
    expect(ok(await woo.getOrdersSince(since)).map((o) => o.id)).toContain(order.id);
  });
});

describe('offline replay is idempotent', () => {
  const meta = (id: string) => [{ key: CLIENT_ID_META, value: id }];

  it('products and variations (SKU / client id)', async () => {
    const sku = uid('off-sku');
    cleanup.push(async () => {
      const left = ok(await woo.getProducts({ search: uid('off'), per_page: 100 }));
      await woo.batchProducts({ delete: left.map((p) => p.id) });
    });
    await replayTwice(op('create_product', { name: sku, sku }));
    expect(ok(await woo.getProducts({ sku }))).toHaveLength(1);

    await replayTwice(
      op('create_product', {
        name: uid('off-var'),
        type: 'variable',
        meta_data: meta(uid('cid-p')),
      })
    );
    const parents = ok(await woo.getProducts({ search: uid('off-var') }));
    expect(parents).toHaveLength(1);
    const productId = parents[0]!.id;
    await replayTwice(op('create_variation', { productId, meta_data: meta(uid('cid-v')) }));
    expect(ok(await woo.getProductVariations(productId))).toHaveLength(1);

    await replayTwice(
      op('batch_products', { create: [{ name: uid('off-b'), sku: uid('off-b') }] })
    );
    expect(ok(await woo.getProducts({ sku: uid('off-b') }))).toHaveLength(1);
    await replayTwice(op('delete_product', { id: productId }));
  });

  it('coupons', async () => {
    const code = uid('off-c');
    cleanup.push(async () => {
      for (const c of ok(await woo.getCoupons({ code }))) await woo.deleteCoupon(c.id);
    });
    await replayTwice(op('create_coupon', { code, amount: '5' }));
    await replayTwice(op('batch_coupons', { create: [{ code, amount: '5' }] }));
    const found = ok(await woo.getCoupons({ code }));
    expect(found).toHaveLength(1);
    await replayTwice(op('delete_coupon', { id: found[0]!.id }));
  });

  it('category, attribute and term', async () => {
    const name = uid('ocat');
    cleanup.push(async () => {
      for (const c of ok(await woo.getProductCategories({ search: name }))) {
        await woo.deleteProductCategory(c.id);
      }
    });
    await replayTwice(op('create_category', { name }));
    const categories = ok(await woo.getProductCategories({ search: name }));
    expect(categories).toHaveLength(1);

    const attName = uid('oatt');
    const mine = async () => ok(await woo.getProductAttributes()).filter((a) => a.name === attName);
    cleanup.push(async () => {
      for (const a of await mine()) await woo.deleteProductAttribute(a.id);
    });
    await replayTwice(op('create_attribute', { name: attName }));
    const attributes = await mine();
    expect(attributes).toHaveLength(1);
    const attributeId = attributes[0]!.id;
    await replayTwice(op('create_attribute_term', { attributeId, name: 'Blue' }));
    const terms = ok(await woo.getAttributeTerms(attributeId));
    expect(terms).toHaveLength(1);

    await replayTwice(op('delete_attribute_term', { attributeId, id: terms[0]!.id }));
    await replayTwice(op('delete_category', { id: categories[0]!.id }));
  });

  it('tax class and rate', async () => {
    const name = uid('otax');
    cleanup.push(async () => {
      for (const c of ok(await woo.getTaxClasses()).filter((x) => x.name === name)) {
        for (const r of ok(await woo.getTaxRates({ class: c.slug }))) await woo.deleteTaxRate(r.id);
        await woo.deleteTaxClass(c.slug);
      }
    });
    await replayTwice(op('create_tax_class', { name }));
    const slug = ok(await woo.getTaxClasses()).find((c) => c.name === name)!.slug;
    // '7' as a user types it; the server stores decimals
    await replayTwice(op('create_tax_rate', { country: 'BG', rate: '7', name, class: slug }));
    const rates = ok(await woo.getTaxRates({ class: slug }));
    expect(rates).toHaveLength(1);
    await replayTwice(op('delete_tax_rate', { id: rates[0]!.id }));
  });

  it('orders and POS sales', async () => {
    for (const kind of ['order', 'pos']) {
      const clientId = uid(`cid-${kind}`);
      const order = { status: 'pending', meta_data: meta(clientId) };
      const mine = async () =>
        ok(await woo.getOrders({ per_page: 100 })).filter((o) =>
          o.meta_data?.some((m) => m.key === CLIENT_ID_META && m.value === clientId)
        );
      cleanup.push(async () => {
        for (const o of await mine()) await woo.deleteOrder(o.id);
      });
      await replayTwice(op('create_order', kind === 'pos' ? { clientId, order } : order));
      expect(await mine()).toHaveLength(1);
    }
  });
});
