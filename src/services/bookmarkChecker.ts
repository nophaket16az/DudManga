import { chapterPagesFor, checkBookmarksForUpdates } from './bookmarkUpdates';
import { fetchChapterLists } from './gomanga';
import { getAllLinkedSeries, getVisibleSources, saveBookmarkUpdates } from './storage';
import type { BookmarkItem } from './types';

let running: Promise<BookmarkItem[] | null> | null = null;

/**
 * Asks the sites for new chapters and saves them. Returns the updated bookmarks, or null when
 * there was nothing to learn. The library and the widget can ask at the same moment; they share
 * one check.
 */
export function refreshBookmarks(
  bookmarks: BookmarkItem[],
  options: { force?: boolean; stopAfterMs?: number } = {}
): Promise<BookmarkItem[] | null> {
  if (running && !options.force) return running;
  const check = (async () => {
    const [linked, visible] = await Promise.all([getAllLinkedSeries(), getVisibleSources()]);
    const updates = await checkBookmarksForUpdates(
      bookmarks,
      (b) => {
        const record = linked[b.canonicalKey ?? ''];
        return fetchChapterLists(
          chapterPagesFor(b, record?.links ?? [], record?.removedUrls, visible)
        );
      },
      options
    );
    return updates.size > 0 ? saveBookmarkUpdates(updates) : null;
  })().finally(() => {
    if (running === check) running = null;
  });
  running = check;
  return check;
}
