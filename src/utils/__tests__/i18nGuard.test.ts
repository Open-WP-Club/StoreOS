import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { englishText, translations } from '../i18n';
import { bg, en } from '../locales';

const placeholders = (s: string): string => [...s.matchAll(/\{\d+\}/g)].map(String).sort().join();

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === '__tests__') return [];
    const p = join(dir, e.name);
    return e.isDirectory() ? files(p) : p.endsWith('.tsx') ? [p] : [];
  });

// Brand names, key caps, units and format examples that are the same in every language.
const SAME_IN_ALL =
  /^(StoreOS|PayPal|Stripe|GitHub|OpenWPClub\.com|Speedy|CVC|PDF|CSV|SKU|ID|SEO|PIN|ESC|Esc|Enter|Tab|F[1-8]|Ctrl\+\/|K|x|XXXXXX|ck_[x.]*|cs_[x.]*|https?:\/\/\S*|\/product\/|lp|mm|px|MB|API|URL|POS|PO-)$/;
const TEXT_ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];

function hardcoded(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const found: string[] = [];
  const check = (raw: string, node: ts.Node): void => {
    const text = raw.replace(/&[a-z]+;/g, ' ').trim();
    const words = text.split(/[\s:()·•#%.,–—-]+/).filter((w) => /[A-Za-zА-Яа-я]{2}/.test(w));
    if (words.length && !SAME_IN_ALL.test(text) && !words.every((w) => SAME_IN_ALL.test(w))) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      found.push(`${file}:${line + 1} ${text}`);
    }
  };
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) check(node.text, node);
    if (
      ts.isJsxAttribute(node) &&
      TEXT_ATTRS.includes(node.name.getText(source)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    )
      check(node.initializer.text, node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('i18n guard', () => {
  it('has the same non-empty keys and placeholders in every language', () => {
    expect(Object.keys(bg).sort()).toEqual(Object.keys(en).sort());
    expect(Object.keys(translations.bg).sort()).toEqual(Object.keys(translations.en).sort());
    const broken = (Object.keys(en) as (keyof typeof en)[]).filter((key) => {
      if (!en[key] || !bg[key]) return true;
      // Bulgarian may drop an English-only plural suffix, but never invent a placeholder.
      const known = placeholders(en[key]);
      return [...bg[key].matchAll(/\{\d+\}/g)].some((m) => !known.includes(m[0]));
    });
    expect(broken).toEqual([]);
  });

  it('has no hardcoded JSX text or text attributes', () => {
    expect(files(resolve(__dirname, '../..')).flatMap(hardcoded)).toEqual([]);
  });

  it('maps Bulgarian labels back to English for PDF export', () => {
    expect(englishText('Дата')).toBe('Date');
    expect(englishText('Поръчки - Shop')).toBe('Orders - Shop');
    expect(englishText('Widget')).toBe('Widget');
  });
});
