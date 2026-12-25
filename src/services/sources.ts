export type SourceId =
  | 'gomanga'
  | 'darkmanga'
  | 'upmanga'
  | 'singmanga'
  | 'slowmanga'
  | 'sodsai'
  | 'manga168'
  | 'blackcat'
  | 'bullymanga'
  | 'nanomanga';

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
  {
    id: 'blackcat',
    name: 'BlackCat',
    shortName: 'Cat',
    baseUrl: 'https://mangablackcat.com',
    badgeColor: '#6366F1',
    supportsHtmlSearch: true,
  },
  {
    id: 'bullymanga',
    name: 'BullyManga',
    shortName: 'Bully',
    baseUrl: 'https://bully-manga.com',
    badgeColor: '#F97316',
    supportsHtmlSearch: true,
  },
  {
    id: 'nanomanga',
    name: 'NanoManga',
    shortName: 'Nano',
    baseUrl: 'https://nano-manga.com',
    badgeColor: '#84CC16',
    supportsHtmlSearch: true,
  },
];

/** Combining fewer sites than this would be the same as opening a single site. */
export const MIN_MERGED_SOURCES = 2;

export const ALL_SOURCE_IDS: readonly SourceId[] = SOURCES.map((s) => s.id);

/**
 * The sites to show, from the saved hidden ones. Hidden sites are what is saved, so that a site
 * added in a later version is shown. Never empty.
 */
export function visibleSourcesFrom(hidden: unknown): SourceId[] {
  const visible = ALL_SOURCE_IDS.filter((id) => !Array.isArray(hidden) || !hidden.includes(id));
  return visible.length > 0 ? visible : [...ALL_SOURCE_IDS];
}

/** Whether titles sync with every site. On until the reader switches it off. */
export function readSyncAll(saved: unknown): boolean {
  return saved !== false;
}

/**
 * The sites that chapters of a title come from: all, or only those chosen on the page that the
 * title was opened from. Pages without such a choice use the visible sites.
 */
export function syncSourcesFrom(
  visible: readonly SourceId[],
  syncAll: boolean,
  chosen?: readonly SourceId[]
): readonly SourceId[] {
  return syncAll ? ALL_SOURCE_IDS : (chosen ?? visible);
}

/** The saved choice of sites to combine; every visible site when nothing usable was saved. */
export function readMergedSources(
  saved: unknown,
  visible: readonly SourceId[] = ALL_SOURCE_IDS
): SourceId[] {
  const chosen = Array.isArray(saved) ? visible.filter((id) => saved.includes(id)) : [];
  return chosen.length >= MIN_MERGED_SOURCES ? chosen : [...visible];
}

/** What the home page opens with: the saved choice, unless its site has been hidden. */
export function homeSourceFor(saved: unknown, visible: readonly SourceId[]): SourceFilter {
  if (saved === 'all' && visible.length >= MIN_MERGED_SOURCES) return 'all';
  return visible.find((id) => id === saved) ?? visible[0];
}

export const SOURCE_MAP: Record<SourceId, SourceConfig> = {
  gomanga: SOURCES[0],
  darkmanga: SOURCES[1],
  upmanga: SOURCES[2],
  singmanga: SOURCES[3],
  slowmanga: SOURCES[4],
  sodsai: SOURCES[5],
  manga168: SOURCES[6],
  blackcat: SOURCES[7],
  bullymanga: SOURCES[8],
  nanomanga: SOURCES[9],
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
  if (lower.includes('mangablackcat.com')) return SOURCE_MAP.blackcat;
  if (lower.includes('bully-manga.com')) return SOURCE_MAP.bullymanga;
  if (lower.includes('nano-manga.com')) return SOURCE_MAP.nanomanga;
  return SOURCE_MAP.gomanga;
}
