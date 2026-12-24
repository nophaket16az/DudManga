import { normalizeChapterNumber } from './seriesMatcher';
import type { BookmarkItem, ChapterSummary, LinkedSeriesRef } from './types';

export type BookmarkSort = 'updated' | 'added';

export type LatestChapter = Pick<BookmarkItem, 'latestChapter' | 'latestChapterAt'>;
export type BookmarkUpdate = LatestChapter & { checkedAt: number };

const RECHECK_AFTER_MS = 30 * 60 * 1000;
const PARALLEL_CHECKS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

/** Reads "ธันวาคม 23, 2026" and "2026-12-23". */
export function parseChapterDate(text: string): number | undefined {
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])).getTime();
  const thai = text.trim().match(/^(\S+)\s+(\d{1,2}),\s*(\d{4})$/);
  const month = thai ? THAI_MONTHS.indexOf(thai[1]) : -1;
  if (!thai || month === -1) return undefined;
  return new Date(Number(thai[3]), month, Number(thai[2])).getTime();
}

/** Some sites list the oldest chapter first, so the order of the list says nothing. */
export function findLatestChapter(chapters: ChapterSummary[]): LatestChapter {
  let highest = -1;
  let latestChapter: string | undefined;
  let latestChapterAt: number | undefined;
  for (const chapter of chapters) {
    const number = normalizeChapterNumber(chapter.number, chapter.title);
    if (number && Number(number) > highest) {
      highest = Number(number);
      latestChapter = `ตอนที่ ${number}`;
    }
    const at = parseChapterDate(chapter.date);
    if (at !== undefined && at > (latestChapterAt ?? 0)) latestChapterAt = at;
  }
  return {
    ...(latestChapter ? { latestChapter } : {}),
    ...(latestChapterAt !== undefined ? { latestChapterAt } : {}),
  };
}

export function sortBookmarks(bookmarks: BookmarkItem[], sort: BookmarkSort): BookmarkItem[] {
  return [...bookmarks].sort(
    (a, b) =>
      (sort === 'updated' ? (b.latestChapterAt ?? 0) - (a.latestChapterAt ?? 0) : 0) ||
      b.addedAt - a.addedAt
  );
}

/** The same title can be weeks ahead on another site, so every linked site counts. */
export function chapterPagesFor(bookmark: BookmarkItem, savedLinks: LinkedSeriesRef[]): string[] {
  const links = [...(bookmark.linkedSources ?? []), ...savedLinks];
  return [...new Set([bookmark.seriesUrl, ...links.map((l) => l.seriesUrl)])];
}

/**
 * Looks up the newest chapter of each bookmark. Returns only what was learned, keyed by series URL;
 * a bookmark that fails is simply checked again next time.
 */
export async function checkBookmarksForUpdates(
  bookmarks: BookmarkItem[],
  loadChapters: (bookmark: BookmarkItem) => Promise<ChapterSummary[]>,
  { now = Date.now(), force = false }: { now?: number; force?: boolean } = {}
): Promise<Map<string, BookmarkUpdate>> {
  const updates = new Map<string, BookmarkUpdate>();
  const queue = bookmarks.filter((b) => force || now - (b.checkedAt ?? 0) > RECHECK_AFTER_MS);
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        const latest = findLatestChapter(await loadChapters(next));
        // The site that was ahead last time may be the one that did not answer now.
        const isOlder = (latest.latestChapterAt ?? 0) < (next.latestChapterAt ?? 0);
        updates.set(next.seriesUrl, { ...(isOlder ? {} : latest), checkedAt: now });
      } catch {
        // Keep the last known chapter.
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_CHECKS }, worker));
  return updates;
}

/** The sites only give a day, not a time. */
export function formatDay(at: number, now = Date.now()): string {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - at) / DAY_MS);
  if (days <= 0) return 'วันนี้';
  if (days === 1) return 'เมื่อวาน';
  if (days < 30) return `${days} วันก่อน`;
  if (days < 365) return `${Math.floor(days / 30)} เดือนก่อน`;
  return `${Math.floor(days / 365)} ปีก่อน`;
}
