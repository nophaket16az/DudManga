interface ChapterCacheOptions {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
}

export interface ChapterCache<T> {
  load: (url: string) => Promise<T>;
  peek: (url: string) => T | null;
}

export function createChapterCache<T>(
  fetcher: (url: string) => Promise<T>,
  { ttlMs = 10 * 60 * 1000, maxEntries = 8, now = Date.now }: ChapterCacheOptions = {}
): ChapterCache<T> {
  const entries = new Map<string, { value: T; at: number }>();
  const inFlight = new Map<string, Promise<T>>();

  const peek = (url: string): T | null => {
    const entry = entries.get(url);
    if (!entry) return null;
    if (now() - entry.at > ttlMs) {
      entries.delete(url);
      return null;
    }
    return entry.value;
  };

  const load = (url: string): Promise<T> => {
    const cached = peek(url);
    if (cached !== null) return Promise.resolve(cached);
    const pending = inFlight.get(url);
    if (pending) return pending;

    const request = fetcher(url)
      .then((value) => {
        entries.delete(url);
        entries.set(url, { value, at: now() });
        while (entries.size > maxEntries) {
          entries.delete(entries.keys().next().value as string);
        }
        return value;
      })
      .finally(() => inFlight.delete(url));
    inFlight.set(url, request);
    return request;
  };

  return { load, peek };
}
