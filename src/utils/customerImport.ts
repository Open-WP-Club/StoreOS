/**
 * CSV customer import: field map, validation and dry-run diff against existing customers.
 * Everything coming from the file is untrusted text: never render it as HTML.
 */
import type { WooCommerceCustomer } from '../types';
import { tx } from './i18n';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 5000;
const MAX_CELL = 200;

type CustomerField =
  | 'email'
  | 'first_name'
  | 'last_name'
  | 'company'
  | 'phone'
  | 'address_1'
  | 'address_2'
  | 'city'
  | 'postcode'
  | 'state'
  | 'country';

export const CUSTOMER_IMPORT_FIELDS: { field: CustomerField; label: string; aliases: string[] }[] =
  (
    [
      ['email', 'email', 'e-mail', 'billing email', 'billing_email', 'имейл'],
      ['first_name', 'first name', 'first_name', 'billing first name', 'име'],
      ['last_name', 'last name', 'last_name', 'billing last name', 'фамилия'],
      ['company', 'company', 'фирма', 'компания'],
      ['phone', 'phone', 'telephone', 'billing phone', 'телефон'],
      ['address_1', 'address 1', 'address_1', 'address', 'адрес'],
      ['address_2', 'address 2', 'address_2'],
      ['city', 'city', 'град'],
      ['postcode', 'postcode', 'zip', 'postal code', 'пощенски код'],
      ['state', 'state', 'област'],
      ['country', 'country', 'държава'],
    ] as [CustomerField, ...string[]][]
  ).map(([field, ...aliases]) => ({ field, label: field, aliases }));

export type CustomerColumnMapping = Record<CustomerField, number>;
export type CustomerImportAction = 'create' | 'update' | 'unchanged' | 'invalid' | 'skipped';

export interface CustomerImportRow {
  /** 1-based line number (header = 1) */
  line: number;
  email: string;
  action: CustomerImportAction;
  id?: number;
  changes: { field: CustomerField; from: string; to: string }[];
  errors: string[];
  /** only changed / new fields */
  payload: Record<string, unknown>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[0-9+()\-./\s]{3,40}$/;

function validate(field: CustomerField, v: string): string | null {
  if (v.length > MAX_CELL) return tx('manage.ciErrLong', field, MAX_CELL);
  if (field === 'email' && (v.length > 254 || !EMAIL.test(v))) return tx('manage.ciErrEmail');
  if (field === 'country' && !/^[A-Za-z]{2}$/.test(v)) return tx('manage.ciErrCountry');
  if (field === 'phone' && !PHONE.test(v)) return tx('manage.ciErrPhone');
  return null;
}

/** Inverse of the export's internal-separator neutralizer (single linear pass). */
function undoInner(text: string): string {
  let out = '';
  let after = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (after && c === "'" && /[=+\-@]/.test(text[i + 1] ?? '')) {
      after = false;
      continue;
    }
    if (c === ';' || c === '\t' || c === '\r' || c === '\n') after = true;
    else if (!/[\s"]/.test(c)) after = false;
    out += c;
  }
  return out;
}

const NAMES: CustomerField[] = ['first_name', 'last_name'];

function currentValue(c: WooCommerceCustomer, field: CustomerField): string {
  if (field === 'email') return c.email ?? '';
  const billing = (c.billing ?? {}) as unknown as Record<string, unknown>;
  const v = billing[field];
  return typeof v === 'string' ? v : '';
}

/**
 * One result per data row (rows[0] is the header). Matching is by lowercased email.
 * Empty cells never clear a value. New customers are only `create` when opts.allowCreate.
 */
export function computeCustomerImportDiff(
  rows: string[][],
  mapping: CustomerColumnMapping,
  existing: WooCommerceCustomer[],
  opts: { allowCreate: boolean }
): CustomerImportRow[] {
  const byEmail = new Map<string, WooCommerceCustomer>();
  for (const c of existing) if (c.email) byEmail.set(c.email.toLowerCase(), c);
  const seen = new Map<string, number>();
  const cell = (r: string[], f: CustomerField): string => {
    // cap before any processing: over-long cells fail validation anyway
    let v = mapping[f] >= 0 ? (r[mapping[f]] ?? '').slice(0, MAX_CELL + 1).trim() : '';
    // undo the leading apostrophe our own export adds in front of =,+,-,@
    if (/^'[=+\-@]/.test(v)) v = v.slice(1);
    v = undoInner(v);
    return v;
  };

  return rows.slice(1, MAX_IMPORT_ROWS + 1).map((r, i) => {
    const line = i + 2;
    const email = cell(r, 'email');
    const out: CustomerImportRow = {
      line,
      email: email.slice(0, MAX_CELL),
      action: 'invalid',
      changes: [],
      errors: [],
      payload: {},
    };
    if (mapping.email < 0) out.errors.push(tx('manage.ciErrUnmapped'));
    else {
      const err = validate('email', email);
      if (err) out.errors.push(err);
      else {
        const key = email.toLowerCase();
        const first = seen.get(key);
        if (first !== undefined) out.errors.push(tx('manage.ciErrDup', first));
        else seen.set(key, line);
      }
    }
    const values: { field: CustomerField; value: string }[] = [];
    for (const { field } of CUSTOMER_IMPORT_FIELDS) {
      if (field === 'email') continue;
      const value = cell(r, field);
      if (value === '') continue;
      const err = validate(field, value);
      if (err) out.errors.push(err);
      else values.push({ field, value: field === 'country' ? value.toUpperCase() : value });
    }
    if (out.errors.length) return out;

    const match = byEmail.get(email.toLowerCase());
    if (!match && !opts.allowCreate) {
      out.action = 'skipped';
      return out;
    }
    const billing: Record<string, string> = {};
    for (const { field, value } of values) {
      const from = match ? currentValue(match, field) : '';
      const topSame = !NAMES.includes(field) || (match?.[field as 'first_name'] ?? '') === value;
      if (match && from === value && topSame) continue;
      out.changes.push({ field, from, to: value });
      billing[field] = value;
      if (NAMES.includes(field)) out.payload[field] = value;
    }
    if (Object.keys(billing).length) out.payload.billing = billing;
    if (match) {
      out.id = match.id;
      out.action = out.changes.length ? 'update' : 'unchanged';
    } else {
      out.action = 'create';
      out.payload.email = email;
      out.payload.billing = { ...billing, email };
    }
    return out;
  });
}
