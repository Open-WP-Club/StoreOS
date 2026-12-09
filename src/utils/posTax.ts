import type WooCommerceService from '../services/woocommerce';
import type { WooCommerceTaxRate } from '../types';

/**
 * What the POS needs to send tax-exclusive discount amounts to a store whose prices include tax.
 * POS orders carry no address, so WooCommerce taxes them at the shop base location.
 */
export interface StoreTax {
  inclusive: boolean;
  /** False when the store has taxes switched off (nothing is added on top). Absent in old caches. */
  calcTaxes?: boolean;
  country: string;
  state: string;
  rates: WooCommerceTaxRate[];
}

const key = (storeId: string): string => `pos_tax_${storeId}`;

export function loadStoreTax(storeId: string): StoreTax | null {
  try {
    return JSON.parse(localStorage.getItem(key(storeId)) ?? 'null') as StoreTax | null;
  } catch {
    return null;
  }
}

/** Read the store's tax setup and cache it for offline sales. Null when it can't be read. */
export async function refreshStoreTax(
  service: Pick<WooCommerceService, 'getSettings' | 'getTaxRates'>,
  storeId: string
): Promise<StoreTax | null> {
  try {
    const [general, tax] = await Promise.all([
      service.getSettings('general'),
      service.getSettings('tax'),
    ]);
    if (!general.success || !tax.success) return null;
    const value = (list: typeof general.data, id: string): string =>
      String(list.find((s) => s.id === id)?.value ?? '');
    const rates: WooCommerceTaxRate[] = [];
    for (let page = 1; ; page++) {
      const r = await service.getTaxRates({ page, per_page: 100 });
      if (!r.success) return null;
      rates.push(...r.data);
      if (r.data.length < 100) break;
    }
    const [country = '', state = ''] = value(general.data, 'woocommerce_default_country').split(
      ':'
    );
    const calcTaxes = value(general.data, 'woocommerce_calc_taxes') !== 'no';
    const info: StoreTax = {
      calcTaxes,
      inclusive: calcTaxes && value(tax.data, 'woocommerce_prices_include_tax') === 'yes',
      country,
      state,
      rates,
    };
    localStorage.setItem(key(storeId), JSON.stringify(info));
    return info;
  } catch {
    return null;
  }
}

/**
 * Tax percent WooCommerce will apply to each product. Null when it can't be told for certain
 * (several or compound rates, postcode/city rules): the caller must not guess.
 */
export function lineTaxRates(
  tax: StoreTax,
  products: Array<{ tax_class?: string; tax_status?: string }>
): number[] | null {
  const out: number[] = [];
  for (const p of products) {
    if (p.tax_status && p.tax_status !== 'taxable') {
      out.push(0);
      continue;
    }
    const matches = tax.rates.filter(
      (r) =>
        r.class === (p.tax_class || 'standard') &&
        (!r.country || r.country === tax.country) &&
        (!r.state || r.state === tax.state)
    );
    const [rate] = matches;
    if (
      matches.length > 1 ||
      rate?.compound ||
      rate?.postcodes?.length ||
      rate?.cities?.length ||
      rate?.postcode ||
      rate?.city
    ) {
      return null;
    }
    out.push(rate ? Number(rate.rate) : 0);
  }
  return out;
}

/**
 * Percent per cart line that must be added ON TOP of the label price, for stores with tax switched
 * on and prices excluding tax. Null when nothing is added or the rate can't be told for certain.
 */
export function addOnTaxRates(
  tax: StoreTax | null,
  products: Array<{ tax_class?: string; tax_status?: string }>
): number[] | null {
  if (!tax || tax.inclusive || tax.calcTaxes !== true) return null;
  return lineTaxRates(tax, products);
}
