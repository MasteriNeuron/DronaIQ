import "server-only";

/**
 * A small in-process cache for public school-site data. Every visit used to make four rounds of database queries one after
 * another (about a second); the published content changes rarely, so each answer is kept for a minute per school.
 * Concurrent requests for the same key share one query. Call forgetSite(tenantId) after saving a school's site content.
 */
const TTL_MS = 60_000;
const MAX_ENTRIES = 2_000;

interface Entry { at: number; value: Promise<unknown> }
const store = new Map<string, Entry>();

export async function memo<T>(key: string, load: () => Promise<T>, ttlMs = TTL_MS): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && now - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = load();
  store.set(key, { at: now, value });
  // A failed load is not kept: the next visit tries again.
  value.catch(() => { if (store.get(key)?.value === value) store.delete(key); });
  if (store.size > MAX_ENTRIES) {
    for (const [k, e] of store) { if (now - e.at >= ttlMs) store.delete(k); }
    while (store.size > MAX_ENTRIES) { const first = store.keys().next().value; if (first === undefined) break; store.delete(first); }
  }
  return value;
}

/** Drop everything cached for one school (keys contain its tenant id or slug). */
export function forgetSite(...ids: string[]): void {
  for (const k of store.keys()) if (ids.some((id) => id && k.includes(id))) store.delete(k);
}
