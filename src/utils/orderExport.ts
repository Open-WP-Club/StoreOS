/** CSV column sets for exporting orders and customers (written by exportToCSV, which neutralizes formulas). */
import type { CSVColumn } from './csvExport';
import type { WooCommerceOrder, WooCommerceCustomer } from '../types';
import { tx } from './i18n';
import { formatPrice } from './currency';

/**
 * Composite cells are built from parts; each part is neutralized (leading =,+,-,@, tab, CR) before joining.
 * Internal separators are not neutralized (that would corrupt legitimate text); cells with `;`/tab are
 * always quoted by the writer, and the optional `sep=,` first line (setting `csvExcelSepLine`) makes
 * semicolon-locale Excel split on commas. Not covered: a reader that ignores both (e.g. Excel opening
 * the file via an import wizard with a wrong delimiter). */
const safePart = (t: string): string => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t);

const itemsText = (_: unknown, o: WooCommerceOrder): string =>
  (o.line_items ?? []).map((i) => safePart(`${i.name} x${i.quantity}`)).join(' | ');

const shippingText = (_: unknown, o: WooCommerceOrder): string =>
  [
    o.shipping?.address_1,
    o.shipping?.address_2,
    o.shipping?.city,
    o.shipping?.postcode,
    o.shipping?.country,
  ]
    .filter((p): p is string => !!p)
    .map(safePart)
    .join(', ');

export function orderExportColumns(): CSVColumn<WooCommerceOrder>[] {
  return [
    { key: 'id', label: tx('orders.orderId') },
    { key: 'date_created', label: tx('orders.date') },
    { key: 'status', label: tx('orders.status') },
    { key: 'billing.first_name', label: tx('orders.firstName') },
    { key: 'billing.last_name', label: tx('orders.lastName') },
    { key: 'billing.email', label: tx('orders.email') },
    { key: 'billing.phone', label: tx('orders.csvPhone') },
    { key: 'total', label: tx('orders.total') },
    { key: 'currency', label: tx('orders.csvCurrency') },
    {
      key: 'payment_method_title',
      label: tx('orders.paymentMethod'),
      format: (v, o) => String(v || o.payment_method || ''),
    },
    { key: 'line_items', label: tx('orders.csvItems'), format: itemsText },
    { key: 'shipping', label: tx('orders.shippingAddress'), format: shippingText },
  ];
}

/** Stable English headers, all recognized by the customer import (round trip). */
export const CUSTOMER_EXPORT_COLUMNS: CSVColumn<WooCommerceCustomer>[] = [
  'email',
  'first_name',
  'last_name',
  'company',
  'phone',
  'address_1',
  'address_2',
  'city',
  'postcode',
  'state',
  'country',
]
  .map((f) => ({
    key: ['email', 'first_name', 'last_name'].includes(f) ? f : `billing.${f}`,
    label: f,
  }))
  // extra columns the old export had; the importer ignores them (no field alias matches)
  .concat([
    { key: 'id', label: 'id' },
    { key: 'orders_count', label: 'orders_count' },
    { key: 'total_spent', label: 'total_spent', format: (v: unknown) => formatPrice(v as string) },
    { key: 'date_created', label: 'date_created' },
  ] as never[]);
