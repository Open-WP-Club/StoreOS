import { tx } from './i18n';
export interface Discount {
  type: 'percent' | 'fixed';
  value: number;
}

interface PricedLine {
  price: number;
  quantity: number;
  discount?: Discount | null;
}

/** Default cap: no discount (line or sale) may exceed this share of its base. Overridable via the `maxPercent` params (app setting). */
export const MAX_DISCOUNT_PERCENT = 50;

/** All money math runs in integer cents so totals never drift by a cent. */
export const toCents = (n: number): number => Math.round((n + Number.EPSILON) * 100);
export const fromCents = (c: number): number => c / 100;

/** Discount in cents on a base, clamped to [0, MAX_DISCOUNT_PERCENT of base] (and to the base). */
export function discountCents(
  baseCents: number,
  d?: Discount | null,
  maxPercent: number = MAX_DISCOUNT_PERCENT
): number {
  if (!d || !(d.value > 0) || baseCents <= 0) return 0;
  const raw = d.type === 'percent' ? Math.round((baseCents * d.value) / 100) : toCents(d.value);
  return Math.min(raw, baseCents, Math.floor((baseCents * maxPercent) / 100));
}

export interface PricedTotals {
  lines: Array<{ grossCents: number; discountCents: number; netCents: number }>;
  subtotalCents: number;
  lineDiscountCents: number;
  saleDiscountCents: number;
  /** Tax added on top for stores whose prices exclude tax (0 otherwise); already inside totalCents. */
  taxCents: number;
  totalCents: number;
}

/**
 * Line discounts first, then the sale-level discount on the remaining net.
 * `addTaxRates` (percent per line) is for stores whose prices EXCLUDE tax: Woo adds tax on top of
 * the label price, so the POS total must too. Tax is rounded per line, like Woo does.
 */
export function computeTotals(
  lines: PricedLine[],
  sale?: Discount | null,
  maxPercent: number = MAX_DISCOUNT_PERCENT,
  addTaxRates?: number[] | null
): PricedTotals {
  const priced = lines.map((l) => {
    const grossCents = toCents(l.price) * l.quantity;
    const d = discountCents(grossCents, l.discount, maxPercent);
    return { grossCents, discountCents: d, netCents: grossCents - d };
  });
  const subtotalCents = priced.reduce((s, l) => s + l.grossCents, 0);
  const lineDiscountCents = priced.reduce((s, l) => s + l.discountCents, 0);
  const saleDiscountCents = discountCents(subtotalCents - lineDiscountCents, sale, maxPercent);
  const netTotal = subtotalCents - lineDiscountCents - saleDiscountCents;
  let taxCents = 0;
  if (addTaxRates) {
    const share = spreadSaleDiscount(
      priced.map((l) => l.netCents),
      saleDiscountCents
    );
    taxCents = priced.reduce(
      (s, l, i) => s + Math.round(((l.netCents - (share[i] ?? 0)) * (addTaxRates[i] ?? 0)) / 100),
      0
    );
  }
  return {
    lines: priced,
    subtotalCents,
    lineDiscountCents,
    saleDiscountCents,
    taxCents,
    totalCents: netTotal + taxCents,
  };
}

/** Spread a sale discount over line nets (largest remainder), so the lines add up to the total. */
export function spreadSaleDiscount(nets: number[], saleCents: number): number[] {
  const base = nets.reduce((s, n) => s + n, 0);
  const share = nets.map((n) => (base > 0 ? Math.floor((n * saleCents) / base) : 0));
  let left = saleCents - share.reduce((s, n) => s + n, 0);
  for (let i = 0; left > 0 && i < share.length; i++, left--) {
    if ((share[i] ?? 0) < (nets[i] ?? 0)) share[i] = (share[i] ?? 0) + 1;
  }
  return share;
}

const money = (cents: number): string => fromCents(cents).toFixed(2);

/** Tax-exclusive amount at Woo's internal 6 decimals, so Woo's own tax adds back to `cents`. */
const exTax = (cents: number, rate: number): string =>
  (fromCents(cents) / (1 + rate / 100)).toFixed(6);

/**
 * Woo line items: a discounted line carries `subtotal` (pre-discount) and `total` (post-discount),
 * which is how Woo itself records coupon discounts. The sale-level discount is a negative fee line.
 *
 * Woo reads these amounts as tax-EXCLUSIVE and adds tax on top. For stores whose prices include tax
 * pass `taxRates` (percent per cart line): amounts are then sent net of tax and the sale discount is
 * folded into the lines (a negative fee would be taxed across classes by Woo's own apportioning).
 */
export function buildDiscountOrderParts(
  cart: Array<PricedLine & { productId: number }>,
  sale: Discount | null | undefined,
  totals: PricedTotals,
  taxRates?: number[] | null
): {
  line_items: Array<Record<string, unknown>>;
  fee_lines?: Array<{ name: string; total: string }>;
} {
  if (taxRates) {
    const share = spreadSaleDiscount(
      totals.lines.map((t) => t.netCents),
      totals.saleDiscountCents
    );
    return {
      line_items: cart.map((l, i) => {
        const t = totals.lines[i];
        const net = (t?.netCents ?? 0) - (share[i] ?? 0);
        return {
          product_id: l.productId,
          quantity: l.quantity,
          ...(t &&
            net < t.grossCents && {
              subtotal: exTax(t.grossCents, taxRates[i] ?? 0),
              total: exTax(net, taxRates[i] ?? 0),
            }),
        };
      }),
    };
  }
  const line_items = cart.map((l, i) => {
    const t = totals.lines[i];
    return {
      product_id: l.productId,
      quantity: l.quantity,
      ...(t && t.discountCents > 0 && { subtotal: money(t.grossCents), total: money(t.netCents) }),
    };
  });
  if (totals.saleDiscountCents <= 0) return { line_items };
  const name = sale?.type === 'percent' ? tx('rest.discount', sale.value) : tx('pos.discount');
  return { line_items, fee_lines: [{ name, total: '-' + money(totals.saleDiscountCents) }] };
}
