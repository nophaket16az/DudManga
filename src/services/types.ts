import type { SourceId } from './sources';

export interface LinkedSeriesRef {
  sourceId: SourceId;
  seriesUrl: string;
  title: string;
  latestChapter?: string;
  coverUrl?: string;
}

export interface RecentChapterRef {
  chapterLabel: string;
  url: string;
}

export interface MangaCardItem {
  id: string;
  sourceId: SourceId;
  title: string;
  url: string;
  coverUrl: string;
  type: string;
  chapterLabel: string;
  isChapterLink: boolean;
  canonicalKey?: string;
  linkedSources?: LinkedSeriesRef[];
  extraChaptersCount?: number;
  /** Shows the "ใหม่" badge: a bookmark with a chapter that has not been read yet. */
  hasUnread?: boolean;
  /** Greys the card out: the newest chapter it shows has been read. */
  isRead?: boolean;
  /** Shows the "บุ๊กมาร์กแล้ว" badge. Not set in the library, where every card is a bookmark. */
  isBookmarked?: boolean;
  recentChapters?: RecentChapterRef[];
}

export interface PaginatedCards {
  items: MangaCardItem[];
  page: number;
  hasNextPage: boolean;
  maxPage: number;
}

export interface ChapterSummary {
  number: string;
  title: string;
  url: string;
  date: string;
}

export interface MangaDetail {
  sourceId: SourceId;
  seriesUrl: string;
  title: string;
  altTitles: string;
  coverUrl: string;
  synopsis: string;
  status: string;
  type: string;
  released: string;
  author: string;
  artist: string;
  genres: string[];
  info: Record<string, string>;
  chapters: ChapterSummary[];
}

export interface ChapterSource {
  source: string;
  images: string[];
}

export interface ChapterData {
  sourceId: SourceId;
  chapterUrl: string;
  title: string;
  chapterLabel: string;
  chapterNum?: string;
  seriesUrl: string | null;
  seriesTitle: string;
  prevUrl: string | null;
  nextUrl: string | null;
  images: string[];
  sources: ChapterSource[];
}

export interface ChapterMirror {
  sourceId: SourceId;
  sourceName: string;
  url: string;
  title: string;
  date: string;
}

export interface SyncedChapter {
  key: string;
  numericOrder: number;
  label: string;
  date: string;
  mirrors: ChapterMirror[];
}

export interface LinkedSeriesRecord {
  canonicalKey: string;
  displayTitle: string;
  links: LinkedSeriesRef[];
  /** Pages the reader unlinked, so that they are not linked again automatically. */
  removedUrls?: string[];
  updatedAt: number;
}

export interface BookmarkItem {
  canonicalKey?: string;
  sourceId?: SourceId;
  seriesUrl: string;
  title: string;
  coverUrl: string;
  type: string;
  linkedSources?: LinkedSeriesRef[];
  addedAt: number;
  latestChapter?: string;
  /** Day the newest chapter came out. */
  latestChapterAt?: number;
  /** When the site was last asked for new chapters. */
  checkedAt?: number;
}

/** A title on the reader's blacklist. */
export interface HiddenTitle {
  canonicalKey?: string;
  seriesUrl: string;
  title: string;
  coverUrl: string;
  linkedSources?: LinkedSeriesRef[];
  hiddenAt: number;
}

export interface HistoryItem {
  seriesKey: string;
  canonicalKey?: string;
  sourceId?: SourceId;
  seriesUrl: string | null;
  seriesTitle: string;
  chapterUrl: string;
  chapterLabel: string;
  chapterNum?: string;
  coverUrl: string;
  linkedSources?: LinkedSeriesRef[];
  readAt: number;
}
