import {
  normalizeUrl,
  parseAjaxSearchJson,
  parseCardList,
  parseChapter,
  parseMangaDetail,
  parseNewestChapters,
} from './parser';
import {
  buildCanonicalSeriesKey,
  extractSearchQueryFromTitle,
  isSameSeries,
  mergeChaptersAcrossSources,
  mergeSeriesCardsAcrossSources,
} from './seriesMatcher';
import { buildCatalogUrl, sourcesForCategory, type CatalogQuery } from './categories';
import { createChapterCache } from './chapterCache';
import { mergePagesAsTheyArrive } from './progressivePages';
import {
  fetchBlackcatCatalog,
  fetchBlackcatChapter,
  fetchBlackcatDetail,
  searchBlackcat,
} from './blackcat';
import {
  fetchBullyCatalog,
  fetchBullyChapter,
  fetchBullyDetail,
  searchBully,
} from './bullymanga';
import {
  fetchManga168Catalog,
  fetchManga168Chapter,
  fetchManga168Detail,
  searchManga168,
} from './manga168';
import {
  fetchMgekoCatalog,
  fetchMgekoChapter,
  fetchMgekoDetail,
  searchMgeko,
} from './mgeko';
import {
  fetchNanoCatalog,
  fetchNanoChapter,
  fetchNanoDetail,
  searchNano,
} from './nanomanga';
import {
  detectSourceFromUrl,
  getSourceById,
  SOURCES,
  type SourceFilter,
  type SourceId,
} from './sources';
import type {
  ChapterData,
  ChapterSummary,
  LinkedSeriesRef,
  MangaCardItem,
  MangaDetail,
  PaginatedCards,
  SyncedChapter,
} from './types';

export const BASE_URL = 'https://www.go-mangax.com';
export const AUTHOR_PATH = '/author/gomanga/';

export const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

export const REQUEST_HEADERS: Record<string, string> = {
  'User-Agent': USER_AGENT,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
  Referer: `${BASE_URL}/`,
};

const REQUEST_TIMEOUT_MS = 18000;
const chapterToSeriesCache = new Map<string, string>();

function buildHeadersForUrl(url: string, extra?: Record<string, string>): Record<string, string> {
  const source = detectSourceFromUrl(url);
  return {
    'User-Agent': USER_AGENT,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
    Referer: `${source.baseUrl}/`,
    ...extra,
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new Error('ยกเลิกการโหลดแล้ว');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`เซิร์ฟเวอร์ตอบกลับผิดพลาด (HTTP ${response.status})`);
    }
    return response;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        externalSignal?.aborted ? 'ยกเลิกการโหลดแล้ว' : 'หมดเวลาการเชื่อมต่อ กรุณาลองใหม่'
      );
    }
    throw err instanceof Error ? err : new Error('ไม่สามารถเชื่อมต่อเว็บไซต์ได้');
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function fetchHtml(url: string, externalSignal?: AbortSignal): Promise<string> {
  const response = await fetchWithTimeout(
    url,
    { headers: buildHeadersForUrl(url) },
    externalSignal
  );
  return response.text();
}

export async function fetchAuthorUpdates(
  page = 1,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  const safePage = Math.max(1, Math.floor(page));
  const url =
    safePage === 1 ? `${BASE_URL}${AUTHOR_PATH}` : `${BASE_URL}${AUTHOR_PATH}page/${safePage}/`;
  const html = await fetchHtml(url, signal);
  return parseCardList(html, 'author', safePage, 'gomanga');
}

export async function fetchSourceCatalog(
  sourceId: SourceId,
  page = 1,
  mangaOnly = true,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  return fetchCatalogPage(sourceId, { type: mangaOnly ? 'manga' : undefined, page }, signal);
}

async function fetchCatalogPage(
  sourceId: SourceId,
  query: CatalogQuery,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  const page = Math.max(1, Math.floor(query.page));
  const url = buildCatalogUrl(sourceId, { ...query, page });
  if (!url) return { items: [], page, hasNextPage: false, maxPage: page };
  if (sourceId === 'manga168') return fetchManga168Catalog(url, page, query.type, signal);
  if (sourceId === 'blackcat') return fetchBlackcatCatalog(url, page, query.type, signal);
  if (sourceId === 'bullymanga') {
    return fetchBullyCatalog(url, page, query.type, !query.category, signal);
  }
  if (sourceId === 'nanomanga') return fetchNanoCatalog(url, page, query.type, signal);
  if (sourceId === 'mgeko') return fetchMgekoCatalog(url, page, query.type, signal);
  if (sourceId === 'singmanga' && page === 1 && !query.category) {
    return fetchSingMangaFirstPage(url, signal);
  }
  const html = await fetchHtml(url, signal);
  return parseCardList(html, 'catalog', page, sourceId);
}

/** Sing-Manga's list has no chapters, but its front page has them for the newest titles. */
async function fetchSingMangaFirstPage(url: string, signal?: AbortSignal): Promise<PaginatedCards> {
  const [html, frontPage] = await Promise.all([
    fetchHtml(url, signal),
    fetchHtml(`${getSourceById('singmanga').baseUrl}/`, signal).catch(() => ''),
  ]);
  const newest = parseNewestChapters(frontPage);
  const list = parseCardList(html, 'catalog', 1, 'singmanga');
  return {
    ...list,
    items: list.items.map((item) => {
      const chapterLabel = item.chapterLabel || newest.get(item.url) || '';
      return {
        ...item,
        chapterLabel,
        linkedSources: item.linkedSources?.map((l) => ({
          ...l,
          latestChapter: chapterLabel || undefined,
        })),
      };
    }),
  };
}

export async function fetchCategoryCatalog(
  query: CatalogQuery & { source: SourceFilter },
  signal?: AbortSignal,
  onPartial?: (items: MangaCardItem[]) => void
): Promise<PaginatedCards> {
  if (query.source !== 'all') return fetchCatalogPage(query.source, query, signal);
  return mergePagesAsTheyArrive(
    sourcesForCategory(query.category).map((id) => fetchCatalogPage(id, query, signal)),
    query.page,
    onPartial
  );
}

/** One page of the newest titles from the given sites, with the same title shown once. */
export async function fetchAggregatedCatalog(
  sources: SourceId[],
  page = 1,
  mangaOnly = true,
  signal?: AbortSignal,
  onPartial?: (items: MangaCardItem[]) => void
): Promise<PaginatedCards> {
  return mergePagesAsTheyArrive(
    sources.map((id) => fetchSourceCatalog(id, page, mangaOnly, signal)),
    page,
    onPartial
  );
}

export async function searchSource(
  sourceId: SourceId,
  query: string,
  mangaOnly = true,
  signal?: AbortSignal
): Promise<MangaCardItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  if (sourceId === 'manga168') {
    return searchManga168(trimmed, mangaOnly, signal);
  }
  if (sourceId === 'blackcat') {
    return searchBlackcat(trimmed, mangaOnly, signal);
  }
  if (sourceId === 'bullymanga') {
    return searchBully(trimmed, mangaOnly, signal);
  }
  if (sourceId === 'nanomanga') {
    return searchNano(trimmed, mangaOnly, signal);
  }
  if (sourceId === 'mgeko') {
    return searchMgeko(trimmed, mangaOnly, signal);
  }

  const src = getSourceById(sourceId);
  try {
    const ajaxUrl = `${src.baseUrl}/wp-admin/admin-ajax.php`;
    const response = await fetchWithTimeout(
      ajaxUrl,
      {
        method: 'POST',
        headers: buildHeadersForUrl(src.baseUrl, {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Accept: 'application/json, text/javascript, */*; q=0.01',
          'X-Requested-With': 'XMLHttpRequest',
        }),
        body: `action=ts_ac_do_search&ts_ac_query=${encodeURIComponent(trimmed)}`,
      },
      signal
    );
    const json = (await response.json()) as unknown;
    const ajaxItems = parseAjaxSearchJson(json, sourceId, mangaOnly);
    if (ajaxItems.length > 0) return ajaxItems;
  } catch (err) {
    if (signal?.aborted) throw err;
    // Fall back to HTML search if the site supports it.
  }

  if (!src.supportsHtmlSearch) return [];

  const searchUrl = `${src.baseUrl}/?s=${encodeURIComponent(trimmed)}`;
  const html = await fetchHtml(searchUrl, signal);
  const parsed = parseCardList(html, 'search', 1, sourceId);
  if (!mangaOnly) return parsed.items;
  return parsed.items.filter((item) => {
    const lowerType = item.type.toLowerCase();
    return lowerType === 'manga' || (sourceId === 'slowmanga' && !lowerType);
  });
}

export async function searchAllSources(
  query: string,
  sourceFilter: SourceFilter = 'all',
  mangaOnly = true,
  signal?: AbortSignal
): Promise<MangaCardItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const targets: SourceId[] =
    sourceFilter === 'all' ? SOURCES.map((s) => s.id) : [sourceFilter];

  const settled = await Promise.allSettled(
    targets.map((id) => searchSource(id, trimmed, mangaOnly, signal))
  );

  const succeeded: MangaCardItem[][] = [];
  let firstError: Error | null = null;
  for (const res of settled) {
    if (res.status === 'fulfilled') {
      succeeded.push(res.value);
    } else if (!firstError) {
      firstError = res.reason instanceof Error ? res.reason : new Error(String(res.reason));
    }
  }

  if (succeeded.length === 0 && firstError) {
    throw firstError;
  }

  const combined: MangaCardItem[] = [];
  const maxLen = Math.max(0, ...succeeded.map((list) => list.length));
  for (let i = 0; i < maxLen; i++) {
    for (const list of succeeded) {
      if (list[i]) combined.push(list[i]);
    }
  }

  return mergeSeriesCardsAcrossSources(combined);
}

export async function searchManga(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { items: [], page: 1, hasNextPage: false, maxPage: 1 };
  }
  const safePage = Math.max(1, Math.floor(page));
  const encoded = encodeURIComponent(trimmed);
  const url =
    safePage === 1 ? `${BASE_URL}/?s=${encoded}` : `${BASE_URL}/page/${safePage}/?s=${encoded}`;
  const html = await fetchHtml(url, signal);
  return parseCardList(html, 'search', safePage, 'gomanga');
}

/**
 * SlowManga keeps sending an old copy of a title's page that lacks the newest chapters, unless the
 * address is new. The address changes every ten minutes, so the site can still reuse its answer.
 */
function withoutOldCopy(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / 600_000)}`;
}

export async function fetchMangaDetail(
  seriesUrl: string,
  signal?: AbortSignal
): Promise<MangaDetail> {
  const source = detectSourceFromUrl(seriesUrl);
  if (source.id === 'manga168') {
    return fetchManga168Detail(seriesUrl, signal);
  }
  if (source.id === 'blackcat') {
    return fetchBlackcatDetail(seriesUrl, signal);
  }
  if (source.id === 'bullymanga') {
    return fetchBullyDetail(seriesUrl, signal);
  }
  if (source.id === 'nanomanga') {
    return fetchNanoDetail(seriesUrl, signal);
  }
  if (source.id === 'mgeko') {
    return fetchMgekoDetail(seriesUrl, signal);
  }
  const html = await fetchHtml(
    source.id === 'slowmanga' ? withoutOldCopy(seriesUrl) : seriesUrl,
    signal
  );
  return parseMangaDetail(html, seriesUrl, source.id);
}

/** Chapters from several sites' pages for one title. Rejects only when every site failed. */
export async function fetchChapterLists(seriesUrls: string[]): Promise<ChapterSummary[]> {
  const details = await Promise.allSettled(seriesUrls.map((url) => fetchMangaDetail(url)));
  if (details.every((d) => d.status === 'rejected')) {
    throw new Error('ไม่สามารถโหลดรายชื่อตอนจากทุกเว็บไซต์ได้');
  }
  return details.flatMap((d) => (d.status === 'fulfilled' ? d.value.chapters : []));
}

export async function fetchChapter(
  chapterUrl: string,
  signal?: AbortSignal
): Promise<ChapterData> {
  const source = detectSourceFromUrl(chapterUrl);
  if (source.id === 'manga168') {
    const chapter = await fetchManga168Chapter(chapterUrl, signal);
    if (chapter.seriesUrl) {
      chapterToSeriesCache.set(normalizeUrl(chapterUrl), chapter.seriesUrl);
    }
    return chapter;
  }
  if (source.id === 'blackcat') {
    const chapter = await fetchBlackcatChapter(chapterUrl, signal);
    if (chapter.seriesUrl) {
      chapterToSeriesCache.set(normalizeUrl(chapterUrl), chapter.seriesUrl);
    }
    return chapter;
  }
  if (source.id === 'bullymanga') {
    const chapter = await fetchBullyChapter(chapterUrl, signal);
    if (chapter.seriesUrl) {
      chapterToSeriesCache.set(normalizeUrl(chapterUrl), chapter.seriesUrl);
    }
    return chapter;
  }
  if (source.id === 'nanomanga') {
    const chapter = await fetchNanoChapter(chapterUrl, signal);
    if (chapter.seriesUrl) {
      chapterToSeriesCache.set(normalizeUrl(chapterUrl), chapter.seriesUrl);
    }
    return chapter;
  }
  if (source.id === 'mgeko') {
    const chapter = await fetchMgekoChapter(chapterUrl, signal);
    if (chapter.seriesUrl) {
      chapterToSeriesCache.set(normalizeUrl(chapterUrl), chapter.seriesUrl);
    }
    return chapter;
  }
  const html = await fetchHtml(chapterUrl, signal);
  const chapter = parseChapter(html, chapterUrl, source.id);
  if (chapter.seriesUrl) {
    chapterToSeriesCache.set(normalizeUrl(chapterUrl), chapter.seriesUrl);
  }
  return chapter;
}

/** Shared by the reader and its next-chapter preloading. */
export const chapterCache = createChapterCache<ChapterData>((url) => fetchChapter(url));

export async function resolveSeriesUrlFromChapter(
  chapterUrl: string,
  signal?: AbortSignal
): Promise<string | null> {
  const cacheKey = normalizeUrl(chapterUrl);
  const cached = chapterToSeriesCache.get(cacheKey);
  if (cached) return cached;

  const chapter = await fetchChapter(chapterUrl, signal);
  return chapter.seriesUrl;
}

export async function findLinkedSourcesForSeries(
  title: string,
  primarySourceId: SourceId,
  primarySeriesUrl: string,
  altTitles?: string,
  signal?: AbortSignal
): Promise<LinkedSeriesRef[]> {
  const query = extractSearchQueryFromTitle(title);
  const primaryRef: LinkedSeriesRef = {
    sourceId: primarySourceId,
    seriesUrl: primarySeriesUrl,
    title,
  };
  if (!query) return [primaryRef];

  const otherSources = SOURCES.filter((s) => s.id !== primarySourceId);
  const settled = await Promise.allSettled(
    otherSources.map((src) => searchSource(src.id, query, false, signal))
  );

  const links: LinkedSeriesRef[] = [primaryRef];
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    const match = res.value.find((candidate) =>
      isSameSeries(title, candidate.title, altTitles)
    );
    if (match && !links.some((l) => l.sourceId === match.sourceId)) {
      links.push({
        sourceId: match.sourceId,
        seriesUrl: match.url,
        title: match.title,
        latestChapter: match.chapterLabel || undefined,
        coverUrl: match.coverUrl || undefined,
      });
    }
  }

  return links;
}

export interface SyncedMangaBundle {
  primaryDetail: MangaDetail;
  canonicalKey: string;
  linkedSources: LinkedSeriesRef[];
  sourceDetails: Record<string, MangaDetail>;
  syncedChapters: SyncedChapter[];
}

export async function fetchSyncedMangaBundle(
  primarySeriesUrl: string,
  initialLinks?: LinkedSeriesRef[],
  signal?: AbortSignal
): Promise<SyncedMangaBundle> {
  const primaryDetail = await fetchMangaDetail(primarySeriesUrl, signal);
  const canonicalKey =
    buildCanonicalSeriesKey(primaryDetail.title) || normalizeUrl(primarySeriesUrl);

  const discovered = await findLinkedSourcesForSeries(
    primaryDetail.title,
    primaryDetail.sourceId,
    primarySeriesUrl,
    primaryDetail.altTitles,
    signal
  );

  const mergedLinks: LinkedSeriesRef[] = [
    {
      sourceId: primaryDetail.sourceId,
      seriesUrl: primarySeriesUrl,
      title: primaryDetail.title,
      coverUrl: primaryDetail.coverUrl || undefined,
    },
  ];
  for (const candidate of [...(initialLinks ?? []), ...discovered]) {
    if (!mergedLinks.some((l) => l.sourceId === candidate.sourceId)) {
      mergedLinks.push(candidate);
    }
  }

  const sourceDetails: Record<string, MangaDetail> = {
    [primaryDetail.sourceId]: primaryDetail,
  };
  const extraLinks = mergedLinks.filter((l) => l.sourceId !== primaryDetail.sourceId);

  const settled = await Promise.allSettled(
    extraLinks.map((link) => fetchMangaDetail(link.seriesUrl, signal))
  );
  for (let i = 0; i < extraLinks.length; i++) {
    const res = settled[i];
    if (res.status === 'fulfilled') {
      sourceDetails[extraLinks[i].sourceId] = res.value;
    }
  }

  const entries = mergedLinks
    .map((l) => {
      const detail = sourceDetails[l.sourceId];
      return detail ? { sourceId: l.sourceId, seriesUrl: l.seriesUrl, detail } : null;
    })
    .filter((e): e is { sourceId: SourceId; seriesUrl: string; detail: MangaDetail } => e !== null);

  const syncedChapters = mergeChaptersAcrossSources(entries);

  return {
    primaryDetail,
    canonicalKey,
    linkedSources: mergedLinks,
    sourceDetails,
    syncedChapters,
  };
}
