import type { ComicType } from './categories';
import { decodeHtmlEntities, extractBody, extractImgSrc, stripHtmlTags } from './parser';
import { SOURCE_MAP } from './sources';
import type {
  ChapterData,
  ChapterSummary,
  MangaCardItem,
  MangaDetail,
  PaginatedCards,
} from './types';

const MGEKO_BASE = SOURCE_MAP.mgeko.baseUrl;
const REQUEST_TIMEOUT_MS = 18000;
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

const MONTHS: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function toAbsoluteUrl(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return trimmed.startsWith('/') ? `${MGEKO_BASE}${trimmed}` : `${MGEKO_BASE}/${trimmed}`;
}

function safeEncodeUrl(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    return encodeURI(decodeURI(trimmed));
  } catch {
    return trimmed;
  }
}

function extractChapterNum(raw: string): string {
  const cleaned = (raw ?? '')
    .replace(/-eng[^/\s]*/gi, '')
    .replace(/\bch(?:apter)?\.?\s*/gi, '')
    .trim();
  const match = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!match) return '';
  const num = Number.parseFloat(match[1]);
  return Number.isFinite(num) ? String(num) : match[1];
}

export function formatMgekoDate(raw: string): string {
  const text = decodeHtmlEntities(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),\s*(\d{4})/);
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    if (month) {
      return `${m[3]}-${month}-${m[2].padStart(2, '0')}`;
    }
  }
  return text;
}

function detectTypeFromGenres(genres: string[], forcedType?: ComicType): string {
  for (const g of genres) {
    const lower = g.toLowerCase();
    if (lower.includes('manhwa') || lower.includes('webtoon')) return 'Manhwa';
    if (lower.includes('manhua')) return 'Manhua';
    if (lower === 'manga') return 'Manga';
  }
  return forcedType ? forcedType.charAt(0).toUpperCase() + forcedType.slice(1) : '';
}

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
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9,th;q=0.8',
        Referer: `${MGEKO_BASE}/`,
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

interface RawSeoBrowseItem {
  url?: string;
  title?: string;
  cover?: string;
  chapters?: string | number;
  genres?: unknown[];
}

interface RawSeoBrowse {
  results?: RawSeoBrowseItem[];
  pages?: number;
  next?: string;
}

export function parseMgekoBrowseHtml(
  html: string,
  page: number,
  forcedType?: ComicType
): PaginatedCards {
  const jsonMatch = html.match(/<script[^>]*id=["']seoBrowse["'][^>]*>([\s\S]*?)<\/script>/i);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[1]) as RawSeoBrowse;
      const results = Array.isArray(parsed.results) ? parsed.results : [];
      const seen = new Set<string>();
      const items: MangaCardItem[] = [];

      for (const raw of results) {
        const seriesUrl = toAbsoluteUrl(String(raw.url ?? ''));
        if (!seriesUrl || seen.has(seriesUrl)) continue;
        seen.add(seriesUrl);

        const title = decodeHtmlEntities(String(raw.title ?? '')).replace(/\s+/g, ' ').trim();
        if (!title) continue;

        const coverUrl = safeEncodeUrl(toAbsoluteUrl(String(raw.cover ?? '')));
        const chNum = extractChapterNum(String(raw.chapters ?? ''));
        const chapterLabel = chNum ? `ตอนที่ ${chNum}` : '';
        const genres = Array.isArray(raw.genres)
          ? raw.genres.map((g) => decodeHtmlEntities(String(g ?? '')).trim()).filter(Boolean)
          : [];
        const type = detectTypeFromGenres(genres, forcedType);

        items.push({
          id: `mgeko:${seriesUrl}`,
          sourceId: 'mgeko',
          title,
          url: seriesUrl,
          coverUrl,
          type,
          chapterLabel,
          isChapterLink: false,
          linkedSources: [
            {
              sourceId: 'mgeko',
              seriesUrl,
              title,
              latestChapter: chapterLabel || undefined,
              coverUrl: coverUrl || undefined,
            },
          ],
        });
      }

      const maxPage = Math.max(page, Number(parsed.pages) || page);
      const hasNextPage = Boolean(parsed.next && String(parsed.next).trim()) || page < maxPage;
      return { items, page, hasNextPage, maxPage };
    } catch {
      // Fall back to HTML card parsing below.
    }
  }

  const body = extractBody(html);
  const articleRegex = /<article\s+class="[^"]*\bcomic-card\b[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
  const seen = new Set<string>();
  const items: MangaCardItem[] = [];

  for (const match of body.matchAll(articleRegex)) {
    const block = match[1];
    const hrefMatch = block.match(/href="(\/manga\/[^"/?#]+\/?)"/i);
    if (!hrefMatch) continue;
    const seriesUrl = toAbsoluteUrl(hrefMatch[1]);
    if (seen.has(seriesUrl)) continue;
    seen.add(seriesUrl);

    const titleMatch = block.match(/class="[^"]*\bcomic-card__title\b[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/i);
    const title = titleMatch ? stripHtmlTags(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';
    if (!title) continue;

    const imgMatch = block.match(/<img\b[^>]*>/i);
    const coverRaw = imgMatch ? extractImgSrc(imgMatch[0]) : '';
    const coverUrl = coverRaw ? safeEncodeUrl(toAbsoluteUrl(coverRaw)) : '';

    const chMatch = block.match(/Ch\.?\s*(\d+(?:\.\d+)?)/i);
    const chapterLabel = chMatch ? `ตอนที่ ${chMatch[1]}` : '';
    const type = forcedType ? forcedType.charAt(0).toUpperCase() + forcedType.slice(1) : '';

    items.push({
      id: `mgeko:${seriesUrl}`,
      sourceId: 'mgeko',
      title,
      url: seriesUrl,
      coverUrl,
      type,
      chapterLabel,
      isChapterLink: false,
      linkedSources: [
        {
          sourceId: 'mgeko',
          seriesUrl,
          title,
          latestChapter: chapterLabel || undefined,
          coverUrl: coverUrl || undefined,
        },
      ],
    });
  }

  const hasNextPage = new RegExp(`[?&]page=${page + 1}\\b`, 'i').test(body);
  return { items, page, hasNextPage, maxPage: hasNextPage ? page + 1 : page };
}

export async function fetchMgekoCatalog(
  url: string,
  page: number,
  type?: ComicType,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  const html = await fetchHtml(url, signal);
  return parseMgekoBrowseHtml(html, page, type);
}

export async function searchMgeko(
  query: string,
  mangaOnly = true,
  signal?: AbortSignal
): Promise<MangaCardItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const encoded = encodeURIComponent(trimmed);
  if (mangaOnly) {
    const typedHtml = await fetchHtml(`${MGEKO_BASE}/browse-comics/?q=${encoded}&type=Manga`, signal);
    const typedItems = parseMgekoBrowseHtml(typedHtml, 1, 'manga').items;
    if (typedItems.length > 0) return typedItems;

    // Some manga on Mgeko (e.g. Kagurabachi) have no explicit type tag in their DB.
    const allHtml = await fetchHtml(`${MGEKO_BASE}/browse-comics/?q=${encoded}`, signal);
    return parseMgekoBrowseHtml(allHtml, 1).items.filter(
      (item) => !item.type || item.type.toLowerCase() === 'manga'
    );
  }

  const html = await fetchHtml(`${MGEKO_BASE}/browse-comics/?q=${encoded}`, signal);
  return parseMgekoBrowseHtml(html, 1).items;
}

export function parseMgekoChaptersHtml(html: string): ChapterSummary[] {
  const body = extractBody(html);
  const seen = new Set<string>();
  const chapters: ChapterSummary[] = [];

  for (const m of body.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const inner = m[1];
    const hrefMatch = inner.match(/<a[^>]+href="(\/reader\/[^"]+)"[^>]*>/i);
    if (!hrefMatch) continue;
    const url = toAbsoluteUrl(decodeHtmlEntities(hrefMatch[1]));
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const strongMatch = inner.match(
      /<strong[^>]*class="[^"]*chapter-title[^"]*"[^>]*>([\s\S]*?)<\/strong>/i
    );
    const titleAttr = hrefMatch[0].match(/title="([^"]+)"/i)?.[1] ?? '';
    const rawNum = strongMatch ? stripHtmlTags(strongMatch[1]) : titleAttr || hrefMatch[1];
    const num = extractChapterNum(rawNum) || extractChapterNum(hrefMatch[1]);

    const dtMatch = inner.match(/<time[^>]+datetime="([^"]+)"/i);
    const timeTextMatch = inner.match(/<time[^>]*>([\s\S]*?)<\/time>/i);
    const date = dtMatch
      ? formatMgekoDate(dtMatch[1])
      : timeTextMatch
        ? stripHtmlTags(timeTextMatch[1]).replace(/\s+/g, ' ').trim()
        : '';

    chapters.push({
      number: num,
      title: num ? `ตอนที่ ${num}` : rawNum.trim() || url,
      url,
      date,
    });
  }

  chapters.sort((a, b) => {
    const na = Number.parseFloat(a.number);
    const nb = Number.parseFloat(b.number);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return nb - na;
    return b.number.localeCompare(a.number, undefined, { numeric: true });
  });

  return chapters;
}

export async function fetchMgekoDetail(
  seriesUrl: string,
  signal?: AbortSignal
): Promise<MangaDetail> {
  const cleanUrl = `${seriesUrl.replace(/\/+$/, '')}/`;
  const [html, allChaptersHtml] = await Promise.all([
    fetchHtml(cleanUrl, signal),
    fetchHtml(`${cleanUrl}all-chapters/`, signal),
  ]);
  const body = extractBody(html);

  const titleMatch = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = titleMatch ? stripHtmlTags(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

  const altMatch = body.match(/class="[^"]*alternative-title[^"]*"[^>]*>([\s\S]*?)<\/[^>]+>/i);
  const rawAlt = altMatch ? stripHtmlTags(altMatch[1]).replace(/\s+/g, ' ').trim() : '';
  const altTitles = rawAlt.toLowerCase() === 'updating' ? '' : rawAlt;

  const coverMatch =
    body.match(/<img[^>]+src="(https?:\/\/[^"]+\/media\/manga_covers\/[^"]+)"/i) ??
    html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i);
  const coverUrl = coverMatch ? safeEncodeUrl(toAbsoluteUrl(decodeHtmlEntities(coverMatch[1]))) : '';

  const authorMatch = body.match(/itemprop=["']author["'][^>]*>([\s\S]*?)<\/[^>]+>/i);
  const rawAuthor = authorMatch ? stripHtmlTags(authorMatch[1]).replace(/\s+/g, ' ').trim() : '';
  const author = /^(?:updating|unknown)$/i.test(rawAuthor) ? '' : rawAuthor;

  const statsMatch = body.match(/<div\s+class="header-stats"[\s\S]{0,1200}/i)?.[0] ?? '';
  const statusMatch =
    statsMatch.match(/<strong[^>]*class="(?:ongoing|completed|hiatus)"[^>]*>([\s\S]*?)<\/strong>/i) ??
    body.match(/Status[\s\S]{0,120}\b(Ongoing|Completed|Hiatus)\b/i);
  const status = statusMatch ? stripHtmlTags(statusMatch[1]).trim() : '';

  const genres: string[] = [];
  const seenGenres = new Set<string>();
  const catsBlock = body.match(/<div\s+class="categories"[\s\S]{0,2500}<\/div>/i)?.[0] ?? '';
  for (const m of catsBlock.matchAll(
    /<a[^>]+class="[^"]*property-item[^"]*"[^>]*>([\s\S]*?)<\/a>/gi
  )) {
    const g = stripHtmlTags(m[1]).replace(/\s+/g, ' ').trim();
    if (g && !seenGenres.has(g.toLowerCase())) {
      seenGenres.add(g.toLowerCase());
      genres.push(g);
    }
  }
  const type = detectTypeFromGenres(genres);

  const descMatch = body.match(/<p\s+class="description"[^>]*>([\s\S]*?)<\/p>/i);
  const rawSynopsis = descMatch ? stripHtmlTags(descMatch[1]) : '';
  const synopsis = rawSynopsis.replace(/^[\s\S]*?\bThe Summary is\b\s*/i, '').trim();

  const chapters = parseMgekoChaptersHtml(allChaptersHtml);

  const info: Record<string, string> = {};
  if (status) info['Status'] = status;
  if (type) info['Type'] = type;
  if (author) info['Author'] = author;

  return {
    sourceId: 'mgeko',
    seriesUrl: cleanUrl,
    title,
    altTitles,
    coverUrl,
    synopsis,
    status,
    type,
    released: '',
    author,
    artist: '',
    genres,
    info,
    chapters,
  };
}

function extractNavHref(body: string, classRegex: RegExp): string | null {
  for (const m of body.matchAll(/<a\b[^>]*>/gi)) {
    const tag = m[0];
    const cls = tag.match(/\bclass=["']([^"']*)["']/i)?.[1] ?? '';
    if (!classRegex.test(cls) || /\bisDisabled\b/i.test(cls)) continue;
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1]?.trim() ?? '';
    if (!href || href === '#' || href.startsWith('javascript:')) continue;
    return toAbsoluteUrl(decodeHtmlEntities(href));
  }
  return null;
}

function isValidMgekoPageImage(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  const lower = url.toLowerCase();
  return !/loading\.gif|credits|banner|logo|favicon/i.test(lower);
}

export async function fetchMgekoChapter(
  chapterUrl: string,
  signal?: AbortSignal
): Promise<ChapterData> {
  const html = await fetchHtml(chapterUrl, signal);
  const body = extractBody(html);

  let seriesUrl: string | null = null;
  let seriesTitle = '';
  for (const m of body.matchAll(/<a\b([^>]*\bhref="(\/manga\/[^"/?#]+\/?)"[^>]*)>([\s\S]*?)<\/a>/gi)) {
    const text = stripHtmlTags(m[3]).replace(/\s+/g, ' ').trim();
    const candidateUrl = toAbsoluteUrl(decodeHtmlEntities(m[2]));
    if (!seriesUrl) seriesUrl = candidateUrl;
    if (text) {
      seriesUrl = candidateUrl;
      seriesTitle = text;
      break;
    }
    const titleAttr = m[1].match(/\btitle="([^"]+)"/i)?.[1];
    if (!seriesTitle && titleAttr) {
      seriesTitle = decodeHtmlEntities(titleAttr).trim();
    }
  }
  if (!seriesTitle) {
    const pageTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
    seriesTitle = decodeHtmlEntities(pageTitle)
      .replace(/\s*[-–|].*$/, '')
      .trim();
  }

  const prevUrl = extractNavHref(body, /\b(?:prevchap|prev)\b/i);
  const nextUrl = extractNavHref(body, /\b(?:nextchap|next)\b/i);

  const seen = new Set<string>();
  const images: string[] = [];
  for (const m of body.matchAll(/<img[^>]+class="[^"]*\bmgr-page\b[^"]*"[^>]*>/gi)) {
    const src = extractImgSrc(m[0]);
    if (!isValidMgekoPageImage(src)) continue;
    const encoded = safeEncodeUrl(src);
    if (!seen.has(encoded)) {
      seen.add(encoded);
      images.push(encoded);
    }
  }

  if (images.length === 0) {
    const readerStart = body.search(/<div[^>]+id=["']chapter-reader["'][^>]*>/i);
    if (readerStart !== -1) {
      const rest = body.slice(readerStart);
      const endIdx = rest.search(/class="[^"]*\bchapternav\b|<section\b|<footer\b/i);
      const readerSlice = endIdx === -1 ? rest.slice(0, 60000) : rest.slice(0, endIdx);
      for (const m of readerSlice.matchAll(/<img\b[^>]*>/gi)) {
        const src = extractImgSrc(m[0]);
        if (!isValidMgekoPageImage(src)) continue;
        const encoded = safeEncodeUrl(src);
        if (!seen.has(encoded)) {
          seen.add(encoded);
          images.push(encoded);
        }
      }
    }
  }

  const selectedOpt = body.match(/selected[^>]*>\s*Chapter:\s*(\d+(?:\.\d+)?)/i)?.[1];
  const urlCh = chapterUrl.match(/-chapter-(\d+(?:\.\d+)?)/i)?.[1];
  const chapterNum = selectedOpt || urlCh || '';
  const chapterLabel = chapterNum ? `ตอนที่ ${chapterNum}` : '';

  return {
    sourceId: 'mgeko',
    chapterUrl,
    title: `${seriesTitle} ${chapterLabel}`.trim(),
    chapterLabel,
    chapterNum: chapterNum || undefined,
    seriesUrl,
    seriesTitle,
    prevUrl,
    nextUrl,
    images,
    sources: images.length > 0 ? [{ source: 'Server 1', images }] : [],
  };
}
