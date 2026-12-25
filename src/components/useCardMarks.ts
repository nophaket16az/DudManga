import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  highestReadBySeries,
  markBookmarkedCards,
  markReadCards,
} from '../services/bookmarkUpdates';
import { withoutHiddenCards } from '../services/hiddenTitles';
import { getBookmarks, getReadChapterKeys } from '../services/storage';
import type { BookmarkItem, MangaCardItem } from '../services/types';
import { confirmHideTitle, useHiddenTitles } from './useHiddenTitles';

/** For a long press on a card. */
export function hideCard(item: MangaCardItem): void {
  confirmHideTitle({ ...item, seriesUrl: item.url });
}

/**
 * Leaves out the hidden titles, greys out the cards that have been read and labels the bookmarked
 * ones. Looks again when the reader returns to the screen.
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

  const hidden = useHiddenTitles();
  const shown = useMemo(() => withoutHiddenCards(items, hidden), [items, hidden]);

  return useMemo(
    () => markBookmarkedCards(markReadCards(shown, highestRead), bookmarks),
    [shown, highestRead, bookmarks]
  );
}
