export type SourceId =
  | 'gomanga'
  | 'darkmanga'
  | 'upmanga'
  | 'singmanga'
  | 'slowmanga'
  | 'sodsai'
  | 'manga168';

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
  {
    id: 'sodsai',
    name: 'สดใสเมะ',
    shortName: 'สดใส',
    baseUrl: 'https://www.xn--l3c0azab5a2gta.com',
    badgeColor: '#06B6D4',
    supportsHtmlSearch: true,
  },
  {
    id: 'manga168',
    name: 'Manga168',
    shortName: '168',
    baseUrl: 'https://manga168x.com',
    badgeColor: '#EF4444',
    supportsHtmlSearch: false,
  },
];

/** Combining fewer sites than this would be the same as opening a single site. */
export const MIN_MERGED_SOURCES = 2;

/** The saved choice of sites to combine; every site when nothing usable was saved. */
export function readMergedSources(saved: unknown): SourceId[] {
  const all = SOURCES.map((s) => s.id);
  const chosen = Array.isArray(saved) ? all.filter((id) => saved.includes(id)) : [];
  return chosen.length >= MIN_MERGED_SOURCES ? chosen : all;
}

export const SOURCE_MAP: Record<SourceId, SourceConfig> = {
  gomanga: SOURCES[0],
  darkmanga: SOURCES[1],
  upmanga: SOURCES[2],
  singmanga: SOURCES[3],
  slowmanga: SOURCES[4],
  sodsai: SOURCES[5],
  manga168: SOURCES[6],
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
  if (lower.includes('xn--l3c0azab5a2gta.com') || lower.includes('สดใสเมะ.com')) {
    return SOURCE_MAP.sodsai;
  }
  if (lower.includes('manga168x.com') || lower.includes('webtoon168.com')) {
    return SOURCE_MAP.manga168;
  }
  return SOURCE_MAP.gomanga;
}
