/** localStorage helpers that never throw (private mode, quota, disabled storage). */

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const RECENT_KEY = 'repo-metropolis:recent';
const TOKEN_KEY = 'repo-metropolis:token';
export const MAX_RECENT = 5;

function defaultStore(): KV | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function getRecent(store: KV | null = defaultStore()): string[] {
  try {
    const v = JSON.parse(store?.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

/** Most recent first, de-duplicated case-insensitively, capped at 5. */
export function pushRecent(name: string, store: KV | null = defaultStore()): string[] {
  const next = [name, ...getRecent(store).filter((r) => r.toLowerCase() !== name.toLowerCase())].slice(0, MAX_RECENT);
  try {
    store?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: keep in-memory result */
  }
  return next;
}

export function getToken(store: KV | null = defaultStore()): string {
  try {
    return store?.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setToken(token: string, store: KV | null = defaultStore()): void {
  try {
    if (token) store?.setItem(TOKEN_KEY, token);
    else store?.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}
