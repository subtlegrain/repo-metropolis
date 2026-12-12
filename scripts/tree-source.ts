/**
 * Fetch a real repo tree. Tries the same two api.github.com calls the app makes;
 * if the API is unreachable/refused (e.g. sandboxed CI egress), falls back to an
 * anonymous shallow git clone + `git ls-tree -r -l`, which yields identical path/size data.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchRepoTree, type RepoRef } from '../src/lib/github';
import type { RawTree } from '../src/lib/tree';

export interface SourcedTree {
  owner: string;
  repo: string;
  branch: string;
  via: 'api' | 'git';
  raw: RawTree;
  fetchMs: number;
}

export async function getRepoTree(ref: RepoRef, opts: { allowGit?: boolean } = {}): Promise<SourcedTree> {
  const t0 = performance.now();
  try {
    const r = await fetchRepoTree(ref, { token: process.env.REPO_METROPOLIS_TOKEN });
    return { owner: r.owner, repo: r.repo, branch: r.branch, via: 'api', raw: r.raw, fetchMs: performance.now() - t0 };
  } catch (e) {
    if (opts.allowGit === false) throw e;
    console.warn(`[tree-source] api.github.com failed (${(e as Error).message}); falling back to git ls-tree`);
  }
  const dir = mkdtempSync(join(tmpdir(), 'repo-metropolis-'));
  try {
    const url = `https://github.com/${ref.owner}/${ref.repo}`;
    execFileSync('git', ['clone', '-q', '--depth', '1', '--no-checkout', url, dir], {
      stdio: 'inherit', env: { ...process.env, GIT_LFS_SKIP_SMUDGE: '1' },
    });
    const branch = execFileSync('git', ['-C', dir, 'rev-parse', '--abbrev-ref', 'HEAD']).toString().trim();
    const out = execFileSync('git', ['-C', dir, 'ls-tree', '-r', '-t', '-l', '-z', 'HEAD'], { maxBuffer: 1 << 28 }).toString();
    const tree: RawTree['tree'] = [];
    for (const line of out.split('\0')) {
      if (!line) continue;
      const tab = line.indexOf('\t');
      const [, type, , size] = line.slice(0, tab).split(/\s+/);
      const path = line.slice(tab + 1);
      tree.push(type === 'blob' ? { path, type, size: Number(size) } : { path, type });
    }
    return { owner: ref.owner, repo: ref.repo, branch, via: 'git', raw: { tree, truncated: false }, fetchMs: performance.now() - t0 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
