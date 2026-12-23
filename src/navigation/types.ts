import type { NavigatorScreenParams } from '@react-navigation/native';

export type MainTabParamList = {
  Home: undefined;
  Search: undefined;
  Library: undefined;
};

export type RootStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  MangaDetail: {
    seriesUrl?: string;
    resolveFromChapterUrl?: string;
    initialTitle?: string;
    initialCover?: string;
  };
  Reader: {
    chapterUrl: string;
    title?: string;
    chapterLabel?: string;
    coverUrl?: string;
    seriesUrl?: string;
    seriesTitle?: string;
  };
};
