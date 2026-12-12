import { describe, expect, it } from 'vitest';
import { squarify, layoutCity, type Rect } from '../src/lib/treemap';
import { parseTree } from '../src/lib/tree';
import fixture from '../src/fixtures/sample.json';

const EPS = 1e-6;
function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > EPS && h > EPS ? w * h : 0;
}
function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

describe('squarify', () => {
  const cases: Array<[string, number[], Rect]> = [
    ['classic paper example', [6, 6, 4, 3, 2, 2, 1], { x: 0, y: 0, w: 6, h: 4 }],
    ['tall container', [10, 1, 1, 1, 5, 7, 2], { x: 3, y: -2, w: 2, h: 30 }],
    ['single value', [42], { x: 0, y: 0, w: 10, h: 10 }],
  ];
  const r = rng(7);
  cases.push(['random 500 heavy-tailed', Array.from({ length: 500 }, () => Math.exp(r() * 9)), { x: -50, y: -50, w: 100, h: 70 }]);

  for (const [name, values, rect] of cases) {
    it(`${name}: no overlaps, inside bounds, area ∝ value`, () => {
      const rects = squarify(values, rect);
      expect(rects).toHaveLength(values.length);
      const total = values.reduce((a, b) => a + b, 0);
      const area = rect.w * rect.h;
      for (let i = 0; i < rects.length; i++) {
        const q = rects[i];
        expect(q.x).toBeGreaterThanOrEqual(rect.x - EPS);
        expect(q.y).toBeGreaterThanOrEqual(rect.y - EPS);
        expect(q.x + q.w).toBeLessThanOrEqual(rect.x + rect.w + 1e-6 * area);
        expect(q.y + q.h).toBeLessThanOrEqual(rect.y + rect.h + 1e-6 * area);
        expect((q.w * q.h) / area).toBeCloseTo(values[i] / total, 6);
      }
      let sum = 0;
      for (let i = 0; i < rects.length; i++) {
        sum += rects[i].w * rects[i].h;
        for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j])).toBe(0);
      }
      expect(sum).toBeCloseTo(area, 6);
    });
  }

  it('produces reasonably square cells (aspect ≤ 3 for the paper example)', () => {
    for (const q of squarify([6, 6, 4, 3, 2, 2, 1], { x: 0, y: 0, w: 6, h: 4 })) {
      expect(Math.max(q.w / q.h, q.h / q.w)).toBeLessThanOrEqual(3);
    }
  });

  it('gives zero/negative/NaN values an empty rect and keeps order', () => {
    const rects = squarify([0, 5, -1, NaN, 5], { x: 0, y: 0, w: 10, h: 1 });
    expect(rects[0].w * rects[0].h).toBe(0);
    expect(rects[2].w * rects[2].h).toBe(0);
    expect(rects[3].w * rects[3].h).toBe(0);
    expect(rects[1].w * rects[1].h).toBeCloseTo(5);
    expect(rects[4].w * rects[4].h).toBeCloseTo(5);
  });
});

describe('layoutCity on the bundled fixture', () => {
  const parsed = parseTree(fixture);
  const city = layoutCity(parsed.root);

  it('emits one tower per file and one district per folder (+root)', () => {
    expect(city.buildings).toHaveLength(parsed.files.length);
    expect(city.districts).toHaveLength(parsed.dirCount + 1);
  });

  it('towers never overlap their siblings and stay inside the city', () => {
    const half = city.size / 2;
    const byParent = new Map<string, Rect[]>();
    for (const b of city.buildings) {
      expect(Math.abs(b.x) + b.w / 2).toBeLessThanOrEqual(half + EPS);
      expect(Math.abs(b.z) + b.d / 2).toBeLessThanOrEqual(half + EPS);
      expect(b.h).toBeGreaterThan(0);
      const parent = b.file.path.includes('/') ? b.file.path.slice(0, b.file.path.lastIndexOf('/')) : '';
      const list = byParent.get(parent) ?? [];
      list.push({ x: b.x - b.w / 2, y: b.z - b.d / 2, w: b.w, h: b.d });
      byParent.set(parent, list);
    }
    for (const list of byParent.values())
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) expect(overlap(list[i], list[j])).toBe(0);
  });

  it('taller towers for bigger files', () => {
    const sorted = [...city.buildings].sort((a, b) => a.file.size - b.file.size);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].h).toBeGreaterThanOrEqual(sorted[i - 1].h - 1e-9);
  });
});
