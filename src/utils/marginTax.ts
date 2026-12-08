import WooCommerceService from '../services/woocommerce';
import type { MarginTax } from './costPrice';
import type { WooCommerceStore, WooCommerceTaxRate } from '../types';

/**
 * Tax rate per class at the store's base address, the one WooCommerce uses to split an inclusive
 * price: one rate per priority, compound rates on top of the rest.
 * ponytail: rates limited to a postcode/city are ignored; match them if a store needs it.
 */
export function baseTaxRates(
  rates: WooCommerceTaxRate[],
  baseLocation: string
): Record<string, number> {
  const [country = '', state = ''] = baseLocation.split(':');
  const specificity = (r: WooCommerceTaxRate): number => (r.country ? 2 : 0) + (r.state ? 1 : 0);
  const matching = rates
    .filter(
      (r) =>
        (!r.country || r.country === country) &&
        (!r.state || r.state === state) &&
        !r.postcodes?.length &&
        !r.cities?.length &&
        !r.postcode &&
        !r.city
    )
    .sort(
      (a, b) => a.priority - b.priority || specificity(b) - specificity(a) || a.order - b.order
    );

  const byClass = new Map<string, Map<number, WooCommerceTaxRate>>();
  for (const r of matching) {
    const cls = r.class || 'standard';
    const priorities = byClass.get(cls) ?? new Map<number, WooCommerceTaxRate>();
    if (!priorities.has(r.priority)) priorities.set(r.priority, r);
    byClass.set(cls, priorities);
  }

  const fraction = (r: WooCommerceTaxRate): number => (parseFloat(r.rate) || 0) / 100;
  const out: Record<string, number> = {};
  for (const [cls, priorities] of byClass) {
    const list = [...priorities.values()];
    const simple = list.filter((r) => !r.compound).reduce((s, r) => s + fraction(r), 0);
    const total = list
      .filter((r) => r.compound)
      .reduce((f, r) => f * (1 + fraction(r)), 1 + simple);
    out[cls] = total - 1;
  }
  return out;
}

async function fetchMarginTax(store: WooCommerceStore): Promise<MarginTax> {
  const service = new WooCommerceService(store);
  const setting = async (group: string, id: string): Promise<string> => {
    const res = await service.getSetting(group, id);
    if (!res.success) throw new Error(res.error);
    return res.data.value;
  };
  const exclusive = { pricesIncludeTax: false, rates: {} };
  if ((await setting('general', 'woocommerce_calc_taxes')) !== 'yes') return exclusive;
  if ((await setting('tax', 'woocommerce_prices_include_tax')) !== 'yes') return exclusive;
  const location = await setting('general', 'woocommerce_default_country');
  const rates: WooCommerceTaxRate[] = [];
  for (let page = 1; ; page++) {
    const res = await service.getTaxRates({ page, per_page: 100 });
    if (!res.success) throw new Error(res.error);
    rates.push(...res.data);
    if (res.data.length < 100) break;
  }
  return { pricesIncludeTax: true, rates: baseTaxRates(rates, location) };
}

const pending = new Map<string, Promise<MarginTax | null>>();

/**
 * Tax settings once per session per store; the last good answer is kept in localStorage for
 * offline use. null = unknown, so the UI must say the price may include tax.
 */
export function loadMarginTax(store: WooCommerceStore): Promise<MarginTax | null> {
  const key = `margin-tax:${store.id}`;
  let result = pending.get(key);
  if (!result) {
    result = fetchMarginTax(store).then(
      (tax) => {
        localStorage.setItem(key, JSON.stringify(tax));
        return tax;
      },
      () => {
        pending.delete(key); // retry next time
        const saved = localStorage.getItem(key);
        return saved ? (JSON.parse(saved) as MarginTax) : null;
      }
    );
    pending.set(key, result);
  }
  return result;
}
