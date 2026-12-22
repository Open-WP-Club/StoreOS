import { convertToCSV } from '../csvExport';

describe('convertToCSV formula injection', () => {
  const columns = [{ key: 'v', label: 'V' }];

  it.each(['=1+1', '+SUM(A1)', '-2+3', '@cmd', '\tx'])('prefixes text cell %j', (v) => {
    const row = convertToCSV([{ v }], columns).split('\n')[1] ?? '';
    expect(row.startsWith("'")).toBe(true);
  });

  it('keeps negative numbers and normal text unchanged', () => {
    expect(convertToCSV([{ v: -5 }], columns).split('\n')[1]).toBe('-5');
    expect(convertToCSV([{ v: 'Acme' }], columns).split('\n')[1]).toBe('Acme');
  });

  it('quotes cells with a bare CR so they cannot start a new row', () => {
    const out = convertToCSV([{ v: 'a\r=1+1' }], columns);
    expect(out.split('\n')[1]).toBe('"a\r\'=1+1"');
  });

  it.each([
    ['x;=1+1;', "x;'=1+1;"],
    ['a\n=HYPERLINK("u")', 'a\n\'=HYPERLINK("u")'],
    ['a\t@SUM(1)', "a\t'@SUM(1)"],
    ['x;"=1+1;', 'x;"\'=1+1;'],
    ['x;\u00a0=1+1', "x;\u00a0'=1+1"],
    ['a; -2', "a; '-2"],
  ])('neutralizes a trigger after an internal separator %j', (v, want) => {
    const out = convertToCSV([{ v }], columns).split('\n').slice(1).join('\n');
    expect(out.replace(/^"|"$/g, '').replace(/""/g, '"')).toBe(want);
  });

  it('leaves normal text and numbers unchanged', () => {
    expect(convertToCSV([{ v: 'A x2; B x1' }], columns).split('\n')[1]).toBe('A x2; B x1');
    expect(convertToCSV([{ v: 'a-b=c' }], columns).split('\n')[1]).toBe('a-b=c');
    expect(convertToCSV([{ v: -5.5 }], columns).split('\n')[1]).toBe('-5.5');
  });

  it('processes a 1 MB hostile cell in linear time', () => {
    const v = ';' + ' "'.repeat(500_000);
    const t = performance.now();
    convertToCSV([{ v }], columns);
    expect(performance.now() - t).toBeLessThan(500);
  });
});
