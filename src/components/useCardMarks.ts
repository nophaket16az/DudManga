import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  highestReadBySeries,
  markBookmarkedCards,
  markReadCards,
} from '../services/bookmarkUpdates';
import { getBookmarks, getReadChapterKeys } from '../services/storage';
import type { BookmarkItem, MangaCardItem } from '../services/types';

/**
 * Greys out the cards that have been read and labels the bookmarked ones, and looks again when the
 * reader returns to the screen.
 */
export function useCardMarks(items: MangaCardItem[]): MangaCardItem[] {
  const [highestRead, setHighestRead] = useState<ReadonlyMap<string, number>>(new Map());
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void Promise.all([getReadChapterKeys(), getBookmarks()]).then(([keys, saved]) => {
        if (!active) return;
        setHighestRead(highestReadBySeries(keys));
        setBookmarks(saved);
      });
      return () => {
        active = false;
      };
    }, [])
  );

  return useMemo(
    () => markBookmarkedCards(markReadCards(items, highestRead), bookmarks),
    [items, highestRead, bookmarks]
  );
}
