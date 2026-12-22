/**
 * CSV product import: parser, column mapping, validation and diff against cached products.
 * Everything coming from the file is untrusted text: never render it as HTML.
 */
import type { Product } from '../types';
import { getCost, costMeta } from './costPrice';
import { tx } from './i18n';

type ImportField =
  | 'sku'
  | 'name'
  | 'regular_price'
  | 'sale_price'
  | 'cost'
  | 'stock_quantity'
  | 'stock_status'
  | 'status';

export const IMPORT_FIELDS: { field: ImportField; label: string; aliases: string[] }[] = [
  {
    field: 'sku',
    get label() {
      return tx('products.sku');
    },
    aliases: ['sku'],
  },
  {
    field: 'name',
    get label() {
      return tx('products.name2');
    },
    aliases: ['product name', 'name', 'име', 'име на продукта'],
  },
  {
    field: 'regular_price',
    get label() {
      return tx('products.regularPrice3');
    },
    aliases: ['regular price', 'regular_price', 'редовна цена'],
  },
  {
    field: 'sale_price',
    get label() {
      return tx('products.salePrice3');
    },
    aliases: ['sale price', 'sale_price', 'намалена цена'],
  },
  {
    field: 'cost',
    get label() {
      return tx('products.costPrice2');
    },
    aliases: ['cost', 'cost price', 'cost_price', 'себестойност'],
  },
  {
    field: 'stock_quantity',
    get label() {
      return tx('products.stockQuantity2');
    },
    aliases: ['stock', 'stock quantity', 'stock_quantity', 'наличност', 'налично количество'],
  },
  {
    field: 'stock_status',
    get label() {
      return tx('products.stockStatus2');
    },
    aliases: ['stock status', 'stock_status', 'статус на наличност'],
  },
  {
    field: 'status',
    get label() {
      return tx('orders.status');
    },
    aliases: ['status', 'статус'],
  },
];

/** field -> column index, -1 = not mapped */
export type ColumnMapping = Record<ImportField, number>;

const STOCK_STATUSES = ['instock', 'outofstock', 'onbackorder'];
const STATUSES = ['draft', 'pending', 'private', 'publish'];

/** Excel's optional first line `sep=,` (written by our exports) is not data. */
const stripSepLine = (s: string): string => s.replace(/^sep=[^\r\n]?(\r\n|\n|\r|$)/i, '');

/** RFC-4180-ish parser: quotes, escaped quotes, commas/newlines in quotes, CRLF, BOM. */
export function parseCSV(input: string, delimiter: ',' | ';' = ','): string[][] {
  const text = stripSepLine(input.charCodeAt(0) === 0xfeff ? input.slice(1) : input);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // drop fully blank lines
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

/** `;` when the header line (outside quotes) has more semicolons than commas (Excel with a Bulgarian/EU locale). */
export function detectDelimiter(raw: string): ',' | ';' {
  const input = stripSepLine(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
  let quoted = false;
  let commas = 0;
  let semis = 0;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted) {
      if (c === '\n' || c === '\r') break;
      if (c === ',') commas++;
      else if (c === ';') semis++;
    }
  }
  return semis > commas ? ';' : ',';
}

export function autoMapHeaders<F extends string = ImportField>(
  headers: string[],
  fields: { field: F; aliases: string[] }[] = IMPORT_FIELDS as unknown as {
    field: F;
    aliases: string[];
  }[]
): Record<F, number> {
  const norm = headers.map((h) => h.trim().toLowerCase());
  const mapping = {} as Record<F, number>;
  for (const { field, aliases } of fields) {
    mapping[field] = norm.findIndex((h) => aliases.includes(h));
  }
  return mapping;
}

export type ImportAction = 'create' | 'update' | 'unchanged' | 'invalid';

interface FieldChange {
  field: ImportField;
  from: string;
  to: string;
}

interface ImportRow {
  /** 1-based line number in the file (header = 1) */
  line: number;
  sku: string;
  action: ImportAction;
  /** existing product id for updates */
  id?: number;
  changes: FieldChange[];
  errors: string[];
  /** payload sent to WooCommerce (only changed / new fields) */
  payload: Record<string, unknown>;
}

const isMoney = (v: string): boolean => /^\d+(\.\d+)?$/.test(v);
const isNumeric = (f: ImportField): boolean =>
  f === 'regular_price' || f === 'sale_price' || f === 'cost' || f === 'stock_quantity';
const sameValue = (f: ImportField, a: string, b: string): boolean =>
  isNumeric(f) && a !== '' && b !== '' && !isNaN(Number(a)) && !isNaN(Number(b))
    ? Number(a) === Number(b)
    : a === b;

function currentValue(p: Product, field: ImportField): string {
  if (field === 'cost') return getCost(p)?.toString() ?? '';
  const v = (p as unknown as Record<string, unknown>)[field];
  return v == null ? '' : String(v);
}

/** Validate a single cell; returns an error message or null. */
function validate(field: ImportField, v: string): string | null {
  switch (field) {
    case 'regular_price':
    case 'sale_price':
    case 'cost':
      return isMoney(v) ? null : tx('rest.mustBeANonNegative', field, v);
    case 'stock_quantity':
      return /^-?\d+$/.test(v) ? null : `stock_quantity must be an integer (got "${v}")`;
    case 'stock_status':
      return STOCK_STATUSES.includes(v)
        ? null
        : `stock_status must be one of ${STOCK_STATUSES.join('/')}`;
    case 'status':
      return STATUSES.includes(v) ? null : `status must be one of ${STATUSES.join('/')}`;
    default:
      return null;
  }
}

/**
 * Compute create/update/unchanged/invalid per data row (rows[0] is the header).
 * Empty cells are skipped (never clear a value). Matching is by SKU, case-sensitive.
 */
export function computeImportDiff(
  rows: string[][],
  mapping: ColumnMapping,
  products: Product[]
): ImportRow[] {
  const bySku = new Map<string, Product>();
  for (const p of products) if (p.sku) bySku.set(p.sku, p);
  const seen = new Set<string>();
  const cell = (r: string[], f: ImportField): string =>
    mapping[f] >= 0 ? (r[mapping[f]] ?? '').trim() : '';

  return rows.slice(1).map((r, i) => {
    const sku = cell(r, 'sku');
    const out: ImportRow = {
      line: i + 2,
      sku,
      action: 'invalid',
      changes: [],
      errors: [],
      payload: {},
    };
    if (mapping.sku < 0) out.errors.push('SKU column is not mapped');
    else if (!sku) out.errors.push(tx('analytics.missingSku'));
    else if (seen.has(sku)) out.errors.push(tx('misc.duplicateSkuInFile'));
    seen.add(sku);

    const existing = sku ? bySku.get(sku) : undefined;
    const values: { field: ImportField; value: string }[] = [];
    for (const { field } of IMPORT_FIELDS) {
      if (field === 'sku') continue;
      const value = cell(r, field);
      if (value === '') continue;
      const err = validate(field, value);
      if (err) out.errors.push(err);
      else values.push({ field, value });
    }
    if (!existing && sku && !values.some((v) => v.field === 'name')) {
      out.errors.push(tx('misc.nameIsRequiredToCreate'));
    }
    if (out.errors.length) return out;

    if (existing) out.id = existing.id;
    for (const { field, value } of values) {
      const from = existing ? currentValue(existing, field) : '';
      if (existing && sameValue(field, from, value)) continue;
      out.changes.push({ field, from, to: value });
      if (field === 'cost') out.payload.meta_data = [costMeta(value)];
      else out.payload[field] = field === 'stock_quantity' ? Number(value) : value;
      if (field === 'stock_quantity') out.payload.manage_stock = true;
    }
    if (!existing) out.payload.sku = sku;
    out.action = !existing ? 'create' : out.changes.length ? 'update' : 'unchanged';
    return out;
  });
}

/** Split into chunks for batch API calls (WooCommerce caps batches at 100). */
export function chunk<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
