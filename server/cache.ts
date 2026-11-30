/**
 * Tiny TTL memo cache for read-heavy aggregates.
 *
 * Air-quality data only changes when the ETL runs, so a short TTL removes
 * repeated SQL work while the map is panned, filtered or compared.
 * `invalidateCache()` is called at the end of every ingest.
 */
const store = new Map<string, { at: number; value: unknown }>();

export function cached<T>(key: string, ttlMs: number, fn: () => T): T {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = fn();
  store.set(key, { at: Date.now(), value });
  return value;
}

export function invalidateCache() {
  store.clear();
}
