import { describe, expect, it } from 'vitest';
import { fetchRepoTree, parseRepoInput, blobUrl, GitHubError } from '../src/lib/github';
import { getRecent, pushRecent, getToken, setToken, type KV } from '../src/lib/storage';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

describe('parseRepoInput', () => {
  it.each([
    ['facebook/react', 'facebook', 'react'],
    ['  https://github.com/facebook/react/tree/main/packages ', 'facebook', 'react'],
    ['github.com/vitejs/vite.git', 'vitejs', 'vite'],
    ['#mrdoob/three.js', 'mrdoob', 'three.js'],
    ['git@github.com:owner/repo.git', 'owner', 'repo'],
  ])('%s', (input, owner, repo) => expect(parseRepoInput(input)).toEqual({ owner, repo }));
  it.each(['', 'react', 'a b/c', 'owner/../x', 'https://github.com/'])('rejects %j', (s) => expect(parseRepoInput(s)).toBeNull());
});

describe('fetchRepoTree', () => {
  it('makes exactly two calls: repo meta then recursive tree on the default branch', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return urls.length === 1
        ? json(200, { default_branch: 'canary', name: 'react', owner: { login: 'facebook' } })
        : json(200, { truncated: false, tree: [{ path: 'a.js', type: 'blob', size: 1 }] });
    }) as unknown as typeof fetch;
    const r = await fetchRepoTree({ owner: 'facebook', repo: 'react' }, { fetchImpl });
    expect(urls).toEqual([
      'https://api.github.com/repos/facebook/react',
      'https://api.github.com/repos/facebook/react/git/trees/canary?recursive=1',
    ]);
    expect(r.branch).toBe('canary');
    expect(r.raw.tree).toHaveLength(1);
  });

  it('friendly 404', async () => {
    const fetchImpl = (async () => json(404, { message: 'Not Found' })) as unknown as typeof fetch;
    await expect(fetchRepoTree({ owner: 'nope', repo: 'nada' }, { fetchImpl })).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('friendly rate limit with reset time', async () => {
    const reset = String(Math.floor(Date.now() / 1000) + 600);
    const fetchImpl = (async () =>
      json(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset })) as unknown as typeof fetch;
    const err = await fetchRepoTree({ owner: 'a', repo: 'b' }, { fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err.kind).toBe('rate-limit');
    expect(err.resetAt).toBeInstanceOf(Date);
    expect(err.message).toMatch(/token/);
  });

  it('network failure', async () => {
    const fetchImpl = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    await expect(fetchRepoTree({ owner: 'a', repo: 'b' }, { fetchImpl })).rejects.toMatchObject({ kind: 'network' });
  });

  it('sends the optional token', async () => {
    let auth: string | undefined;
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      auth = (init.headers as Record<string, string>).Authorization;
      return json(404, {});
    }) as unknown as typeof fetch;
    await fetchRepoTree({ owner: 'a', repo: 'b' }, { fetchImpl, token: 'abc' }).catch(() => {});
    expect(auth).toBe('Bearer abc');
  });

  it('blobUrl encodes path segments', () => {
    expect(blobUrl('o', 'r', 'main', 'a b/c#.ts')).toBe('https://github.com/o/r/blob/main/a%20b/c%23.ts');
  });
});

describe('storage', () => {
  const mem = (): KV => {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  };
  it('keeps the last 5 repos, newest first, de-duplicated', () => {
    const s = mem();
    for (const r of ['a/1', 'a/2', 'a/3', 'A/1', 'a/4', 'a/5', 'a/6']) pushRecent(r, s);
    expect(getRecent(s)).toEqual(['a/6', 'a/5', 'a/4', 'A/1', 'a/3']);
  });
  it('never throws when storage is broken', () => {
    const broken: KV = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('x'); } };
    expect(getRecent(broken)).toEqual([]);
    expect(pushRecent('x/y', broken)).toEqual(['x/y']);
    expect(getToken(broken)).toBe('');
    expect(() => setToken('t', broken)).not.toThrow();
    expect(getRecent(null)).toEqual([]);
  });
});
