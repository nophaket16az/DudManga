export type SourceId =
  | 'gomanga'
  | 'darkmanga'
  | 'upmanga'
  | 'singmanga'
  | 'slowmanga';

export type SourceFilter = 'all' | SourceId;

export interface SourceConfig {
  id: SourceId;
  name: string;
  shortName: string;
  baseUrl: string;
  badgeColor: string;
  supportsHtmlSearch: boolean;
}

export const SOURCES: SourceConfig[] = [
  {
    id: 'gomanga',
    name: 'Go-Manga',
    shortName: 'Go',
    baseUrl: 'https://www.go-mangax.com',
    badgeColor: '#10B981',
    supportsHtmlSearch: true,
  },
  {
    id: 'darkmanga',
    name: 'Dark-Manga',
    shortName: 'Dark',
    baseUrl: 'https://www.dark-manga.com',
    badgeColor: '#8B5CF6',
    supportsHtmlSearch: false,
  },
  {
    id: 'upmanga',
    name: 'Up-Manga',
    shortName: 'Up',
    baseUrl: 'https://www.up-manga.com',
    badgeColor: '#3B82F6',
    supportsHtmlSearch: false,
  },
  {
    id: 'singmanga',
    name: 'Sing-Manga',
    shortName: 'Sing',
    baseUrl: 'https://www.sing-manga.com',
    badgeColor: '#F59E0B',
    supportsHtmlSearch: true,
  },
  {
    id: 'slowmanga',
    name: 'SlowManga',
    shortName: 'Slow',
    baseUrl: 'https://www.slowmanga.net',
    badgeColor: '#EC4899',
    supportsHtmlSearch: true,
  },
];

export const SOURCE_MAP: Record<SourceId, SourceConfig> = {
  gomanga: SOURCES[0],
  darkmanga: SOURCES[1],
  upmanga: SOURCES[2],
  singmanga: SOURCES[3],
  slowmanga: SOURCES[4],
};

export function getSourceById(id: SourceId): SourceConfig {
  return SOURCE_MAP[id] ?? SOURCES[0];
}

export function detectSourceFromUrl(url: string): SourceConfig {
  const lower = (url ?? '').toLowerCase();
  if (lower.includes('dark-manga.com')) return SOURCE_MAP.darkmanga;
  if (lower.includes('up-manga.com')) return SOURCE_MAP.upmanga;
  if (lower.includes('sing-manga.com')) return SOURCE_MAP.singmanga;
  if (lower.includes('slowmanga.net')) return SOURCE_MAP.slowmanga;
  return SOURCE_MAP.gomanga;
}
