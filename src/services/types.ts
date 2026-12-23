export interface RecentChapterRef {
  chapterLabel: string;
  url: string;
}

export interface MangaCardItem {
  id: string;
  title: string;
  url: string;
  coverUrl: string;
  type: string;
  chapterLabel: string;
  rating?: string;
  isChapterLink: boolean;
  extraChaptersCount?: number;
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
  seriesUrl: string;
  title: string;
  altTitles: string;
  coverUrl: string;
  rating: string;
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
  chapterUrl: string;
  title: string;
  chapterLabel: string;
  seriesUrl: string | null;
  seriesTitle: string;
  prevUrl: string | null;
  nextUrl: string | null;
  images: string[];
  sources: ChapterSource[];
}

export interface BookmarkItem {
  seriesUrl: string;
  title: string;
  coverUrl: string;
  type: string;
  addedAt: number;
}

export interface HistoryItem {
  seriesKey: string;
  seriesUrl: string | null;
  seriesTitle: string;
  chapterUrl: string;
  chapterLabel: string;
  coverUrl: string;
  readAt: number;
}
