/** Parse a GitHub git/trees?recursive=1 response into a nested folder tree. DOM-free. */
import { languageOf, type Language } from './languages';

export const MAX_FILES = 30_000;

export interface RawTreeEntry {
  path: string;
  type: string; // 'blob' | 'tree' | 'commit' (submodule)
  size?: number;
}

export interface RawTree {
  tree: RawTreeEntry[];
  truncated?: boolean;
}

export interface FileNode {
  kind: 'file';
  name: string;
  path: string;
  size: number;
  lang: Language;
}

export interface DirNode {
  kind: 'dir';
  name: string;
  path: string; // '' for root
  children: Array<DirNode | FileNode>;
  size: number; // total bytes below
  fileCount: number; // total files below
}

export interface ParsedTree {
  root: DirNode;
  files: FileNode[];
  dirCount: number;
  totalSize: number;
  /** GitHub returned `truncated: true` (tree had >100k entries or >7MB). */
  truncated: boolean;
  /** We dropped files beyond `maxFiles`. */
  capped: boolean;
  skipped: number;
}

export interface ParseOptions {
  maxFiles?: number;
}

function mkDir(name: string, path: string): DirNode {
  return { kind: 'dir', name, path, children: [], size: 0, fileCount: 0 };
}

export function parseTree(raw: RawTree, opts: ParseOptions = {}): ParsedTree {
  if (!raw || !Array.isArray(raw.tree)) throw new Error('Malformed tree response: missing "tree" array');
  const maxFiles = opts.maxFiles ?? MAX_FILES;
  const root = mkDir('', '');
  const dirs = new Map<string, DirNode>([['', root]]);
  const files: FileNode[] = [];
  let skipped = 0;

  const ensureDir = (path: string): DirNode => {
    const hit = dirs.get(path);
    if (hit) return hit;
    const slash = path.lastIndexOf('/');
    const parent = ensureDir(slash < 0 ? '' : path.slice(0, slash));
    const d = mkDir(path.slice(slash + 1), path);
    parent.children.push(d);
    dirs.set(path, d);
    return d;
  };

  for (const e of raw.tree) {
    if (!e || typeof e.path !== 'string' || !e.path) continue;
    if (e.type === 'tree') {
      ensureDir(e.path);
      continue;
    }
    if (e.type !== 'blob') continue; // submodules etc.
    if (files.length >= maxFiles) {
      skipped++;
      continue;
    }
    const slash = e.path.lastIndexOf('/');
    const parent = ensureDir(slash < 0 ? '' : e.path.slice(0, slash));
    const size = Number.isFinite(e.size) && (e.size as number) > 0 ? (e.size as number) : 0;
    const f: FileNode = { kind: 'file', name: e.path.slice(slash + 1), path: e.path, size, lang: languageOf(e.path) };
    parent.children.push(f);
    files.push(f);
  }

  // Aggregate sizes bottom-up (iterative post-order to survive very deep trees).
  const order: DirNode[] = [];
  const stack: DirNode[] = [root];
  while (stack.length) {
    const d = stack.pop()!;
    order.push(d);
    for (const c of d.children) if (c.kind === 'dir') stack.push(c);
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const d = order[i];
    let size = 0;
    let count = 0;
    for (const c of d.children) {
      if (c.kind === 'dir') {
        size += c.size;
        count += c.fileCount;
      } else {
        size += c.size;
        count += 1;
      }
    }
    d.size = size;
    d.fileCount = count;
  }

  return {
    root,
    files,
    dirCount: dirs.size - 1,
    totalSize: root.size,
    truncated: raw.truncated === true,
    capped: skipped > 0,
    skipped,
  };
}

/** Top-N largest files, descending. */
export function largestFiles(files: FileNode[], n = 10): FileNode[] {
  return [...files].sort((a, b) => b.size - a.size).slice(0, n);
}

/** Bytes per language, descending. */
export function languageTotals(files: FileNode[]): Array<{ lang: Language; bytes: number; count: number }> {
  const m = new Map<string, { lang: Language; bytes: number; count: number }>();
  for (const f of files) {
    const e = m.get(f.lang.name) ?? { lang: f.lang, bytes: 0, count: 0 };
    e.bytes += f.size;
    e.count += 1;
    m.set(f.lang.name, e);
  }
  return [...m.values()].sort((a, b) => b.bytes - a.bytes || b.count - a.count);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u[i]}`;
}
