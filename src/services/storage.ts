import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeUrl } from './parser';
import { buildCanonicalSeriesKey } from './seriesMatcher';
import {
  findBookmarkIndex,
  trimReadKeys,
  unlinkFromBookmarks,
  type BookmarkQuery,
  type BookmarkUpdate,
} from './bookmarkUpdates';
import { readHiddenTitles } from './hiddenTitles';
import {
  ALL_SOURCE_IDS,
  homeSourceFor,
  readMergedSources,
  readSyncAll,
  syncSourcesFrom,
  visibleSourcesFrom,
  type SourceFilter,
  type SourceId,
} from './sources';
import type {
  BookmarkItem,
  HiddenTitle,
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
  hiddenSources: '@gomanga/hidden_sources',
  syncAllSources: '@gomanga/sync_hidden_sources',
  hiddenTitles: '@gomanga/hidden_titles',
  storyChecks: '@gomanga/story_checks',
} as const;

const MAX_HISTORY = 100;
const MAX_READ_CHAPTERS = 2000;
const MAX_LINKED_SERIES = 300;
const MAX_RECENT_SEARCHES = 12;
const MAX_STORY_CHECKS = 500;
/** A site can have had the wrong pages in a chapter. */
const CHECK_AGAIN_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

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

export async function isBookmarked(item: BookmarkQuery): Promise<boolean> {
  return findBookmarkIndex(await getBookmarks(), item) !== -1;
}

/** Returns whether the title is bookmarked afterwards. */
export async function toggleBookmark(
  item: Omit<BookmarkItem, 'addedAt'>
): Promise<boolean> {
  const targetKey = getSeriesIdentityKey(item.canonicalKey, item.seriesUrl, item.title);
  const list = await getBookmarks();
  const idx = findBookmarkIndex(list, item);
  if (idx !== -1) {
    list.splice(idx, 1);
    await writeJson(KEYS.bookmarks, list);
    // It can have been bookmarked on two sites.
    return findBookmarkIndex(list, item) !== -1;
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

/** The sites that the reader wants to see, everywhere in the app. */
export async function getVisibleSources(): Promise<SourceId[]> {
  return visibleSourcesFrom(await readJson<unknown>(KEYS.hiddenSources, null));
}

export async function saveVisibleSources(visible: readonly SourceId[]): Promise<void> {
  await writeJson(
    KEYS.hiddenSources,
    ALL_SOURCE_IDS.filter((id) => !visible.includes(id))
  );
}

/** Whether titles sync with every site, also with those that are not chosen. */
export async function getSyncAll(): Promise<boolean> {
  return readSyncAll(await readJson<unknown>(KEYS.syncAllSources, null));
}

export async function saveSyncAll(on: boolean): Promise<void> {
  await writeJson(KEYS.syncAllSources, on);
}

/** The sites to look for chapters on. `chosen` are the ones picked where the title was opened. */
export async function getSyncSources(chosen?: readonly SourceId[]): Promise<readonly SourceId[]> {
  const [visible, syncAll] = await Promise.all([getVisibleSources(), getSyncAll()]);
  return syncSourcesFrom(visible, syncAll, chosen);
}

export async function getHiddenTitles(): Promise<HiddenTitle[]> {
  return readHiddenTitles(await readJson<unknown>(KEYS.hiddenTitles, null));
}

export async function saveHiddenTitles(hidden: HiddenTitle[]): Promise<void> {
  await writeJson(KEYS.hiddenTitles, hidden);
}

export async function getHomeSource(visible: readonly SourceId[]): Promise<SourceFilter> {
  return homeSourceFor(await readJson<unknown>(KEYS.homeSource, ''), visible);
}

export async function saveHomeSource(source: SourceFilter): Promise<void> {
  await writeJson(KEYS.homeSource, source);
}

export async function getMergedSources(visible: readonly SourceId[]): Promise<SourceId[]> {
  return readMergedSources(await readJson<unknown>(KEYS.mergedSources, null), visible);
}

export async function saveMergedSources(sources: readonly SourceId[]): Promise<void> {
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
      trimReadKeys([readKey, ...filteredKeys], MAX_READ_CHAPTERS)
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

export async function getLinkedSeries(
  canonicalKey: string
): Promise<Pick<LinkedSeriesRecord, 'links' | 'removedUrls'>> {
  return (await getAllLinkedSeries())[canonicalKey] ?? { links: [] };
}

export async function saveLinkedSeries(
  canonicalKey: string,
  displayTitle: string,
  links: LinkedSeriesRef[],
  removedUrls?: string[]
): Promise<void> {
  if (!canonicalKey || links.length === 0) return;
  const all = await readJson<Record<string, LinkedSeriesRecord>>(KEYS.linkedSeries, {});
  const next: Record<string, LinkedSeriesRecord> = {
    ...all,
    [canonicalKey]: {
      canonicalKey,
      displayTitle,
      links,
      removedUrls,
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
  const { links, removedUrls } = await getLinkedSeries(canonicalKey);
  const next = [...links.filter((l) => l.sourceId !== link.sourceId), link];
  await saveLinkedSeries(
    canonicalKey,
    displayTitle,
    next,
    removedUrls?.filter((url) => url !== link.seriesUrl)
  );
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
  const removed = record.links.filter((l) => l.sourceId === sourceId).map((l) => l.seriesUrl);
  all[canonicalKey] = {
    ...record,
    links: nextLinks,
    removedUrls: [...new Set([...(record.removedUrls ?? []), ...removed])],
    updatedAt: Date.now(),
  };
  await writeJson(KEYS.linkedSeries, all);
  await writeJson(
    KEYS.bookmarks,
    unlinkFromBookmarks(await getBookmarks(), canonicalKey, removed)
  );
  return nextLinks;
}

interface StoryCheck {
  same: boolean;
  checkedAt: number;
}

/** Whether titles tell the same story, by `storyPairKey`. */
export async function getStoryChecks(): Promise<Map<string, boolean>> {
  const all = await readJson<Record<string, StoryCheck>>(KEYS.storyChecks, {});
  const oldest = Date.now() - CHECK_AGAIN_AFTER_MS;
  return new Map(
    Object.entries(all ?? {})
      .filter(([, check]) => check.same || check.checkedAt > oldest)
      .map(([pair, check]) => [pair, check.same])
  );
}

export async function saveStoryCheck(pair: string, same: boolean): Promise<void> {
  const all = (await readJson<Record<string, StoryCheck>>(KEYS.storyChecks, {})) ?? {};
  const newestFirst = Object.entries({ ...all, [pair]: { same, checkedAt: Date.now() } }).sort(
    ([, a], [, b]) => b.checkedAt - a.checkedAt
  );
  await writeJson(KEYS.storyChecks, Object.fromEntries(newestFirst.slice(0, MAX_STORY_CHECKS)));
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
