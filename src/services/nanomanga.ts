import type { ComicType } from './categories';
import { decodeHtmlEntities, extractBody, extractImgSrc, stripHtmlTags } from './parser';
import { normalizeChapterNumber } from './seriesMatcher';
import { SOURCE_MAP } from './sources';
import type {
  ChapterData,
  ChapterSummary,
  MangaCardItem,
  MangaDetail,
  PaginatedCards,
} from './types';

const NANO_BASE = SOURCE_MAP.nanomanga.baseUrl;
const REQUEST_TIMEOUT_MS = 18000;
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

function safeEncodeUrl(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    return encodeURI(decodeURI(trimmed));
  } catch {
    return trimmed;
  }
}

function detectTypeFromGenreHtml(html: string, forcedType?: ComicType): string {
  const lower = (html ?? '').toLowerCase();
  if (lower.includes('/manhwa') || lower.includes('มังงะเกาหลี')) return 'Manhwa';
  if (lower.includes('/manhua') || lower.includes('มังงะจีน')) return 'Manhua';
  if (
    lower.includes('มังงะญี่ปุ่น') ||
    lower.includes('%e0%b8%a1%e0%b8%b1%e0%b8%87%e0%b8%87%e0%b8%b0%e0%b8%8d%e0%b8%b5%e0%b9%88%e0%b8%9b%e0%b8%b8%e0%b9%88%e0%b8%99')
  ) {
    return 'Manga';
  }
  return forcedType ? forcedType.charAt(0).toUpperCase() + forcedType.slice(1) : '';
}

async function fetchHtml(
  url: string,
  externalSignal?: AbortSignal,
  init?: RequestInit
): Promise<string> {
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
      ...init,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
        Referer: `${NANO_BASE}/`,
        ...(init?.headers as Record<string, string> | undefined),
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`เซิร์ฟเวอร์ตอบกลับผิดพลาด (HTTP ${response.status})`);
    }
    return response.text();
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

export function parseNanoCardList(
  html: string,
  page: number,
  forcedType?: ComicType
): PaginatedCards {
  const body = extractBody(html);
  const items: MangaCardItem[] = [];
  const seen = new Set<string>();

  const isSearchLayout = body.includes('c-tabs-item__content');
  const blocks = isSearchLayout
    ? body.split(/<div\s+class="[^"]*\bc-tabs-item__content\b[^"]*"[^>]*>/i).slice(1)
    : body.split(/<div\s+class="page-item-detail\b[^"]*"[^>]*>/i).slice(1);

  for (const block of blocks) {
    const anchorMatch = isSearchLayout
      ? block.match(
          /class="post-title"[\s\S]*?<a[^>]+href="(https?:\/\/nano-manga\.com\/manga\/[^"/?#]+\/?)"[^>]*>([\s\S]*?)<\/a>/i
        )
      : block.match(
          /<h3[^>]*>[\s\S]*?<a[^>]+href="(https?:\/\/nano-manga\.com\/manga\/[^"/?#]+\/?)"[^>]*>([\s\S]*?)<\/a>/i
        );
    if (!anchorMatch) continue;

    const url = anchorMatch[1];
    const normKey = url.toLowerCase().replace(/\/+$/, '');
    if (seen.has(normKey)) continue;
    seen.add(normKey);

    const title = stripHtmlTags(anchorMatch[2]).replace(/\s+/g, ' ').trim();
    if (!title) continue;

    const imgMatch = block.match(/<img\b[^>]*>/i);
    const coverRaw = imgMatch ? extractImgSrc(imgMatch[0]) : '';
    const coverUrl = coverRaw && !/dflazy\.jpg/i.test(coverRaw) ? safeEncodeUrl(coverRaw) : '';

    const chMatch = block.match(
      /class="[^"]*(?:latest-chap|chapter)[^"]*"[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i
    );
    const chapterLabel = chMatch ? stripHtmlTags(chMatch[1]).replace(/\s+/g, ' ').trim() : '';

    const type = detectTypeFromGenreHtml(block, forcedType);

    items.push({
      id: `nanomanga:${url}`,
      sourceId: 'nanomanga',
      title,
      url,
      coverUrl,
      type,
      chapterLabel,
      isChapterLink: false,
      linkedSources: [
        {
          sourceId: 'nanomanga',
          seriesUrl: url,
          title,
          latestChapter: chapterLabel || undefined,
          coverUrl: coverUrl || undefined,
        },
      ],
    });
  }

  let maxPage = page;
  for (const m of body.matchAll(/\/page\/(\d+)\//gi)) {
    const p = Number.parseInt(m[1], 10);
    if (Number.isFinite(p) && p > maxPage) maxPage = p;
  }
  const hasNextPage =
    /class="[^"]*\b(?:nextpostslink|nav-previous)\b|rel=["']next["']/i.test(body) ||
    maxPage > page;
  if (hasNextPage && maxPage <= page) maxPage = page + 1;

  return { items, page, hasNextPage, maxPage };
}

export async function fetchNanoCatalog(
  url: string,
  page: number,
  type?: ComicType,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  const html = await fetchHtml(url, signal);
  return parseNanoCardList(html, page, type);
}

export async function searchNano(
  query: string,
  mangaOnly = true,
  signal?: AbortSignal
): Promise<MangaCardItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const genreParam = mangaOnly
    ? `&genre%5B%5D=${encodeURIComponent('มังงะญี่ปุ่น')}&op=1`
    : '';
  const url = `${NANO_BASE}/?s=${encodeURIComponent(trimmed)}&post_type=wp-manga${genreParam}&m_orderby=latest`;
  const html = await fetchHtml(url, signal);
  return parseNanoCardList(html, 1, mangaOnly ? 'manga' : undefined).items;
}

function parseNanoChapterItems(html: string): ChapterSummary[] {
  const seen = new Set<string>();
  const chapters: ChapterSummary[] = [];
  const liRegex = /<li\s+class="[^"]*\bwp-manga-chapter\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;

  for (const match of html.matchAll(liRegex)) {
    const inner = match[1];
    const aMatch = inner.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!aMatch) continue;
    const url = decodeHtmlEntities(aMatch[1]).trim();
    if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);

    const chTitle = stripHtmlTags(aMatch[2]).replace(/\s+/g, ' ').trim();
    const num =
      normalizeChapterNumber(undefined, chTitle) || normalizeChapterNumber(undefined, url);
    const dateSpan = inner.match(/<span\s+class="chapter-release-date"[^>]*>([\s\S]*?)<\/span>/i);
    const dateTitle = dateSpan?.[1].match(/title="([^"]+)"/i)?.[1];
    const dateText = dateSpan ? stripHtmlTags(dateSpan[1]).replace(/\s+/g, ' ').trim() : '';

    chapters.push({
      number: num,
      title: chTitle || (num ? `ตอนที่ ${num}` : url),
      url,
      date: decodeHtmlEntities(dateTitle ?? dateText).trim(),
    });
  }

  return chapters;
}

export async function fetchNanoDetail(
  seriesUrl: string,
  signal?: AbortSignal
): Promise<MangaDetail> {
  const html = await fetchHtml(seriesUrl, signal);
  const body = extractBody(html);

  const titleMatch = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = titleMatch ? stripHtmlTags(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

  const imgBoxMatch = body.match(/<div\s+class="summary_image"[\s\S]*?<\/div>/i);
  const imgTag = imgBoxMatch?.[0].match(/<img\b[^>]*>/i)?.[0] ?? '';
  const coverUrl = imgTag ? safeEncodeUrl(extractImgSrc(imgTag)) : '';

  let altTitles = '';
  let status = '';
  let released = '';
  let author = '';
  let artist = '';
  let type = '';
  const genres: string[] = [];
  const info: Record<string, string> = {};

  for (const item of body.matchAll(
    /<div\s+class="post-content_item[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi
  )) {
    const inner = item[1];
    const headMatch = inner.match(/<h5[^>]*>([\s\S]*?)<\/h5>/i);
    const valMatch = inner.match(/<div\s+class="summary-content"[^>]*>([\s\S]*?)<\/div>/i);
    if (!headMatch || !valMatch) continue;
    const key = stripHtmlTags(headMatch[1]).replace(/\s+/g, ' ').trim();
    const rawVal = valMatch[1];
    const val = stripHtmlTags(rawVal).replace(/\s+/g, ' ').trim();
    if (!key || !val) continue;
    info[key] = val;

    const keyLower = key.toLowerCase();
    if (keyLower.includes('alternative')) altTitles = val;
    else if (keyLower.includes('status')) status = val;
    else if (keyLower.includes('release')) released = val;
    else if (keyLower.includes('author')) author = val;
    else if (keyLower.includes('artist')) artist = val;
    else if (keyLower.includes('genre')) {
      type = detectTypeFromGenreHtml(rawVal);
      for (const g of rawVal.matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)) {
        const label = stripHtmlTags(g[1]).replace(/\s+/g, ' ').trim();
        if (label) genres.push(label);
      }
    }
  }

  const summaryMatch =
    body.match(/<h5[^>]*>\s*Summary\s*<\/h5>\s*<div[^>]*>([\s\S]*?)<\/div>/i) ??
    body.match(/<div\s+class="[^"]*(?:summary__content|description-summary)[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  const synopsis = summaryMatch ? stripHtmlTags(summaryMatch[1]) : '';

  let chapters = parseNanoChapterItems(body);
  if (chapters.length === 0) {
    try {
      const ajaxHtml = await fetchHtml(seriesUrl.replace(/\/?$/, '/ajax/chapters/'), signal, {
        method: 'POST',
        headers: { Referer: seriesUrl },
      });
      chapters = parseNanoChapterItems(ajaxHtml);
    } catch {
      // Leave chapters empty if AJAX endpoint is unavailable.
    }
  }

  return {
    sourceId: 'nanomanga',
    seriesUrl,
    title,
    altTitles,
    coverUrl,
    rating: '',
    synopsis,
    status,
    type,
    released,
    author,
    artist,
    genres,
    info,
    chapters,
  };
}

function isValidNanoPageImage(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  const lower = url.toLowerCase();
  if (!/\.(?:jpg|jpeg|png|webp|gif)(?:\?|$)/i.test(lower)) return false;
  return !/close3\.png|okam-poster|dflazy\.jpg|logo|banner|loader|favicon/i.test(lower);
}

export async function fetchNanoChapter(
  chapterUrl: string,
  signal?: AbortSignal
): Promise<ChapterData> {
  const html = await fetchHtml(chapterUrl, signal);
  const body = extractBody(html);

  const h1Match = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title =
    (h1Match ? stripHtmlTags(h1Match[1]).replace(/\s+/g, ' ').trim() : '') ||
    (titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '');

  let seriesUrl: string | null = null;
  let seriesTitle = '';
  for (const m of body.matchAll(
    /<a[^>]+href="(https?:\/\/nano-manga\.com\/manga\/([^"/?#]+)\/?)"[^>]*>([\s\S]*?)<\/a>/gi
  )) {
    if (!m[2]) continue;
    seriesUrl = m[1];
    seriesTitle = stripHtmlTags(m[3]).replace(/\s+/g, ' ').trim();
    break;
  }
  if (!seriesUrl) {
    const stripped = chapterUrl.replace(/\/[^/]+\/?$/, '/');
    if (stripped.includes('/manga/') && stripped !== `${NANO_BASE}/manga/`) {
      seriesUrl = stripped;
    }
  }
  if (!seriesTitle && title) {
    seriesTitle = title.replace(/\s*[-–]\s*ตอนที่.*$/, '').trim();
  }

  const prevUrl =
    body.match(/<a[^>]+class="[^"]*\bprev_page\b[^"]*"[^>]+href="([^"]+)"/i)?.[1] ??
    body.match(/<a[^>]+href="([^"]+)"[^>]+class="[^"]*\bprev_page\b[^"]*"/i)?.[1] ??
    null;
  const nextUrl =
    body.match(/<a[^>]+class="[^"]*\bnext_page\b[^"]*"[^>]+href="([^"]+)"/i)?.[1] ??
    body.match(/<a[^>]+href="([^"]+)"[^>]+class="[^"]*\bnext_page\b[^"]*"/i)?.[1] ??
    null;

  const images: string[] = [];
  const seen = new Set<string>();
  const rcStart = body.search(/<div[^>]+class="(?:[^"]*\s)?reading-content(?:\s[^"]*)?"/i);
  if (rcStart !== -1) {
    const rest = body.slice(rcStart);
    const endIdx = rest.search(
      /class="[^"]*(?:entry-header|nav-links|manga-discussion|wp-manga-tags|related-manga)\b|id=["']comments["']/i
    );
    const rcSlice = endIdx === -1 ? rest.slice(0, 80000) : rest.slice(0, endIdx);
    for (const m of rcSlice.matchAll(/<img\b[^>]*>/gi)) {
      const src = extractImgSrc(m[0]);
      if (!isValidNanoPageImage(src)) continue;
      const encoded = safeEncodeUrl(src);
      if (!seen.has(encoded)) {
        seen.add(encoded);
        images.push(encoded);
      }
    }
  }

  const chapterNum =
    normalizeChapterNumber(undefined, title) ||
    normalizeChapterNumber(undefined, chapterUrl) ||
    undefined;
  const chapterLabel = chapterNum ? `ตอนที่ ${chapterNum}` : title;

  return {
    sourceId: 'nanomanga',
    chapterUrl,
    title,
    chapterLabel,
    chapterNum,
    seriesUrl,
    seriesTitle,
    prevUrl: prevUrl ? decodeHtmlEntities(prevUrl).trim() : null,
    nextUrl: nextUrl ? decodeHtmlEntities(nextUrl).trim() : null,
    images,
    sources: images.length > 0 ? [{ source: 'Server 1', images }] : [],
  };
}
