/** GitHub REST access (two unauthenticated calls). DOM-free: `fetch` is injectable. */
import type { RawTree } from './tree';

export type GitHubErrorKind = 'bad-input' | 'not-found' | 'rate-limit' | 'unauthorized' | 'empty' | 'network' | 'unknown';

export class GitHubError extends Error {
  constructor(public kind: GitHubErrorKind, message: string, public resetAt?: Date) {
    super(message);
    this.name = 'GitHubError';
  }
}

export interface RepoRef {
  owner: string;
  repo: string;
}

const NAME = /^[A-Za-z0-9_.-]+$/;

/** Accepts "owner/repo", "github.com/owner/repo", full URLs, "#owner/repo", trailing ".git". */
export function parseRepoInput(input: string): RepoRef | null {
  let s = (input || '').trim();
  if (!s) return null;
  s = s.replace(/^#/, '').replace(/^git@github\.com:/i, '');
  s = s.replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '');
  s = s.replace(/[?#].*$/, '');
  const parts = s.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, '');
  if (!NAME.test(owner) || !NAME.test(repo) || repo === '.' || repo === '..') return null;
  return { owner, repo };
}

export interface RepoTreeResult {
  owner: string;
  repo: string;
  branch: string;
  stars?: number;
  description?: string | null;
  raw: RawTree;
}

export interface FetchOptions {
  token?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

function rateLimitError(res: Response): GitHubError {
  const reset = Number(res.headers.get('x-ratelimit-reset'));
  const resetAt = Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000) : undefined;
  const when = resetAt ? ` It resets at ${resetAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : '';
  return new GitHubError(
    'rate-limit',
    `GitHub's API rate limit is used up (60 requests/hour without a token).${when} Add a personal access token in ⚙ to raise it to 5,000/hour.`,
    resetAt,
  );
}

async function call(url: string, opts: FetchOptions, ref: RepoRef): Promise<unknown> {
  const f = opts.fetchImpl ?? fetch;
  const headers: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let res: Response;
  try {
    res = await f(url, { headers, signal: opts.signal });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new GitHubError('network', 'Could not reach api.github.com. Check your connection and try again.');
  }
  if (res.ok) return res.json();
  const remaining = res.headers.get('x-ratelimit-remaining');
  if (res.status === 429 || (res.status === 403 && remaining === '0')) throw rateLimitError(res);
  let detail = '';
  try {
    detail = ((await res.json()) as { message?: string })?.message ?? '';
  } catch {
    /* ignore */
  }
  // x-ratelimit-* headers can be hidden by CORS/proxies: fall back to GitHub's message text.
  if (res.status === 403 && /rate limit/i.test(detail)) throw rateLimitError(res);
  if (res.status === 404)
    throw new GitHubError('not-found', `Couldn't find ${ref.owner}/${ref.repo}. Check the spelling — private repos need a token with repo access.`);
  if (res.status === 401)
    throw new GitHubError('unauthorized', 'GitHub rejected the token. Fix or clear it in ⚙ and try again.');
  if (res.status === 409) throw new GitHubError('empty', `${ref.owner}/${ref.repo} is empty — nothing to build yet.`);
  throw new GitHubError('unknown', `GitHub answered ${res.status}${detail ? `: ${detail}` : ''}.`);
}

export async function fetchRepoTree(ref: RepoRef, opts: FetchOptions = {}): Promise<RepoTreeResult> {
  const base = `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const meta = (await call(base, opts, ref)) as {
    default_branch?: string; stargazers_count?: number; description?: string | null; name?: string; owner?: { login?: string };
  };
  const branch = meta.default_branch;
  if (!branch) throw new GitHubError('empty', `${ref.owner}/${ref.repo} has no default branch.`);
  const branchPath = branch.split('/').map(encodeURIComponent).join('/');
  const raw = (await call(`${base}/git/trees/${branchPath}?recursive=1`, opts, ref)) as RawTree;
  if (!raw || !Array.isArray(raw.tree)) throw new GitHubError('unknown', 'GitHub returned an unexpected tree response.');
  return {
    owner: meta.owner?.login ?? ref.owner,
    repo: meta.name ?? ref.repo,
    branch,
    stars: meta.stargazers_count,
    description: meta.description,
    raw,
  };
}

export function blobUrl(owner: string, repo: string, branch: string, path: string): string {
  const enc = (s: string) => s.split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${enc(owner)}/${enc(repo)}/blob/${enc(branch)}/${enc(path)}`;
}

export function treeUrl(owner: string, repo: string, branch: string, path: string): string {
  const enc = (s: string) => s.split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${enc(owner)}/${enc(repo)}/tree/${enc(branch)}${path ? '/' + enc(path) : ''}`;
}
