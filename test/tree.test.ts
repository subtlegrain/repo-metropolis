import { describe, expect, it } from 'vitest';
import { parseTree, largestFiles, languageTotals, formatBytes, MAX_FILES } from '../src/lib/tree';
import fixture from '../src/fixtures/sample.json';

describe('parseTree', () => {
  it('parses the bundled fixture into a consistent nested tree', () => {
    const p = parseTree(fixture);
    const blobs = fixture.tree.filter((e) => e.type === 'blob');
    expect(p.files.length).toBe(blobs.length);
    expect(p.files.length).toBeGreaterThan(1000);
    expect(p.totalSize).toBe(blobs.reduce((s, e) => s + (e.size ?? 0), 0));
    expect(p.root.fileCount).toBe(p.files.length);
    expect(p.truncated).toBe(false);
    expect(p.capped).toBe(false);
    // every folder total equals the sum of its children
    const walk = (d: typeof p.root): void => {
      let s = 0;
      for (const c of d.children) {
        s += c.size;
        if (c.kind === 'dir') walk(c);
      }
      expect(d.size).toBe(s);
    };
    walk(p.root);
    expect(fixture.owner).toBeTruthy();
  });

  it('honours the truncated flag', () => {
    const p = parseTree({ truncated: true, tree: [{ path: 'a/b.ts', type: 'blob', size: 10 }] });
    expect(p.truncated).toBe(true);
    expect(parseTree({ tree: [] }).truncated).toBe(false);
  });

  it('infers folders from paths, keeps explicit empty folders, skips submodules', () => {
    const p = parseTree({
      tree: [
        { path: 'empty', type: 'tree' },
        { path: 'src/deep/x/y.rs', type: 'blob', size: 5 },
        { path: 'vendor/lib', type: 'commit' },
        { path: 'README.md', type: 'blob', size: 3 },
      ],
    });
    expect(p.files.map((f) => f.path).sort()).toEqual(['README.md', 'src/deep/x/y.rs']);
    expect(p.dirCount).toBe(4); // empty, src, src/deep, src/deep/x
    const src = p.root.children.find((c) => c.name === 'src');
    expect(src?.kind).toBe('dir');
    expect(src?.size).toBe(5);
  });

  it('caps at 30k files and reports it', () => {
    const tree = Array.from({ length: MAX_FILES + 5 }, (_, i) => ({ path: `d${i % 10}/f${i}.js`, type: 'blob', size: i }));
    const p = parseTree({ tree });
    expect(p.files.length).toBe(MAX_FILES);
    expect(p.capped).toBe(true);
    expect(p.skipped).toBe(5);
  });

  it('rejects malformed input and tolerates missing sizes', () => {
    expect(() => parseTree({} as never)).toThrow();
    const p = parseTree({ tree: [{ path: 'a', type: 'blob' }] });
    expect(p.files[0].size).toBe(0);
  });

  it('helpers: largestFiles, languageTotals, formatBytes', () => {
    const p = parseTree(fixture);
    const top = largestFiles(p.files, 10);
    expect(top).toHaveLength(10);
    for (let i = 1; i < top.length; i++) expect(top[i - 1].size).toBeGreaterThanOrEqual(top[i].size);
    const totals = languageTotals(p.files);
    expect(totals.reduce((s, t) => s + t.count, 0)).toBe(p.files.length);
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
