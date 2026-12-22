import { parseCSV } from '../csvImport';
import { convertToCSV } from '../csvExport';

describe('convertToCSV formula injection', () => {
  const columns = [{ key: 'v', label: 'V' }];

  it.each(['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx'])('prefixes text cell %j', (v) => {
    const row = convertToCSV([{ v }], columns).split('\n')[1] ?? '';
    expect(row.replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('keeps negative numbers and normal text unchanged', () => {
    expect(convertToCSV([{ v: -5 }], columns).split('\n')[1]).toBe('-5');
    expect(convertToCSV([{ v: 'Acme' }], columns).split('\n')[1]).toBe('Acme');
  });

  it('quotes cells with a bare CR so they cannot start a new row', () => {
    const out = convertToCSV([{ v: 'a\r=1+1' }], columns);
    expect(out.split('\n')[1]).toBe('"a\r=1+1"');
  });

  it('leaves legitimate text with internal `; -` and newline-dash unchanged', () => {
    expect(convertToCSV([{ v: 'Pack; -5% promo' }], columns).split('\n')[1]).toBe(
      '"Pack; -5% promo"'
    );
    expect(convertToCSV([{ v: 'a\n- b\n= c' }], columns)).toBe('V\n"a\n- b\n= c"');
  });

  it('does not truncate long cells', () => {
    const v = 'x'.repeat(40000);
    expect(convertToCSV([{ v }], columns).split('\n')[1]).toHaveLength(40000);
  });

  it('leaves normal text and numbers unchanged', () => {
    expect(convertToCSV([{ v: 'A x2; B x1' }], columns).split('\n')[1]).toBe('"A x2; B x1"');
    expect(convertToCSV([{ v: 'a-b=c' }], columns).split('\n')[1]).toBe('a-b=c');
    expect(convertToCSV([{ v: -5.5 }], columns).split('\n')[1]).toBe('-5.5');
  });

  it('quotes cells with ; or tab and the importer parses them back unchanged', () => {
    const out = convertToCSV([{ v: 'a;b' }, { v: 'a\tb' }], columns);
    expect(out).toBe('V\n"a;b"\n"a\tb"');
    expect(parseCSV(out)).toEqual([['V'], ['a;b'], ['a\tb']]);
  });
});
