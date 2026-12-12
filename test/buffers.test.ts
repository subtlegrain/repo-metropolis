import { describe, expect, it } from 'vitest';
import { parseTree, type RawTreeEntry } from '../src/lib/tree';
import { layoutCity } from '../src/lib/treemap';
import { buildInstanceBuffers, computeModes, pickBuilding, rayBox, MODE_DIM, MODE_HIDDEN, MODE_HIGHLIGHT, MODE_NORMAL } from '../src/lib/buffers';

function synthetic(n: number): RawTreeEntry[] {
  const exts = ['ts', 'js', 'md', 'json', 'rs', 'go', 'py', 'css', 'png', 'yml'];
  let s = 12345;
  const r = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
  return Array.from({ length: n }, (_, i) => {
    const depth = 1 + Math.floor(r() * 6);
    const dirs = Array.from({ length: depth }, (_, k) => `d${k}_${Math.floor(r() * (4 + k * 3))}`);
    return { path: `${dirs.join('/')}/file${i}.${exts[i % exts.length]}`, type: 'blob', size: Math.floor(Math.exp(r() * 13)) };
  });
}

describe('instance buffers', () => {
  it('20,000-file synthetic fixture builds without throwing', () => {
    const t0 = performance.now();
    const parsed = parseTree({ tree: synthetic(20_000) });
    const layout = layoutCity(parsed.root);
    const bufs = buildInstanceBuffers(layout);
    const ms = performance.now() - t0;
    console.log(`20k synthetic: ${parsed.files.length} files, ${parsed.dirCount} dirs, parse+layout+buffers ${ms.toFixed(1)} ms`);
    expect(bufs.buildings.count).toBe(20_000);
    expect(bufs.buildings.matrices.length).toBe(20_000 * 16);
    expect(bufs.buildings.colors.length).toBe(20_000 * 3);
    expect(bufs.buildings.delays.length).toBe(20_000);
    expect(bufs.districts.count).toBe(parsed.dirCount + 1);
    for (const v of bufs.buildings.matrices) expect(Number.isFinite(v)).toBe(true);
    for (const v of bufs.buildings.colors) expect(v >= 0 && v <= 1.2).toBe(true);
    expect(ms).toBeLessThan(5000);
  });

  it('matrix encodes scale + translation of each tower', () => {
    const layout = layoutCity(parseTree({ tree: [{ path: 'a.ts', type: 'blob', size: 100 }] }).root);
    const b = layout.buildings[0];
    const m = buildInstanceBuffers(layout).buildings.matrices;
    expect([m[0], m[5], m[10], m[12], m[13], m[14], m[15]]).toEqual(
      [b.w, b.h, b.d, b.x, b.y0, b.z, 1].map((v) => Math.fround(v)),
    );
  });
});

describe('modes + picking', () => {
  const parsed = parseTree({
    tree: [
      { path: 'src/app.ts', type: 'blob', size: 5000 },
      { path: 'src/util.js', type: 'blob', size: 3000 },
      { path: 'README.md', type: 'blob', size: 800 },
    ],
  });
  const layout = layoutCity(parsed.root);

  it('search highlights matches, dims the rest; hidden languages win', () => {
    const idx = (p: string) => layout.buildings.findIndex((b) => b.file.path === p);
    let m = computeModes(layout.buildings, 'SRC', new Set());
    expect(m[idx('src/app.ts')]).toBe(MODE_HIGHLIGHT);
    expect(m[idx('README.md')]).toBe(MODE_DIM);
    m = computeModes(layout.buildings, '', new Set(['JavaScript']));
    expect(m[idx('src/util.js')]).toBe(MODE_HIDDEN);
    expect(m[idx('README.md')]).toBe(MODE_NORMAL);
    m = computeModes(layout.buildings, 'src app', new Set());
    expect(m[idx('src/app.ts')]).toBe(MODE_HIGHLIGHT);
    expect(m[idx('src/util.js')]).toBe(MODE_DIM);
  });

  it('a ray straight down onto a tower picks it, hidden towers are skipped', () => {
    const i = layout.buildings.findIndex((b) => b.file.path === 'src/app.ts');
    const b = layout.buildings[i];
    expect(pickBuilding([b.x, 1000, b.z], [0, -1, 0], layout.buildings)).toBe(i);
    const modes = new Float32Array(layout.buildings.length);
    modes[i] = MODE_HIDDEN;
    expect(pickBuilding([b.x, 1000, b.z], [0, -1, 0], layout.buildings, modes)).toBe(-1);
    expect(rayBox(0, 10, 0, 0, 1, 0, { x: 0, z: 0, w: 1, d: 1, y0: 0, h: 1 })).toBe(Infinity);
  });
});
