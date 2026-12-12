import { describe, expect, it } from 'vitest';
import { languageOf, hexToRgb, LANGUAGES } from '../src/lib/languages';

describe('extension → language', () => {
  const cases: Array<[string, string]> = [
    ['src/index.ts', 'TypeScript'], ['App.TSX', 'TypeScript'], ['a/b/c.mjs', 'JavaScript'], ['x.jsx', 'JavaScript'],
    ['package.json', 'JSON'], ['README.md', 'Markdown'], ['docs/guide.mdx', 'Markdown'],
    ['main.rs', 'Rust'], ['server.go', 'Go'], ['tool.py', 'Python'], ['lib.c', 'C'], ['lib.hpp', 'C++'],
    ['style.scss', 'SCSS'], ['index.html', 'HTML'], ['App.vue', 'Vue'], ['Comp.svelte', 'Svelte'],
    ['ci.yml', 'YAML'], ['Cargo.toml', 'TOML'], ['logo.svg', 'Image'], ['font.woff2', 'Font'],
    ['pnpm-lock.yaml', 'Lockfile'], ['package-lock.json', 'Lockfile'], ['yarn.lock', 'Lockfile'],
    ['Dockerfile', 'Config'], ['.gitignore', 'Config'], ['Makefile', 'Shell'], ['LICENSE', 'Text'],
    ['bin/run', 'Other'], ['weird.xyz123', 'Other'], ['dir.with.dots/noext', 'Other'],
  ];
  for (const [path, lang] of cases) it(`${path} → ${lang}`, () => expect(languageOf(path).name).toBe(lang));

  it('every language has a valid hex colour', () => {
    for (const l of Object.values(LANGUAGES)) {
      expect(l.color).toMatch(/^#[0-9a-f]{6}$/i);
      const [r, g, b] = hexToRgb(l.color);
      for (const c of [r, g, b]) expect(c).toBeGreaterThanOrEqual(0), expect(c).toBeLessThanOrEqual(1);
    }
    expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0]);
  });
});
