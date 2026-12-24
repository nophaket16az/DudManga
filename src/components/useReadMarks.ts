import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { highestReadBySeries, markReadCards } from '../services/bookmarkUpdates';
import { getReadChapterKeys } from '../services/storage';
import type { MangaCardItem } from '../services/types';

/** Greys out the cards that have been read, and looks again when the reader returns to the screen. */
export function useReadMarks(items: MangaCardItem[]): MangaCardItem[] {
  const [highestRead, setHighestRead] = useState<ReadonlyMap<string, number>>(new Map());

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void getReadChapterKeys().then((keys) => {
        if (active) setHighestRead(highestReadBySeries(keys));
      });
      return () => {
        active = false;
      };
    }, [])
  );

  return useMemo(() => markReadCards(items, highestRead), [items, highestRead]);
}
