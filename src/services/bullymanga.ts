import type { ComicType } from './categories';
import { decodeHtmlEntities, extractBody, stripHtmlTags } from './parser';
import { normalizeChapterNumber } from './seriesMatcher';
import { SOURCE_MAP } from './sources';
import type {
  ChapterData,
  ChapterSummary,
  MangaCardItem,
  MangaDetail,
  PaginatedCards,
} from './types';

const BULLY_BASE = SOURCE_MAP.bullymanga.baseUrl;
const REQUEST_TIMEOUT_MS = 18000;
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

function toAbsoluteUrl(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return trimmed.startsWith('/') ? `${BULLY_BASE}${trimmed}` : `${BULLY_BASE}/${trimmed}`;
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

function mapCountryFlagToType(flag?: string): string {
  const text = (flag ?? '').trim();
  if (text.includes('ญี่ปุ่น')) return 'Manga';
  if (text.includes('เกาหลี')) return 'Manhwa';
  if (text.includes('จีน')) return 'Manhua';
  return '';
}

function cleanBullyTitle(raw: string): string {
  return decodeHtmlEntities(stripHtmlTags(raw))
    .replace(/^(?:อ่าน)?มังงะ\s*เรื่อง\s*/i, '')
    .replace(/\s*อ่านมังงะ.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractRscText(html: string): string {
  const parts: string[] = [];
  const regex = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
  for (const match of html.matchAll(regex)) {
    try {
      parts.push(JSON.parse(`"${match[1]}"`) as string);
    } catch {
      parts.push(match[1]);
    }
  }
  return parts.join('\n');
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
        'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
        Referer: `${BULLY_BASE}/`,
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

export function parseBullyCardList(
  html: string,
  page: number,
  filterType?: ComicType,
  isTypePath = false
): PaginatedCards {
  const body = extractBody(html);
  const articleRegex = /<article\s+class="[^"]*\bcard\b[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
  const seen = new Set<string>();
  const items: MangaCardItem[] = [];

  for (const match of body.matchAll(articleRegex)) {
    const fullTag = match[0];
    const block = match[1];

    const slugMatch =
      fullTag.match(/data-slug="([^"]+)"/i) ??
      block.match(/<h3\s+class="card__title"[^>]*>[\s\S]*?<a[^>]+href="\/([^"/?#]+)"/i);
    const slug = slugMatch?.[1]?.trim() ?? '';
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    const url = `${BULLY_BASE}/${slug}`;

    const titleMatch = block.match(/<h3\s+class="card__title"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
    const altMatch = block.match(/<img[^>]+alt="([^"]+)"/i);
    const title =
      (titleMatch ? stripHtmlTags(titleMatch[1]).replace(/\s+/g, ' ').trim() : '') ||
      (altMatch ? decodeHtmlEntities(altMatch[1]).replace(/^ปกมังงะ\s*/i, '').trim() : '');
    if (!title) continue;

    const coverMatch = block.match(/<img[^>]+src="([^"]+)"/i);
    const coverUrl = coverMatch ? safeEncodeUrl(toAbsoluteUrl(decodeHtmlEntities(coverMatch[1]))) : '';

    const flagMatch = block.match(/class="[^"]*\bcard__cc\b[^"]*"[^>]*aria-label="([^"]+)"/i);
    const detectedType =
      mapCountryFlagToType(flagMatch?.[1]) ||
      (isTypePath && filterType ? filterType.charAt(0).toUpperCase() + filterType.slice(1) : '');

    if (filterType && !isTypePath && detectedType.toLowerCase() !== filterType) {
      continue;
    }

    const chMatch = block.match(/<span\s+class="[^"]*\bcard__ch\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const chRaw = chMatch ? stripHtmlTags(chMatch[1]).replace(/\s+/g, ' ').trim() : '';
    const chapterLabel = chRaw.replace(/^ตอน\s+(\d)/, 'ตอนที่ $1');

    items.push({
      id: `bullymanga:${url}`,
      sourceId: 'bullymanga',
      title,
      url,
      coverUrl,
      type: detectedType,
      chapterLabel,
      isChapterLink: false,
      linkedSources: [
        {
          sourceId: 'bullymanga',
          seriesUrl: url,
          title,
          latestChapter: chapterLabel || undefined,
          coverUrl: coverUrl || undefined,
        },
      ],
    });
  }

  let maxPage = page;
  for (const m of body.matchAll(/href="\/genres\/[^"/]+\/(\d+)"/gi)) {
    const p = Number.parseInt(m[1], 10);
    if (Number.isFinite(p) && p > maxPage) maxPage = p;
  }
  const hasNextPage =
    maxPage > page ||
    new RegExp(`href="/genres/[^"/]+/${page + 1}"`, 'i').test(body) ||
    /rel=["']next["']/i.test(body);

  return { items, page, hasNextPage, maxPage };
}

export async function fetchBullyCatalog(
  url: string,
  page: number,
  type?: ComicType,
  isTypePath = false,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  const html = await fetchHtml(url, signal);
  return parseBullyCardList(html, page, type, isTypePath);
}

export async function searchBully(
  query: string,
  mangaOnly = true,
  signal?: AbortSignal
): Promise<MangaCardItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const html = await fetchHtml(
    `${BULLY_BASE}/search?keyword=${encodeURIComponent(trimmed)}`,
    signal
  );
  return parseBullyCardList(html, 1, mangaOnly ? 'manga' : undefined, false).items;
}

export async function fetchBullyDetail(
  seriesUrl: string,
  signal?: AbortSignal
): Promise<MangaDetail> {
  const cleanUrl = seriesUrl.replace(/\/+$/, '');
  const html = await fetchHtml(cleanUrl, signal);
  const body = extractBody(html);
  const rsc = extractRscText(html);

  const rscTitleMatch = rsc.match(/"TitleManga":"((?:\\.|[^"\\])*)"/);
  let rscTitle = '';
  if (rscTitleMatch) {
    try {
      rscTitle = JSON.parse(`"${rscTitleMatch[1]}"`) as string;
    } catch {
      rscTitle = rscTitleMatch[1];
    }
  }
  const h1Match = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = rscTitle.trim() || (h1Match ? cleanBullyTitle(h1Match[1]) : '');

  const ogImg = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i)?.[1];
  const fallbackImg = body.match(/src="(\/img\/facecat\/[^"]+)"/i)?.[1];
  const coverUrl = safeEncodeUrl(toAbsoluteUrl(decodeHtmlEntities(ogImg ?? fallbackImg ?? '')));

  const synMatch = body.match(/<p\s+class="d-sum"[^>]*>([\s\S]*?)<\/p>/i);
  const synopsis = synMatch ? stripHtmlTags(synMatch[1]) : '';

  const typeMatch = body.match(
    /<dt>ประเภท<\/dt>\s*<dd[^>]*>[\s\S]*?\/genres\/(Manga|Manhwa|Manhua)/i
  );
  const type = typeMatch
    ? typeMatch[1].charAt(0).toUpperCase() + typeMatch[1].slice(1).toLowerCase()
    : '';

  const ratingMatch = body.match(/<dt>คะแนน<\/dt>\s*<dd[^>]*>([\d.]+)/i);
  const rating = ratingMatch?.[1] ?? '';

  const genres: string[] = [];
  const chipsMatch = body.match(/class="chips"[^>]*>([\s\S]*?)<\/div>/i);
  if (chipsMatch) {
    for (const m of chipsMatch[1].matchAll(/<a[^>]+href="\/genres\/[^"]+"[^>]*>([\s\S]*?)<\/a>/gi)) {
      const g = stripHtmlTags(m[1]).replace(/\s+/g, ' ').trim();
      if (g) genres.push(g);
    }
  }

  const seenUrls = new Set<string>();
  const chapters: ChapterSummary[] = [];

  const epArrayMatch = rsc.match(/"episodes":(\[[\s\S]*?\])/);
  if (epArrayMatch) {
    try {
      const parsed = JSON.parse(epArrayMatch[1]) as Array<{
        label?: string;
        href?: string;
        dateText?: string;
      }>;
      if (Array.isArray(parsed)) {
        for (const ep of parsed) {
          const chUrl = toAbsoluteUrl(String(ep.href ?? ''));
          if (!chUrl || seenUrls.has(chUrl)) continue;
          seenUrls.add(chUrl);
          const num =
            normalizeChapterNumber(ep.label, chUrl) || String(ep.label ?? '').trim();
          chapters.push({
            number: num,
            title: num ? `ตอนที่ ${num}` : chUrl,
            url: chUrl,
            date: String(ep.dateText ?? '').trim(),
          });
        }
      }
    } catch {
      // Fallback to HTML anchors below.
    }
  }

  if (chapters.length === 0) {
    for (const m of body.matchAll(/href="(\/[^"/?#]+-ep[^"/?#]+)"/gi)) {
      const chUrl = toAbsoluteUrl(m[1]);
      if (!chUrl || seenUrls.has(chUrl)) continue;
      seenUrls.add(chUrl);
      const num = normalizeChapterNumber(undefined, chUrl);
      chapters.push({
        number: num,
        title: num ? `ตอนที่ ${num}` : m[1],
        url: chUrl,
        date: '',
      });
    }
  }

  chapters.sort((a, b) => {
    const na = Number.parseFloat(a.number);
    const nb = Number.parseFloat(b.number);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return nb - na;
    return b.number.localeCompare(a.number, undefined, { numeric: true });
  });

  const info: Record<string, string> = {};
  if (type) info['Type'] = type;

  return {
    sourceId: 'bullymanga',
    seriesUrl: cleanUrl,
    title,
    altTitles: '',
    coverUrl,
    rating,
    synopsis,
    status: '',
    type,
    released: '',
    author: '',
    artist: '',
    genres,
    info,
    chapters,
  };
}

export async function fetchBullyChapter(
  chapterUrl: string,
  signal?: AbortSignal
): Promise<ChapterData> {
  const html = await fetchHtml(chapterUrl, signal);
  const rsc = extractRscText(html);

  let images: string[] = [];
  const imgArrayMatch = rsc.match(/"images":(\[[^\]]*\])/);
  if (imgArrayMatch) {
    try {
      const parsed = JSON.parse(imgArrayMatch[1]) as unknown[];
      if (Array.isArray(parsed)) {
        images = parsed
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => safeEncodeUrl(toAbsoluteUrl(item)));
      }
    } catch {
      images = [];
    }
  }

  if (images.length === 0) {
    const seen = new Set<string>();
    for (const m of html.matchAll(/\/img\/backcat\/[^"'\s\\<>]+\.(?:jpg|jpeg|png|webp|avif)/gi)) {
      const full = safeEncodeUrl(toAbsoluteUrl(m[0]));
      if (!seen.has(full)) {
        seen.add(full);
        images.push(full);
      }
    }
  }

  const seriesHrefMatch = rsc.match(/"seriesHref":"([^"]+)"/);
  const seriesUrl = seriesHrefMatch?.[1] ? toAbsoluteUrl(seriesHrefMatch[1]) : null;

  const titleMatch =
    rsc.match(/"TitleManga":"((?:\\.|[^"\\])*)"/) ??
    rsc.match(/"title":"((?:\\.|[^"\\])*)"/);
  let seriesTitle = '';
  if (titleMatch) {
    try {
      seriesTitle = JSON.parse(`"${titleMatch[1]}"`) as string;
    } catch {
      seriesTitle = titleMatch[1];
    }
  }

  const prevMatch = rsc.match(/"prev":"([^"]*)"/);
  const nextMatch = rsc.match(/"next":"([^"]*)"/);
  const prevUrl = prevMatch?.[1] ? toAbsoluteUrl(prevMatch[1]) : null;
  const nextUrl = nextMatch?.[1] ? toAbsoluteUrl(nextMatch[1]) : null;

  const numMatch = rsc.match(/"num":"([^"]+)"/) ?? chapterUrl.match(/-ep0*(\d+(?:\.\d+)?)/i);
  const rawNum = numMatch?.[1] ?? '';
  const chapterNum = normalizeChapterNumber(rawNum) || rawNum;
  const chapterLabel = chapterNum ? `ตอนที่ ${chapterNum}` : '';

  return {
    sourceId: 'bullymanga',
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
