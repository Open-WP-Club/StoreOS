// Guard for the radius scale documented in src/index.css.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

const files = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name.startsWith('__') ? [] : files(p);
    return /\.tsx$/.test(e.name) ? [p] : [];
  });

const sources = files(path.resolve(__dirname, '..')).map(
  (p) => [p, fs.readFileSync(p, 'utf8')] as const
);

describe('design scale', () => {
  it('uses only rounded-lg, rounded-xl and rounded-full', () => {
    const bad = sources.flatMap(([p, s]) =>
      [...s.matchAll(/(?<=['"`\s])rounded(-(sm|md|2xl|3xl))?(?=['"`\s])/g)].map(
        (m) => `${p}: ${m[0]}`
      )
    );
    expect(bad).toEqual([]);
  });

  it('keeps buttons non-pill unless they are toggles, chips or status badges', () => {
    const bad = sources.flatMap(([p, s]) =>
      s
        .split(/<button\b/)
        .slice(1)
        // the opening tag ends at the first ">" that is not part of "=>"
        .map((chunk) => chunk.split(/(?<!=)>/)[0] ?? '')
        .filter((tag) => tag.includes('rounded-full') && !/w-12 h-6|leading-5/.test(tag))
        .map((tag) => `${p}: ${tag.slice(0, 120)}`)
    );
    expect(bad).toEqual([]);
  });
});
