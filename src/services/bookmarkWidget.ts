import {
  chapterNumber,
  formatDay,
  hasUnreadChapter,
  highestReadBySeries,
  sortBookmarks,
} from './bookmarkUpdates';
import type { BookmarkItem } from './types';

/** Must match `scheme` in app.json. */
const LINK_PREFIX = 'dudmanga://bookmark?url=';

export const WIDGET_PADDING = 12;
export const WIDGET_GAP = 10;
export const WIDGET_HEADER_HEIGHT = 24;
export const WIDGET_CAPTION_HEIGHT = 38;

// A cover narrower or a title shorter than this is hard to make out.
const MIN_COVER_WIDTH = 90;
const MIN_ROW_HEIGHT = 140;
const MAX_COVER_RATIO = 1.5;

export interface WidgetLayout {
  columns: number;
  rows: number;
  coverWidth: number;
  coverHeight: number;
  showHeader: boolean;
  usedWidth: number;
  usedHeight: number;
}

export interface WidgetEntry {
  title: string;
  coverUrl: string;
  chapter: string;
  day: string;
  isNew: boolean;
  /** Not the opposite of isNew: neither is set while the newest chapter is unknown. */
  isRead: boolean;
  link: string;
}

const fitting = (space: number, size: number) =>
  Math.max(1, Math.floor((space + WIDGET_GAP) / (size + WIDGET_GAP)));

/** How many titles fit in a widget of this size (dp), and how large their covers are. */
export function widgetLayout(width: number, height: number): WidgetLayout {
  const innerWidth = width - 2 * WIDGET_PADDING;
  const columns = fitting(innerWidth, MIN_COVER_WIDTH);
  const showHeader = columns > 1 && height >= MIN_ROW_HEIGHT + WIDGET_HEADER_HEIGHT;
  const innerHeight = height - 2 * WIDGET_PADDING - (showHeader ? WIDGET_HEADER_HEIGHT : 0);
  const rows = fitting(innerHeight, MIN_ROW_HEIGHT);

  const coverWidth = Math.floor((innerWidth - (columns - 1) * WIDGET_GAP) / columns);
  const rowHeight = Math.floor((innerHeight - (rows - 1) * WIDGET_GAP) / rows);
  const coverHeight = Math.min(
    rowHeight - WIDGET_CAPTION_HEIGHT,
    Math.floor(coverWidth * MAX_COVER_RATIO)
  );
  return {
    columns,
    rows,
    coverWidth,
    coverHeight,
    showHeader,
    usedWidth: 2 * WIDGET_PADDING + columns * coverWidth + (columns - 1) * WIDGET_GAP,
    usedHeight:
      height - innerHeight + rows * (coverHeight + WIDGET_CAPTION_HEIGHT) + (rows - 1) * WIDGET_GAP,
  };
}

export function widgetEntries(
  bookmarks: BookmarkItem[],
  readKeys: ReadonlySet<string>,
  count: number,
  now = Date.now()
): WidgetEntry[] {
  const highestRead = highestReadBySeries(readKeys);
  return sortBookmarks(bookmarks, 'updated')
    .slice(0, count)
    .map((b) => {
      const isNew = hasUnreadChapter(b, highestRead);
      return {
        title: b.title,
        coverUrl: b.coverUrl,
        chapter: b.latestChapter ?? '',
        day: b.latestChapterAt !== undefined ? formatDay(b.latestChapterAt, now) : '',
        isNew,
        isRead: !isNew && chapterNumber(b.latestChapter) >= 0,
        link: bookmarkLink(b.seriesUrl),
      };
    });
}

export function lastCheckedAt(bookmarks: BookmarkItem[]): number | undefined {
  const latest = Math.max(0, ...bookmarks.map((b) => b.checkedAt ?? 0));
  return latest || undefined;
}

export function bookmarkLink(seriesUrl: string): string {
  return LINK_PREFIX + encodeURIComponent(seriesUrl);
}

/** Any app or web page can open such a link, so it only leads to titles already bookmarked. */
export function findLinkedBookmark(
  link: string,
  bookmarks: BookmarkItem[]
): BookmarkItem | undefined {
  return bookmarks.find((b) => bookmarkLink(b.seriesUrl) === link);
}
