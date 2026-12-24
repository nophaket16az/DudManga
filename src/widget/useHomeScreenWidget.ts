import { useCallback, useEffect, useRef } from 'react';
import { AppState, Linking } from 'react-native';
import { StackActions, type NavigationContainerRefWithCurrent } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation/types';
import { findLinkedBookmark } from '../services/bookmarkWidget';
import { getBookmarks } from '../services/storage';
import { updateHomeScreenWidget } from './homeScreenWidget';

// The first screen loads several sites; the widget can wait until that is done.
const CHECK_DELAY_MS = 8_000;

/** Keeps the widget up to date with the app and opens the title that was tapped in it. */
export function useHomeScreenWidget(
  navigation: NavigationContainerRefWithCurrent<RootStackParamList>
): { onNavigationReady: () => void } {
  // Until the first link is opened, getInitialURL() returns the newest one, so events would repeat it.
  const listening = useRef(false);

  const openLink = useCallback(
    async (link?: string | null) => {
      const bookmark = link ? findLinkedBookmark(link, await getBookmarks()) : undefined;
      if (!bookmark || !navigation.isReady()) return;
      navigation.dispatch(
        StackActions.push('MangaDetail', {
          seriesUrl: bookmark.seriesUrl,
          initialTitle: bookmark.title,
          initialCover: bookmark.coverUrl,
          initialLinks: bookmark.linkedSources,
        })
      );
    },
    [navigation]
  );

  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (listening.current) void openLink(url);
    });
    return () => sub.remove();
  }, [openLink]);

  useEffect(() => {
    const update = (check: boolean) => void updateHomeScreenWidget({ check }).catch(() => {});
    let timer = setTimeout(() => update(true), CHECK_DELAY_MS);
    const sub = AppState.addEventListener('change', (state) => {
      clearTimeout(timer);
      if (state === 'active') timer = setTimeout(() => update(true), CHECK_DELAY_MS);
      // Reading and bookmarking change what the widget shows.
      if (state === 'background') update(false);
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);

  const onNavigationReady = useCallback(() => {
    void Linking.getInitialURL().then((link) => {
      listening.current = true;
      return openLink(link);
    });
  }, [openLink]);

  return { onNavigationReady };
}
