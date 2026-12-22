import { describe, it, expect } from 'vitest';
import { parseCSV, detectDelimiter, autoMapHeaders } from '../csvImport';
import { CUSTOMER_IMPORT_FIELDS, computeCustomerImportDiff } from '../customerImport';
import { convertToCSV } from '../csvExport';
import type { WooCommerceCustomer } from '../../types';

const cust = (o: Record<string, unknown>): WooCommerceCustomer =>
  o as unknown as WooCommerceCustomer;
const existing = [
  cust({
    id: 5,
    email: 'ivan@example.bg',
    first_name: 'Ivan',
    last_name: 'P',
    billing: { phone: '111', city: 'Sofia' },
  }),
];
const run = (csv: string, allowCreate = true, ex = existing) => {
  const rows = parseCSV(csv, detectDelimiter(csv));
  const mapping = autoMapHeaders(rows[0] ?? [], CUSTOMER_IMPORT_FIELDS);
  return computeCustomerImportDiff(rows, mapping, ex, { allowCreate });
};

describe('customer import', () => {
  it('parses semicolon-delimited Excel export with BOM', () => {
    const t = '\uFEFFEmail;First name\nivan@example.bg;Иван\n';
    expect(parseCSV(t, detectDelimiter(t))).toEqual([
      ['Email', 'First name'],
      ['ivan@example.bg', 'Иван'],
    ]);
  });

  it('ignores delimiters inside quotes when detecting', () => {
    expect(detectDelimiter('"a;b;c",d\n1,2')).toBe(',');
  });

  it('matches existing customers by email case-insensitively', () => {
    const [r] = run('email,city\nIVAN@Example.bg,Plovdiv\n');
    expect(r).toMatchObject({ action: 'update', id: 5 });
    expect(r?.payload).toEqual({ billing: { city: 'Plovdiv' } });
  });

  it('empty cells never clear a value', () => {
    const [r] = run('email,phone,city\nivan@example.bg,,Plovdiv\n');
    expect(r?.payload).toEqual({ billing: { city: 'Plovdiv' } });
    const [u] = run('email,phone\nivan@example.bg,\n');
    expect(u?.action).toBe('unchanged');
  });

  it('duplicate email in file and invalid email are invalid rows', () => {
    const d = run('email\na@b.bg\nA@b.bg\nnot-an-email\n\n=cmd@x.y z\n');
    expect(d.map((r) => r.action)).toEqual(['create', 'invalid', 'invalid', 'invalid']);
  });

  it('country must be a 2-letter code', () => {
    const d = run('email,country\na@b.bg,BG\nc@d.bg,Bulgaria\n');
    expect(d.map((r) => r.action)).toEqual(['create', 'invalid']);
  });

  it('new customers are skipped unless allowCreate', () => {
    expect(run('email\na@b.bg\n', false)[0]?.action).toBe('skipped');
    expect(run('email\na@b.bg\n', true)[0]?.action).toBe('create');
  });

  it('billing fields go under billing, names also on the top level', () => {
    const [r] = run('email,first_name,last_name,address\nnew@x.bg,Ana,K,Main 1\n');
    expect(r?.payload).toEqual({
      email: 'new@x.bg',
      first_name: 'Ana',
      last_name: 'K',
      billing: { email: 'new@x.bg', first_name: 'Ana', last_name: 'K', address_1: 'Main 1' },
    });
  });

  it('rejects extremely long fields and undoes our own formula apostrophe', () => {
    const long = 'x'.repeat(500);
    expect(run(`email,city\na@b.bg,${long}\n`)[0]?.action).toBe('invalid');
    expect(run("email,company\na@b.bg,'=Acme\n")[0]?.payload).toMatchObject({
      billing: { company: '=Acme' },
    });
  });

  it('undoes internal-separator neutralization from our export', () => {
    expect(run('email,company\na@b.bg,"x;\'=1+1"\n')[0]?.payload).toMatchObject({
      billing: { company: 'x;=1+1' },
    });
  });

  it('round-trips exported composite cells through the importer', () => {
    for (const company of ['x;"=1+1;', 'x;\u00a0=1+1', 'a\t@SUM(1)']) {
      const csv = convertToCSV(
        [{ email: 'a@b.bg', company }],
        [
          { key: 'email', label: 'email' },
          { key: 'company', label: 'company' },
        ]
      );
      expect(run(csv)[0]?.payload).toMatchObject({ billing: { company } });
    }
  });

  it('flags every row when the email column is missing', () => {
    expect(run('city\nSofia\n')[0]?.action).toBe('invalid');
  });
});
