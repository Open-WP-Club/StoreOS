import type {
  CreateRefundRequest,
  OrderLineItem,
  OrderRefundDetail,
  RefundLineItemInput,
  WooCommerceOrder,
} from '../types';
import { tx } from './i18n';

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const num = (v: string | number | undefined): number => {
  const n = typeof v === 'number' ? v : parseFloat(v ?? '');
  return Number.isFinite(n) ? n : 0;
};

interface RefundableItem {
  item: OrderLineItem;
  remainingQty: number;
  remainingTotal: number;
  remainingTax: number;
  /** Order total not yet refunded; set when the order is passed in. */
  orderRemaining?: number;
}

export interface RefundSelection {
  /** Quantity to refund (integer). */
  quantity: number;
  /** Amount to refund excluding tax; defaults to a pro-rata share when omitted. */
  amount?: number;
}

type OrderMoney = Pick<WooCommerceOrder, 'total' | 'shipping_total' | 'shipping_tax' | 'fee_lines'>;

const cents = (v: string | number | undefined): number => Math.round(num(v) * 100);

/** Split integer `total` by weight; cumulative rounding, so the parts always sum to `total`. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  let seen = 0;
  let given = 0;
  return weights.map((w) => {
    seen += w;
    const upTo = sum > 0 ? Math.round((total * seen) / sum) : 0;
    const part = upTo - given;
    given = upTo;
    return part;
  });
}

/**
 * Order-level discounts are negative fee lines (see posPricing), so line totals overstate what was
 * paid. Spread the discount over the lines; tax is whatever the order total leaves for goods.
 */
function netOfFeeDiscounts(lineItems: OrderLineItem[], order: OrderMoney): OrderLineItem[] {
  const fees = order.fee_lines ?? [];
  const discount = -fees.reduce((s, f) => s + Math.min(0, cents(f.total)), 0);
  if (discount <= 0) return lineItems;

  const totals = lineItems.map((li) => cents(li.total));
  const gross = totals.reduce((s, c) => s + c, 0);
  const off = allocate(Math.min(discount, gross), totals);
  const net = totals.map((c, i) => c - (off[i] ?? 0));

  const otherCharges = fees
    .filter((f) => cents(f.total) > 0)
    .reduce(
      (s, f) => s + cents(f.total) + cents(f.total_tax),
      cents(order.shipping_total) + cents(order.shipping_tax)
    );
  const taxPool = cents(order.total) - otherCharges - net.reduce((s, c) => s + c, 0);
  const tax = allocate(
    Math.max(0, taxPool),
    lineItems.map((li) => cents(li.total_tax))
  );

  return lineItems.map((li, i) => ({
    ...li,
    total: ((net[i] ?? 0) / 100).toFixed(2),
    total_tax: ((tax[i] ?? 0) / 100).toFixed(2),
  }));
}

/** Remaining refundable qty/amount per line item, subtracting prior refunds. */
export function getRefundableItems(
  lineItems: OrderLineItem[],
  refunds: OrderRefundDetail[],
  order?: OrderMoney
): RefundableItem[] {
  const done = new Map<number, { qty: number; total: number; tax: number }>();
  for (const refund of refunds) {
    for (const li of refund.line_items ?? []) {
      const meta = (li.meta_data ?? []).find((m) => m.key === '_refunded_item_id');
      const itemId = meta ? Number(meta.value) : NaN;
      if (!Number.isFinite(itemId)) continue;
      const cur = done.get(itemId) ?? { qty: 0, total: 0, tax: 0 };
      cur.qty += Math.abs(num(li.quantity));
      cur.total += Math.abs(num(li.total));
      cur.tax += Math.abs(num(li.total_tax));
      done.set(itemId, cur);
    }
  }
  const orderRemaining =
    order &&
    Math.max(
      0,
      refunds.reduce((left, r) => left - Math.abs(cents(r.amount ?? r.total)), cents(order.total)) /
        100
    );
  return (order ? netOfFeeDiscounts(lineItems, order) : lineItems).map((item) => {
    const d = done.get(item.id) ?? { qty: 0, total: 0, tax: 0 };
    return {
      item,
      remainingQty: Math.max(0, item.quantity - d.qty),
      remainingTotal: Math.max(0, round2(num(item.total) - d.total)),
      remainingTax: Math.max(0, round2(num(item.total_tax) - d.tax)),
      orderRemaining,
    };
  });
}

/** Pro-rata share of `remaining` for `qty` of `remainingQty` (exact remainder on the last unit). */
function share(remaining: number, qty: number, remainingQty: number): number {
  if (remainingQty <= 0) return 0;
  return qty >= remainingQty ? remaining : round2((remaining * qty) / remainingQty);
}

export function defaultRefundAmount(row: RefundableItem, quantity: number): number {
  return share(row.remainingTotal, quantity, row.remainingQty);
}

type RefundBuildResult =
  { ok: true; request: CreateRefundRequest; total: number } | { ok: false; error: string };

/** Validate selections against remaining refundable amounts and build the API payload. */
export function buildRefundRequest(
  rows: RefundableItem[],
  selections: Record<number, RefundSelection | undefined>,
  opts: { restock: boolean; reason?: string; apiRefund?: boolean }
): RefundBuildResult {
  const lineItems: RefundLineItemInput[] = [];
  let total = 0;

  for (const row of rows) {
    const sel = selections[row.item.id];
    if (!sel || (sel.quantity === 0 && !sel.amount)) continue;
    const { quantity } = sel;
    const name = row.item.name;
    if (!Number.isInteger(quantity) || quantity < 0)
      return { ok: false, error: tx('orders.invalidQuantity', name) };
    if (quantity > row.remainingQty)
      return { ok: false, error: tx('orders.onlyLeftToRefund', name, row.remainingQty) };
    const amount = round2(sel.amount ?? defaultRefundAmount(row, quantity));
    if (!(amount >= 0)) return { ok: false, error: tx('orders.invalidAmount', name) };
    if (amount > row.remainingTotal)
      return {
        ok: false,
        error: tx('orders.amountExceedsRefundable', name, row.remainingTotal.toFixed(2)),
      };

    const tax = share(row.remainingTax, quantity, row.remainingQty);
    // Split tax across rate ids proportionally to the original per-rate tax.
    const rates = (row.item.taxes ?? []).filter((t) => num(t.total) > 0);
    const parts = allocate(
      cents(tax),
      rates.map((t) => num(t.total))
    );
    const refund_tax =
      tax > 0
        ? rates.map((t, i) => ({ id: t.id, refund_total: ((parts[i] ?? 0) / 100).toFixed(2) }))
        : [];

    lineItems.push({ id: row.item.id, quantity, refund_total: amount.toFixed(2), refund_tax });
    total += amount + refund_tax.reduce((s, t) => s + num(t.refund_total), 0);
  }

  if (lineItems.length === 0) return { ok: false, error: tx('orders.selectAtLeastOneItem') };
  total = round2(Math.min(total, rows[0]?.orderRemaining ?? total));
  if (total <= 0) return { ok: false, error: tx('orders.refundTotalMustBeGreater') };

  return {
    ok: true,
    total,
    request: {
      amount: total.toFixed(2),
      ...(opts.reason?.trim() ? { reason: opts.reason.trim() } : {}),
      line_items: lineItems,
      api_restock: opts.restock,
      ...(opts.apiRefund === undefined ? {} : { api_refund: opts.apiRefund }),
    },
  };
}
