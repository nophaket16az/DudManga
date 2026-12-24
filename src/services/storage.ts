import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeUrl } from './parser';
import { buildCanonicalSeriesKey } from './seriesMatcher';
import type { BookmarkUpdate } from './bookmarkUpdates';
import { readMergedSources, SOURCES, type SourceFilter, type SourceId } from './sources';
import type {
  BookmarkItem,
  HistoryItem,
  LinkedSeriesRecord,
  LinkedSeriesRef,
} from './types';

const KEYS = {
  bookmarks: '@gomanga/bookmarks',
  history: '@gomanga/history',
  readChapters: '@gomanga/read_chapters',
  readChapterKeys: '@gomanga/read_chapter_keys',
  linkedSeries: '@gomanga/linked_series',
  recentSearches: '@gomanga/recent_searches',
  homeSource: '@gomanga/home_source',
  mergedSources: '@gomanga/merged_sources',
} as const;

const MAX_HISTORY = 100;
const MAX_READ_CHAPTERS = 2000;
const MAX_LINKED_SERIES = 300;
const MAX_RECENT_SEARCHES = 12;

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export { normalizeUrl };

export function makeReadChapterKey(canonicalSeriesKey?: string, chapterNum?: string): string {
  const s = (canonicalSeriesKey ?? '').trim().toLowerCase();
  const c = (chapterNum ?? '').trim().toLowerCase();
  if (!s || !c) return '';
  return `${s}::${c}`;
}

export function isChapterMarkedRead(
  readUrls: Set<string>,
  readKeys: Set<string>,
  chapterUrls: string[],
  canonicalSeriesKey?: string,
  chapterNum?: string
): boolean {
  for (const url of chapterUrls) {
    if (readUrls.has(normalizeUrl(url))) return true;
  }
  const key = makeReadChapterKey(canonicalSeriesKey, chapterNum);
  return key ? readKeys.has(key) : false;
}

function getSeriesIdentityKey(
  canonicalKey?: string,
  seriesUrl?: string | null,
  title?: string
): string {
  if (canonicalKey) return canonicalKey;
  if (title) {
    const built = buildCanonicalSeriesKey(title);
    if (built) return built;
  }
  return normalizeUrl(seriesUrl ?? '');
}

export async function getBookmarks(): Promise<BookmarkItem[]> {
  const items = await readJson<BookmarkItem[]>(KEYS.bookmarks, []);
  return Array.isArray(items) ? items : [];
}

export async function isBookmarked(
  seriesUrl: string,
  canonicalKey?: string,
  title?: string
): Promise<boolean> {
  if (!seriesUrl && !canonicalKey) return false;
  const targetKey = getSeriesIdentityKey(canonicalKey, seriesUrl, title);
  const targetUrl = normalizeUrl(seriesUrl);
  const list = await getBookmarks();
  return list.some((b) => {
    const bKey = getSeriesIdentityKey(b.canonicalKey, b.seriesUrl, b.title);
    return (targetKey && bKey === targetKey) || (targetUrl && normalizeUrl(b.seriesUrl) === targetUrl);
  });
}

export async function toggleBookmark(
  item: Omit<BookmarkItem, 'addedAt'>
): Promise<boolean> {
  const targetKey = getSeriesIdentityKey(item.canonicalKey, item.seriesUrl, item.title);
  const targetUrl = normalizeUrl(item.seriesUrl);
  const list = await getBookmarks();
  const idx = list.findIndex((b) => {
    const bKey = getSeriesIdentityKey(b.canonicalKey, b.seriesUrl, b.title);
    return (targetKey && bKey === targetKey) || (targetUrl && normalizeUrl(b.seriesUrl) === targetUrl);
  });
  if (idx !== -1) {
    list.splice(idx, 1);
    await writeJson(KEYS.bookmarks, list);
    return false;
  }
  const next: BookmarkItem[] = [
    { ...item, canonicalKey: targetKey || undefined, addedAt: Date.now() },
    ...list,
  ];
  await writeJson(KEYS.bookmarks, next);
  return true;
}

/** Reads the list again first, so bookmarks added or removed during a check are kept that way. */
export async function saveBookmarkUpdates(
  updates: ReadonlyMap<string, BookmarkUpdate>
): Promise<BookmarkItem[]> {
  const list = (await getBookmarks()).map((b) => ({ ...b, ...updates.get(b.seriesUrl) }));
  if (updates.size > 0) await writeJson(KEYS.bookmarks, list);
  return list;
}

export async function getHomeSource(): Promise<SourceFilter> {
  const saved = await readJson<string>(KEYS.homeSource, '');
  if (saved === 'all') return 'all';
  return (SOURCES.find((s) => s.id === saved) ?? SOURCES[0]).id;
}

export async function saveHomeSource(source: SourceFilter): Promise<void> {
  await writeJson(KEYS.homeSource, source);
}

export async function getMergedSources(): Promise<SourceId[]> {
  return readMergedSources(await readJson<unknown>(KEYS.mergedSources, null));
}

export async function saveMergedSources(sources: SourceId[]): Promise<void> {
  await writeJson(KEYS.mergedSources, sources);
}

export async function getHistory(): Promise<HistoryItem[]> {
  const items = await readJson<HistoryItem[]>(KEYS.history, []);
  return Array.isArray(items) ? items : [];
}

export async function getReadChapters(): Promise<Set<string>> {
  const items = await readJson<string[]>(KEYS.readChapters, []);
  if (!Array.isArray(items)) return new Set();
  return new Set(items.map((u) => normalizeUrl(u)).filter(Boolean));
}

export async function getReadChapterKeys(): Promise<Set<string>> {
  const items = await readJson<string[]>(KEYS.readChapterKeys, []);
  if (!Array.isArray(items)) return new Set();
  return new Set(items.map((k) => k.trim().toLowerCase()).filter(Boolean));
}

export async function markChapterRead(
  chapterUrl: string,
  canonicalSeriesKey?: string,
  chapterNum?: string
): Promise<void> {
  const norm = normalizeUrl(chapterUrl);
  if (norm) {
    const current = await readJson<string[]>(KEYS.readChapters, []);
    const filtered = (Array.isArray(current) ? current : []).filter(
      (u) => normalizeUrl(u) !== norm
    );
    await writeJson(KEYS.readChapters, [norm, ...filtered].slice(0, MAX_READ_CHAPTERS));
  }

  const readKey = makeReadChapterKey(canonicalSeriesKey, chapterNum);
  if (readKey) {
    const currentKeys = await readJson<string[]>(KEYS.readChapterKeys, []);
    const filteredKeys = (Array.isArray(currentKeys) ? currentKeys : []).filter(
      (k) => k.toLowerCase() !== readKey
    );
    await writeJson(
      KEYS.readChapterKeys,
      [readKey, ...filteredKeys].slice(0, MAX_READ_CHAPTERS)
    );
  }
}

export async function recordHistory(
  item: Omit<HistoryItem, 'readAt'>
): Promise<void> {
  const history = await getHistory();
  const targetKey = getSeriesIdentityKey(
    item.canonicalKey,
    item.seriesUrl,
    item.seriesTitle
  );

  const existing = history.find(
    (h) =>
      getSeriesIdentityKey(h.canonicalKey, h.seriesUrl, h.seriesTitle) === targetKey ||
      h.seriesKey === targetKey
  );
  const filtered = history.filter(
    (h) =>
      getSeriesIdentityKey(h.canonicalKey, h.seriesUrl, h.seriesTitle) !== targetKey &&
      h.seriesKey !== targetKey
  );

  let coverUrl = item.coverUrl || existing?.coverUrl || '';
  if (!coverUrl && (item.seriesUrl || targetKey)) {
    const bookmarks = await getBookmarks();
    const bm = bookmarks.find(
      (b) =>
        getSeriesIdentityKey(b.canonicalKey, b.seriesUrl, b.title) === targetKey ||
        (item.seriesUrl && normalizeUrl(b.seriesUrl) === normalizeUrl(item.seriesUrl))
    );
    if (bm?.coverUrl) coverUrl = bm.coverUrl;
  }

  const nextEntry: HistoryItem = {
    ...item,
    seriesKey: targetKey,
    canonicalKey: targetKey || undefined,
    coverUrl,
    linkedSources: item.linkedSources ?? existing?.linkedSources,
    readAt: Date.now(),
  };

  await writeJson(KEYS.history, [nextEntry, ...filtered].slice(0, MAX_HISTORY));
  await markChapterRead(item.chapterUrl, targetKey, item.chapterNum);
}

export async function clearHistory(): Promise<void> {
  await writeJson(KEYS.history, []);
}

export async function getAllLinkedSeries(): Promise<Record<string, LinkedSeriesRecord>> {
  return (await readJson<Record<string, LinkedSeriesRecord>>(KEYS.linkedSeries, {})) ?? {};
}

export async function getLinkedSeries(canonicalKey: string): Promise<LinkedSeriesRef[]> {
  if (!canonicalKey) return [];
  return (await getAllLinkedSeries())[canonicalKey]?.links ?? [];
}

export async function saveLinkedSeries(
  canonicalKey: string,
  displayTitle: string,
  links: LinkedSeriesRef[]
): Promise<void> {
  if (!canonicalKey || links.length === 0) return;
  const all = await readJson<Record<string, LinkedSeriesRecord>>(KEYS.linkedSeries, {});
  const next: Record<string, LinkedSeriesRecord> = {
    ...all,
    [canonicalKey]: {
      canonicalKey,
      displayTitle,
      links,
      updatedAt: Date.now(),
    },
  };
  const keys = Object.keys(next);
  if (keys.length > MAX_LINKED_SERIES) {
    keys
      .sort((a, b) => (next[b]?.updatedAt ?? 0) - (next[a]?.updatedAt ?? 0))
      .slice(MAX_LINKED_SERIES)
      .forEach((k) => delete next[k]);
  }
  await writeJson(KEYS.linkedSeries, next);
}

export async function addManualLinkToSeries(
  canonicalKey: string,
  displayTitle: string,
  link: LinkedSeriesRef
): Promise<LinkedSeriesRef[]> {
  const existing = await getLinkedSeries(canonicalKey);
  const filtered = existing.filter((l) => l.sourceId !== link.sourceId);
  const next = [...filtered, link];
  await saveLinkedSeries(canonicalKey, displayTitle, next);
  return next;
}

export async function removeLinkFromSeries(
  canonicalKey: string,
  sourceId: SourceId
): Promise<LinkedSeriesRef[]> {
  const all = await readJson<Record<string, LinkedSeriesRecord>>(KEYS.linkedSeries, {});
  const record = all?.[canonicalKey];
  if (!record) return [];
  const nextLinks = record.links.filter((l) => l.sourceId !== sourceId);
  all[canonicalKey] = {
    ...record,
    links: nextLinks,
    updatedAt: Date.now(),
  };
  await writeJson(KEYS.linkedSeries, all);
  return nextLinks;
}

export async function getRecentSearches(): Promise<string[]> {
  const items = await readJson<string[]>(KEYS.recentSearches, []);
  return Array.isArray(items) ? items : [];
}

export async function addRecentSearch(query: string): Promise<string[]> {
  const trimmed = query.trim();
  if (!trimmed) return getRecentSearches();
  const current = await getRecentSearches();
  const lower = trimmed.toLowerCase();
  const next = [
    trimmed,
    ...current.filter((q) => q.trim().toLowerCase() !== lower),
  ].slice(0, MAX_RECENT_SEARCHES);
  await writeJson(KEYS.recentSearches, next);
  return next;
}

export async function clearRecentSearches(): Promise<void> {
  await writeJson(KEYS.recentSearches, []);
}
