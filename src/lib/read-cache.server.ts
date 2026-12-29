import "server-only";

const TTL_MS = 5 * 60_000;

const store = new Map<string, { expires: number; value: Promise<unknown> }>();

/** Short per-process cache for expensive reads. Cleared on every save. */
export function cachedRead<T>(key: string, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.expires > now) return hit.value as Promise<T>;

  const value = load().catch((error) => {
    if (store.get(key)?.value === value) store.delete(key);
    throw error;
  });
  store.set(key, { expires: now + TTL_MS, value });
  return value;
}

export function invalidateReadCache(): void {
  store.clear();
}
