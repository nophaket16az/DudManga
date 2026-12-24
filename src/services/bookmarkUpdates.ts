import { buildCanonicalSeriesKey, normalizeChapterNumber } from './seriesMatcher';
import type { BookmarkItem, ChapterSummary, LinkedSeriesRef, MangaCardItem } from './types';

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

const UNIT_MS: Record<string, number> = {
  วินาที: 1000,
  นาที: 60 * 1000,
  ชั่วโมง: 60 * 60 * 1000,
  วัน: DAY_MS,
  สัปดาห์: 7 * DAY_MS,
  เดือน: 30 * DAY_MS,
  ปี: 365 * DAY_MS,
};

const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** Reads "ธันวาคม 23, 2026", "2026-12-23", "23/12/2026", "วันนี้", "3 วัน" and "7 นาที ago". */
export function parseChapterDate(text: string, now = Date.now()): number | undefined {
  const relative = text.trim().match(/^(\d+)\s*(วินาที|นาที|ชั่วโมง|วัน|สัปดาห์|เดือน|ปี)/);
  if (relative) return startOfDay(now - Number(relative[1]) * UNIT_MS[relative[2]]);
  if (/^วันนี้/.test(text.trim())) return startOfDay(now);
  if (/^เมื่อวาน/.test(text.trim())) return startOfDay(now - DAY_MS);
  const dayFirst = text.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dayFirst) {
    return new Date(Number(dayFirst[3]), Number(dayFirst[2]) - 1, Number(dayFirst[1])).getTime();
  }
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])).getTime();
  const thai = text.trim().match(/^(\S+)\s+(\d{1,2}),\s*(\d{4})$/);
  const month = thai ? THAI_MONTHS.indexOf(thai[1]) : -1;
  if (!thai || month === -1) return undefined;
  return new Date(Number(thai[3]), month, Number(thai[2])).getTime();
}

const chapterNumber = (label?: string) => Number(normalizeChapterNumber(label) || -1);

/**
 * The highest chapter number, dated by the first site that had it. Some sites list the oldest
 * chapter first, and slower sites add old chapters late, so neither order nor newest date will do.
 */
export function findLatestChapter(chapters: ChapterSummary[], now = Date.now()): LatestChapter {
  let highest = -1;
  let latestChapter: string | undefined;
  let latestChapterAt: number | undefined;
  for (const chapter of chapters) {
    const number = normalizeChapterNumber(chapter.number, chapter.title);
    if (!number || Number(number) < highest) continue;
    if (Number(number) > highest) {
      highest = Number(number);
      latestChapter = `ตอนที่ ${number}`;
      latestChapterAt = undefined;
    }
    const at = parseChapterDate(chapter.date, now);
    if (at !== undefined && at < (latestChapterAt ?? Infinity)) latestChapterAt = at;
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

/** The furthest chapter read of each title, from the saved "title::chapter" keys. */
export function highestReadBySeries(readKeys: ReadonlySet<string>): Map<string, number> {
  const highest = new Map<string, number>();
  for (const key of readKeys) {
    const split = key.lastIndexOf('::');
    const number = Number(key.slice(split + 2));
    const series = key.slice(0, split);
    if (split > 0 && number > (highest.get(series) ?? -1)) highest.set(series, number);
  }
  return highest;
}

export function hasUnreadChapter(
  bookmark: BookmarkItem,
  highestRead: ReadonlyMap<string, number>
): boolean {
  const read = highestRead.get((bookmark.canonicalKey ?? '').trim().toLowerCase()) ?? -1;
  return chapterNumber(bookmark.latestChapter) > read;
}

/** Not the opposite of hasUnreadChapter: neither is true while the newest chapter is unknown. */
export function isCaughtUp(
  bookmark: BookmarkItem,
  highestRead: ReadonlyMap<string, number>
): boolean {
  return chapterNumber(bookmark.latestChapter) >= 0 && !hasUnreadChapter(bookmark, highestRead);
}

/** Marks the cards whose newest chapter has been read. All others stay the same objects. */
export function markReadCards(
  cards: MangaCardItem[],
  highestRead: ReadonlyMap<string, number>
): MangaCardItem[] {
  if (highestRead.size === 0) return cards;
  return cards.map((card) => {
    const key = (card.canonicalKey || buildCanonicalSeriesKey(card.title)).trim().toLowerCase();
    const read = highestRead.get(key);
    const newest = normalizeChapterNumber(undefined, card.chapterLabel);
    return read !== undefined && newest && Number(newest) <= read ? { ...card, isRead: true } : card;
  });
}

/** The same title can be weeks ahead on another site, so every linked site counts. */
export function chapterPagesFor(bookmark: BookmarkItem, savedLinks: LinkedSeriesRef[]): string[] {
  const links = [...(bookmark.linkedSources ?? []), ...savedLinks];
  return [...new Set([bookmark.seriesUrl, ...links.map((l) => l.seriesUrl)])];
}

/** What a check adds to what is already known about a bookmark. */
function newerThanKnown(found: LatestChapter, known: BookmarkItem, now: number): LatestChapter {
  const foundNumber = chapterNumber(found.latestChapter);
  const knownNumber = chapterNumber(known.latestChapter);
  // The site that was ahead last time may be the one that did not answer now.
  if (foundNumber < knownNumber) return {};
  // Sites round old dates ("1 สัปดาห์"), so reading the same chapter again would move it forward.
  if (foundNumber === knownNumber) return known.latestChapterAt === undefined ? found : {};
  if (known.latestChapter && found.latestChapterAt === undefined) {
    return { ...found, latestChapterAt: startOfDay(now) };
  }
  return found;
}

/**
 * Looks up the newest chapter of each bookmark. Returns only what was learned, keyed by series URL;
 * a bookmark that fails is simply checked again next time. With `stopAfterMs` it returns what it has
 * by then; the longest unchecked go first, so the rest get their turn in the next checks.
 */
export async function checkBookmarksForUpdates(
  bookmarks: BookmarkItem[],
  loadChapters: (bookmark: BookmarkItem) => Promise<ChapterSummary[]>,
  {
    now = Date.now(),
    force = false,
    stopAfterMs,
  }: { now?: number; force?: boolean; stopAfterMs?: number } = {}
): Promise<Map<string, BookmarkUpdate>> {
  const updates = new Map<string, BookmarkUpdate>();
  const queue = bookmarks
    .filter((b) => force || now - (b.checkedAt ?? 0) > RECHECK_AFTER_MS)
    .sort((a, b) => (a.checkedAt ?? 0) - (b.checkedAt ?? 0));
  let stopped = false;
  const worker = async () => {
    for (let next = queue.shift(); next && !stopped; next = queue.shift()) {
      try {
        const found = findLatestChapter(await loadChapters(next), now);
        updates.set(next.seriesUrl, { ...newerThanKnown(found, next, now), checkedAt: now });
      } catch {
        // Keep the last known chapter.
      }
    }
  };
  const finished = Promise.all(Array.from({ length: PARALLEL_CHECKS }, worker));
  if (stopAfterMs === undefined) {
    await finished;
  } else {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeUp = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, stopAfterMs);
    });
    await Promise.race([finished, timeUp]);
    clearTimeout(timer);
    stopped = true;
  }
  return new Map(updates);
}

/** The sites only give a day, not a time. */
export function formatDay(at: number, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - at) / DAY_MS);
  if (days <= 0) return 'วันนี้';
  if (days === 1) return 'เมื่อวาน';
  if (days < 30) return `${days} วันก่อน`;
  if (days < 365) return `${Math.floor(days / 30)} เดือนก่อน`;
  return `${Math.floor(days / 365)} ปีก่อน`;
}
