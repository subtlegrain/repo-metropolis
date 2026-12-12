/** Squarified treemap (Bruls, Huizing, van Wijk) + nested city layout. DOM-free. */
import type { DirNode, FileNode } from './tree';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function worst(rowSum: number, rowMin: number, rowMax: number, side: number): number {
  const s2 = side * side;
  const r2 = rowSum * rowSum;
  return Math.max((s2 * rowMax) / r2, r2 / (s2 * rowMin));
}

/**
 * Lay out `values` inside `rect` so each rect's area is proportional to its value.
 * Returns rects in the same order as the input. Non-positive values get zero-area rects.
 */
export function squarify(values: number[], rect: Rect): Rect[] {
  const n = values.length;
  const out: Rect[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = { x: rect.x, y: rect.y, w: 0, h: 0 };
  const idx: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (v > 0 && Number.isFinite(v)) {
      idx.push(i);
      total += v;
    }
  }
  if (!idx.length || rect.w <= 0 || rect.h <= 0) return out;
  idx.sort((a, b) => values[b] - values[a]);
  const scale = (rect.w * rect.h) / total;

  let { x, y, w, h } = rect;
  let i = 0;
  while (i < idx.length) {
    const side = Math.min(w, h);
    let rowSum = values[idx[i]] * scale;
    let rowMin = rowSum;
    let rowMax = rowSum;
    let best = worst(rowSum, rowMin, rowMax, side);
    let j = i + 1;
    while (j < idx.length) {
      const a = values[idx[j]] * scale;
      const nSum = rowSum + a;
      const nMin = Math.min(rowMin, a);
      const nMax = Math.max(rowMax, a);
      const wst = worst(nSum, nMin, nMax, side);
      if (wst > best) break;
      rowSum = nSum;
      rowMin = nMin;
      rowMax = nMax;
      best = wst;
      j++;
    }
    const last = j >= idx.length;
    if (w >= h) {
      // column along the left edge
      const cw = last ? w : Math.min(w, rowSum / h);
      let cy = y;
      for (let k = i; k < j; k++) {
        const a = values[idx[k]] * scale;
        const hh = k === j - 1 ? y + h - cy : a / cw;
        out[idx[k]] = { x, y: cy, w: cw, h: Math.max(0, hh) };
        cy += hh;
      }
      x += cw;
      w = Math.max(0, w - cw);
    } else {
      // row along the top edge
      const rh = last ? h : Math.min(h, rowSum / w);
      let cx = x;
      for (let k = i; k < j; k++) {
        const a = values[idx[k]] * scale;
        const ww = k === j - 1 ? x + w - cx : a / rh;
        out[idx[k]] = { x: cx, y, w: Math.max(0, ww), h: rh };
        cx += ww;
      }
      y += rh;
      h = Math.max(0, h - rh);
    }
    i = j;
  }
  return out;
}

// ---------------------------------------------------------------- city layout

export interface Building {
  file: FileNode;
  /** centre x / z, footprint w (x) / d (z), base y0, height h */
  x: number;
  z: number;
  w: number;
  d: number;
  y0: number;
  h: number;
}

export interface District {
  dir: DirNode;
  depth: number;
  x: number;
  z: number;
  w: number;
  d: number;
  y0: number;
  h: number;
}

export interface CityLayout {
  buildings: Building[];
  districts: District[];
  /** side length of the (square) city */
  size: number;
  maxHeight: number;
  plinth: number;
}

export interface CityOptions {
  size?: number;
}

/** Footprint weight of a file: compresses the huge range of file sizes so small files stay visible. */
export function fileWeight(size: number): number {
  return Math.sqrt(Math.max(size, 1)) + 8;
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 1;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

export function layoutCity(root: DirNode, opts: CityOptions = {}): CityLayout {
  const S = opts.size ?? 1000;
  const buildings: Building[] = [];
  const districts: District[] = [];

  // pass 1: weights
  const weight = new Map<DirNode, number>();
  const sizes: number[] = [];
  const order: DirNode[] = [];
  const st: DirNode[] = [root];
  while (st.length) {
    const d = st.pop()!;
    order.push(d);
    for (const c of d.children) {
      if (c.kind === 'dir') st.push(c);
      else if (c.size > 0) sizes.push(c.size);
    }
  }
  let fileCount = 0;
  for (let i = order.length - 1; i >= 0; i--) {
    const d = order[i];
    let wsum = 0;
    for (const c of d.children) {
      if (c.kind === 'dir') wsum += weight.get(c) ?? 0;
      else {
        wsum += fileWeight(c.size);
        fileCount++;
      }
    }
    // a little extra room so padded districts don't starve their contents
    weight.set(d, wsum > 0 ? wsum * 1.04 : 0);
  }

  sizes.sort((a, b) => a - b);
  const ref = Math.max(1, percentile(sizes, 0.95));
  const avgFoot = Math.sqrt((S * S) / Math.max(1, fileCount));
  const H = Math.min(90, Math.max(18, avgFoot * 3.4));
  const plinth = Math.min(1.4, Math.max(0.35, H * 0.012));
  const minH = 0.5;
  let maxHeight = 0;

  const heightOf = (size: number): number => {
    const r = size / ref;
    const hn = r <= 1 ? Math.pow(r, 0.7) : 1 + Math.log(r) * 0.85;
    return minH + H * hn;
  };

  // pass 2: nested squarify (explicit stack: deep trees are fine)
  const work: Array<{ dir: DirNode; rect: Rect; depth: number }> = [
    { dir: root, rect: { x: -S / 2, y: -S / 2, w: S, h: S }, depth: 0 },
  ];
  while (work.length) {
    const { dir, rect, depth } = work.pop()!;
    const y0 = depth * plinth;
    districts.push({
      dir, depth,
      x: rect.x + rect.w / 2, z: rect.y + rect.h / 2, w: rect.w, d: rect.h,
      y0, h: plinth,
    });
    const minSide = Math.min(rect.w, rect.h);
    let pad = Math.min(8, Math.max(0.5, minSide * 0.03));
    if (pad * 4 > minSide) pad = minSide * 0.08;
    const inner: Rect = { x: rect.x + pad, y: rect.y + pad, w: rect.w - 2 * pad, h: rect.h - 2 * pad };
    if (inner.w <= 0 || inner.h <= 0) continue;
    const kids = dir.children;
    const vals = kids.map((c) => (c.kind === 'dir' ? weight.get(c) ?? 0 : fileWeight(c.size)));
    const rects = squarify(vals, inner);
    const top = y0 + plinth;
    for (let k = 0; k < kids.length; k++) {
      const c = kids[k];
      const r = rects[k];
      if (r.w <= 0 || r.h <= 0) continue;
      if (c.kind === 'dir') {
        work.push({ dir: c, rect: r, depth: depth + 1 });
      } else {
        const g = Math.min(2.5, Math.max(0.04, Math.min(r.w, r.h) * 0.14));
        const h = heightOf(c.size);
        if (h > maxHeight) maxHeight = h;
        buildings.push({
          file: c,
          x: r.x + r.w / 2, z: r.y + r.h / 2,
          w: Math.max(0.05, r.w - 2 * g), d: Math.max(0.05, r.h - 2 * g),
          y0: top, h,
        });
      }
    }
  }
  return { buildings, districts, size: S, maxHeight, plinth };
}
