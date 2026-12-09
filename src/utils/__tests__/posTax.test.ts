import { describe, it, expect, beforeEach } from 'vitest';
import { buildDiscountOrderParts, computeTotals, type Discount } from '../posPricing';
import { lineTaxRates, refreshStoreTax, loadStoreTax, type StoreTax } from '../posTax';
import type { WooCommerceTaxRate } from '../../types';

/** Drop float noise the way PHP's round() pre-rounding does. */
const clean = (v: number): number => Math.round(v * 1e6) / 1e6;

/**
 * One line of WooCommerce calculate_totals on a prices-include-tax store: the stored total is
 * tax-exclusive, it is rounded half up and its tax half down. Result in cents.
 */
function wooLine(total: string, rate: number): number {
  const ex = Number(total) * 100;
  const tax = clean((ex * rate) / 100);
  return Math.round(clean(ex)) + Math.ceil(clean(tax - 0.5));
}

const parts = (
  lines: Array<{ price: number; quantity: number; discount?: Discount }>,
  sale: Discount | null,
  rates: number[]
) => {
  const cart = lines.map((l, i) => ({ productId: i + 1, ...l }));
  const totals = computeTotals(cart, sale);
  return { totals, out: buildDiscountOrderParts(cart, sale, totals, rates) };
};

describe('tax-inclusive discounts', () => {
  it('3 x 12.00 less 10% at 20% VAT totals 32.40 in Woo', () => {
    const { out } = parts([{ price: 12, quantity: 3 }], { type: 'percent', value: 10 }, [20]);
    expect(out.fee_lines).toBeUndefined();
    expect(out.line_items[0]).toMatchObject({ subtotal: '30.000000', total: '27.000000' });
    expect(wooLine(out.line_items[0]!.total as string, 20)).toBe(3240);
  });

  it('matches the charged amount to the cent for many amounts, rates and discounts', () => {
    for (const rate of [0, 5, 9, 20, 25]) {
      for (let price = 1; price < 600; price += 1) {
        const { out, totals } = parts(
          [
            { price: price / 100, quantity: 1 },
            { price: 7.77, quantity: 2, discount: { type: 'percent', value: 15 } },
          ],
          { type: 'fixed', value: 1.01 },
          [rate, rate]
        );
        // untouched lines carry no total: Woo prices them from the shelf price
        const got = out.line_items.reduce(
          (s, l, i) =>
            s +
            (l.total === undefined ? totals.lines[i]!.netCents : wooLine(l.total as string, rate)),
          0
        );
        expect(got).toBe(totals.totalCents);
      }
    }
  });
});

describe('lineTaxRates', () => {
  const rate = (over: Partial<WooCommerceTaxRate>): WooCommerceTaxRate =>
    ({
      country: 'BG',
      state: '',
      postcodes: [],
      cities: [],
      rate: '20.0000',
      compound: false,
      class: 'standard',
      ...over,
    }) as WooCommerceTaxRate;
  const tax: StoreTax = {
    inclusive: true,
    country: 'BG',
    state: '',
    rates: [rate({}), rate({ class: 'reduced-rate', rate: '9.0000' }), rate({ country: 'DE' })],
  };

  it('resolves per tax class and status', () => {
    expect(
      lineTaxRates(tax, [
        { tax_class: '', tax_status: 'taxable' },
        { tax_class: 'reduced-rate', tax_status: 'taxable' },
        { tax_class: '', tax_status: 'none' },
        { tax_class: 'zero-rate', tax_status: 'taxable' },
      ])
    ).toEqual([20, 9, 0, 0]);
  });

  it('refuses to guess', () => {
    const p = [{ tax_class: '', tax_status: 'taxable' }];
    expect(lineTaxRates({ ...tax, rates: [rate({}), rate({})] }, p)).toBeNull();
    expect(lineTaxRates({ ...tax, rates: [rate({ compound: true })] }, p)).toBeNull();
    expect(lineTaxRates({ ...tax, rates: [rate({ postcodes: ['1000'] })] }, p)).toBeNull();
  });
});

describe('refreshStoreTax', () => {
  beforeEach(() => localStorage.clear());
  const service = (calc = 'yes') => ({
    getSettings: async (group: string) => ({
      success: true as const,
      data:
        group === 'tax'
          ? [{ id: 'woocommerce_prices_include_tax', value: 'yes' }]
          : [
              { id: 'woocommerce_default_country', value: 'US:CA' },
              { id: 'woocommerce_calc_taxes', value: calc },
            ],
    }),
    getTaxRates: async () => ({ success: true as const, data: [] }),
  });

  it('caches per store', async () => {
    await refreshStoreTax(service(), 's1');
    expect(loadStoreTax('s1')).toEqual({
      calcTaxes: true,
      inclusive: true,
      country: 'US',
      state: 'CA',
      rates: [],
    });
    expect(loadStoreTax('s2')).toBeNull();
  });

  it('is not inclusive when taxes are disabled', async () => {
    await refreshStoreTax(service('no'), 's1');
    expect(loadStoreTax('s1')?.inclusive).toBe(false);
  });
});

describe('addOnTaxRates', () => {
  const base = { inclusive: false, calcTaxes: true, country: 'BG', state: '' };
  const rate = { class: 'standard', country: 'BG', state: '', rate: '20.0000' };

  it('returns the rate for tax-exclusive stores with taxes on', async () => {
    const { addOnTaxRates } = await import('../posTax');
    expect(addOnTaxRates({ ...base, rates: [rate] } as never, [{}])).toEqual([20]);
  });

  it('returns null for inclusive stores, taxes off, or an unknown cache', async () => {
    const { addOnTaxRates } = await import('../posTax');
    expect(addOnTaxRates({ ...base, inclusive: true, rates: [rate] } as never, [{}])).toBeNull();
    expect(addOnTaxRates({ ...base, calcTaxes: false, rates: [rate] } as never, [{}])).toBeNull();
    expect(
      addOnTaxRates({ ...base, calcTaxes: undefined, rates: [rate] } as never, [{}])
    ).toBeNull();
    expect(addOnTaxRates(null, [{}])).toBeNull();
  });
});
