import AsyncStorage from '@react-native-async-storage/async-storage';
import { normalizeUrl } from './parser';
import type { BookmarkItem, HistoryItem } from './types';

const KEYS = {
  bookmarks: '@gomanga/bookmarks',
  history: '@gomanga/history',
  readChapters: '@gomanga/read_chapters',
  recentSearches: '@gomanga/recent_searches',
} as const;

const MAX_HISTORY = 100;
const MAX_READ_CHAPTERS = 1500;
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

export async function getBookmarks(): Promise<BookmarkItem[]> {
  const items = await readJson<BookmarkItem[]>(KEYS.bookmarks, []);
  return Array.isArray(items) ? items : [];
}

export async function isBookmarked(seriesUrl: string): Promise<boolean> {
  if (!seriesUrl) return false;
  const target = normalizeUrl(seriesUrl);
  const list = await getBookmarks();
  return list.some((b) => normalizeUrl(b.seriesUrl) === target);
}

export async function toggleBookmark(
  item: Omit<BookmarkItem, 'addedAt'>
): Promise<boolean> {
  const target = normalizeUrl(item.seriesUrl);
  const list = await getBookmarks();
  const idx = list.findIndex((b) => normalizeUrl(b.seriesUrl) === target);
  if (idx !== -1) {
    list.splice(idx, 1);
    await writeJson(KEYS.bookmarks, list);
    return false;
  }
  const next: BookmarkItem[] = [
    { ...item, addedAt: Date.now() },
    ...list,
  ];
  await writeJson(KEYS.bookmarks, next);
  return true;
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

export async function markChapterRead(chapterUrl: string): Promise<void> {
  const norm = normalizeUrl(chapterUrl);
  if (!norm) return;
  const current = await readJson<string[]>(KEYS.readChapters, []);
  const filtered = (Array.isArray(current) ? current : []).filter(
    (u) => normalizeUrl(u) !== norm
  );
  const next = [norm, ...filtered].slice(0, MAX_READ_CHAPTERS);
  await writeJson(KEYS.readChapters, next);
}

export async function recordHistory(
  item: Omit<HistoryItem, 'readAt'>
): Promise<void> {
  const history = await getHistory();
  const targetKey = item.seriesUrl
    ? normalizeUrl(item.seriesUrl)
    : item.seriesTitle.trim().toLowerCase();

  const existing = history.find((h) => h.seriesKey === targetKey);
  const filtered = history.filter((h) => h.seriesKey !== targetKey);

  let coverUrl = item.coverUrl || existing?.coverUrl || '';
  if (!coverUrl && item.seriesUrl) {
    const bookmarks = await getBookmarks();
    const bm = bookmarks.find(
      (b) => normalizeUrl(b.seriesUrl) === normalizeUrl(item.seriesUrl!)
    );
    if (bm?.coverUrl) coverUrl = bm.coverUrl;
  }

  const nextEntry: HistoryItem = {
    ...item,
    seriesKey: targetKey,
    coverUrl,
    readAt: Date.now(),
  };

  await writeJson(KEYS.history, [nextEntry, ...filtered].slice(0, MAX_HISTORY));
  await markChapterRead(item.chapterUrl);
}

export async function clearHistory(): Promise<void> {
  await writeJson(KEYS.history, []);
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
