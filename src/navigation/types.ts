import type { NavigatorScreenParams } from '@react-navigation/native';
import type { ComicType } from '../services/categories';
import type { SourceId } from '../services/sources';
import type { ChapterMirror, LinkedSeriesRef, SyncedChapter } from '../services/types';

export type MainTabParamList = {
  Home: undefined;
  Categories: undefined;
  Search: undefined;
  Library: undefined;
};

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  Settings: undefined;
  Category: { categoryId?: string; type?: ComicType };
  MangaDetail: {
    seriesUrl?: string;
    resolveFromChapterUrl?: string;
    initialTitle?: string;
    initialCover?: string;
    initialLinks?: LinkedSeriesRef[];
    /** The sites chosen on the page it was opened from; left out when that page shows them all. */
    chosenSources?: SourceId[];
  };
  Reader: {
    chapterUrl: string;
    title?: string;
    chapterLabel?: string;
    chapterNum?: string;
    coverUrl?: string;
    seriesUrl?: string;
    seriesTitle?: string;
    canonicalKey?: string;
    sourceId?: SourceId;
    chapterMirrors?: ChapterMirror[];
    syncedChapters?: SyncedChapter[];
  };
};
