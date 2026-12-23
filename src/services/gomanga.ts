import {
  normalizeUrl,
  parseCardList,
  parseChapter,
  parseMangaDetail,
} from './parser';
import type { ChapterData, MangaDetail, PaginatedCards } from './types';

export const BASE_URL = 'https://www.go-mangax.com';
export const AUTHOR_PATH = '/author/gomanga/';

export const REQUEST_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
  Referer: `${BASE_URL}/`,
};

const REQUEST_TIMEOUT_MS = 20000;
const chapterToSeriesCache = new Map<string, string>();

async function fetchHtml(url: string, externalSignal?: AbortSignal): Promise<string> {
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
    const response = await fetch(url, {
      headers: REQUEST_HEADERS,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`เซิร์ฟเวอร์ตอบกลับผิดพลาด (HTTP ${response.status})`);
    }
    return await response.text();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(externalSignal?.aborted ? 'ยกเลิกการโหลดแล้ว' : 'หมดเวลาการเชื่อมต่อ กรุณาลองใหม่');
    }
    throw err instanceof Error ? err : new Error('ไม่สามารถเชื่อมต่อเว็บไซต์ได้');
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function fetchAuthorUpdates(
  page = 1,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  const safePage = Math.max(1, Math.floor(page));
  const url =
    safePage === 1 ? `${BASE_URL}${AUTHOR_PATH}` : `${BASE_URL}${AUTHOR_PATH}page/${safePage}/`;
  const html = await fetchHtml(url, signal);
  return parseCardList(html, 'author', safePage);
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
  return parseCardList(html, 'search', safePage);
}

export async function fetchMangaDetail(
  seriesUrl: string,
  signal?: AbortSignal
): Promise<MangaDetail> {
  const html = await fetchHtml(seriesUrl, signal);
  return parseMangaDetail(html, seriesUrl);
}

export async function fetchChapter(
  chapterUrl: string,
  signal?: AbortSignal
): Promise<ChapterData> {
  const html = await fetchHtml(chapterUrl, signal);
  const chapter = parseChapter(html, chapterUrl);
  if (chapter.seriesUrl) {
    chapterToSeriesCache.set(normalizeUrl(chapterUrl), chapter.seriesUrl);
  }
  return chapter;
}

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
