export const META_COST = '_storeos_cost';

/** Cost price from product meta_data, or null when unset/invalid. */
export function getCost(product: {
  meta_data?: Array<{ key: string; value: unknown }>;
}): number | null {
  const v = product.meta_data?.find((m) => m.key === META_COST)?.value;
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** meta_data entry for a product update; null/empty clears the cost. */
export function costMeta(value: string | number | null): { key: string; value: string } {
  return { key: META_COST, value: value === null ? '' : String(value).trim() };
}

/** What is needed to turn a catalogue price into an ex-tax price (see utils/marginTax). */
export interface MarginTax {
  pricesIncludeTax: boolean;
  /** Store base tax rate per class slug ('standard', 'reduced-rate', ...), as a fraction. */
  rates: Record<string, number>;
}

/**
 * Margin on the current price in percent, null when cost or price is unknown. With tax-inclusive
 * prices the base-location tax is stripped first; without `tax` the price is used as is.
 */
export function productMargin(
  product: {
    price?: string;
    tax_status?: string;
    tax_class?: string;
    meta_data?: Array<{ key: string; value: unknown }>;
  },
  tax?: MarginTax | null
): number | null {
  const cost = getCost(product);
  let price = parseFloat(product.price ?? '');
  if (cost === null || !(price > 0)) return null;
  if (tax?.pricesIncludeTax && (product.tax_status ?? 'taxable') === 'taxable') {
    price /= 1 + (tax.rates[product.tax_class || 'standard'] ?? 0);
  }
  return ((price - cost) / price) * 100;
}
