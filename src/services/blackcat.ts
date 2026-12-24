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

const BLACKCAT_BASE = SOURCE_MAP.blackcat.baseUrl;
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

function cleanChapterNum(raw: string | number): string {
  return String(raw ?? '').trim().replace(/\.0+$/, '');
}

function capitalizeType(type?: ComicType): string {
  if (!type) return '';
  return type.charAt(0).toUpperCase() + type.slice(1);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
        Referer: `${BLACKCAT_BASE}/`,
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

function extractAttr(tag: string, name: string): string {
  const regex = new RegExp(`\\b${escapeRegExp(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = tag.match(regex);
  return match ? decodeHtmlEntities(match[1] ?? match[2] ?? '').trim() : '';
}

export function parseBlackcatCardList(
  html: string,
  page: number,
  forcedType?: ComicType
): PaginatedCards {
  const body = extractBody(html);
  const articleRegex = /<article\s+class="[^"]*\bmanga-card\b[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
  const seen = new Set<string>();
  const items: MangaCardItem[] = [];

  for (const match of body.matchAll(articleRegex)) {
    const block = match[1];
    const urlMatch = block.match(/href="(https?:\/\/mangablackcat\.com\/manga\/[^"/?#]+)"/i);
    const url = urlMatch ? urlMatch[1].replace(/\/+$/, '') : '';
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const imgTag = block.match(/<img\b[^>]*>/i)?.[0] ?? '';
    const coverUrl = imgTag ? safeEncodeUrl(extractImgSrc(imgTag)) : '';

    const headingMatch = block.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i);
    const title =
      (headingMatch ? stripHtmlTags(headingMatch[1]).replace(/\s+/g, ' ').trim() : '') ||
      extractAttr(imgTag, 'alt') ||
      stripHtmlTags(block.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!title) continue;

    const countMatch = block.match(/(\d+(?:\.\d+)?)\s*ตอน/);
    const epMatch = block.match(/ตอนที่\s*(\d+(?:\.\d+)?)/);
    const chapterNum = countMatch?.[1] ?? epMatch?.[1] ?? '';
    const chapterLabel = chapterNum ? `ตอนที่ ${cleanChapterNum(chapterNum)}` : '';

    let type = capitalizeType(forcedType);
    if (!type) {
      if (/\bmanhwa\b|มังงะเกาหลี|มังฮวา/i.test(block)) type = 'Manhwa';
      else if (/\bmanhua\b|มังงะจีน|มันฮวา/i.test(block)) type = 'Manhua';
      else if (/\bmanga\b|มังงะญี่ปุ่น/i.test(block)) type = 'Manga';
    }

    items.push({
      id: `blackcat:${url}`,
      sourceId: 'blackcat',
      title,
      url,
      coverUrl,
      type,
      chapterLabel,
      isChapterLink: false,
      linkedSources: [
        {
          sourceId: 'blackcat',
          seriesUrl: url,
          title,
          latestChapter: chapterLabel || undefined,
          coverUrl: coverUrl || undefined,
        },
      ],
    });
  }

  let maxPage = page;
  for (const m of body.matchAll(/href="[^"]*[?&]page=(\d+)"/gi)) {
    const p = Number.parseInt(m[1], 10);
    if (Number.isFinite(p) && p > maxPage) maxPage = p;
  }
  const hasNextPage = maxPage > page || /rel=["']next["']/i.test(body);

  return { items, page, hasNextPage, maxPage };
}

export async function fetchBlackcatCatalog(
  url: string,
  page: number,
  type?: ComicType,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  const html = await fetchHtml(url, signal);
  return parseBlackcatCardList(html, page, type);
}

export async function searchBlackcat(
  query: string,
  mangaOnly = true,
  signal?: AbortSignal
): Promise<MangaCardItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const html = await fetchHtml(`${BLACKCAT_BASE}/search?q=${encodeURIComponent(trimmed)}`, signal);
  const parsed = parseBlackcatCardList(html, 1);
  if (!mangaOnly) return parsed.items;
  return parsed.items.filter((item) => !item.type || item.type.toLowerCase() === 'manga');
}

function extractBlackcatChaptersFromHtml(html: string, slug: string): ChapterSummary[] {
  const body = extractBody(html);
  const escapedSlug = escapeRegExp(slug);
  const regex = new RegExp(
    `href="(https?:\\/\\/mangablackcat\\.com\\/manga\\/${escapedSlug}\\/(\\d+(?:\\.\\d+)?))"`,
    'gi'
  );
  const byNum = new Map<string, ChapterSummary>();

  for (const match of body.matchAll(regex)) {
    const url = match[1];
    const rawNum = match[2];
    const cleanNum = cleanChapterNum(rawNum);
    if (!cleanNum) continue;
    const existing = byNum.get(cleanNum);
    if (!existing || (!existing.url.endsWith('.0') && url.endsWith('.0'))) {
      byNum.set(cleanNum, {
        number: cleanNum,
        title: `ตอนที่ ${cleanNum}`,
        url,
        date: '',
      });
    }
  }

  return [...byNum.values()].sort((a, b) => {
    const na = Number.parseFloat(a.number);
    const nb = Number.parseFloat(b.number);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return nb - na;
    return b.number.localeCompare(a.number, undefined, { numeric: true });
  });
}

export async function fetchBlackcatDetail(
  seriesUrl: string,
  signal?: AbortSignal
): Promise<MangaDetail> {
  const cleanUrl = seriesUrl.replace(/\/+$/, '');
  const slugMatch = cleanUrl.match(/\/manga\/([^/?#]+)/i);
  const slug = slugMatch?.[1] ?? '';
  if (!slug) {
    throw new Error('ลิงก์เรื่องของ BlackCat ไม่ถูกต้อง');
  }

  const html = await fetchHtml(cleanUrl, signal);
  const body = extractBody(html);

  const titleMatch = body.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = titleMatch ? stripHtmlTags(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

  const ogImgMatch = html.match(/<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']/i);
  const fallbackImg = body.match(/<img[^>]+src=["'](https?:\/\/mangablackcat\.com\/storage\/[^"']+)["']/i)?.[1];
  const coverUrl = safeEncodeUrl(decodeHtmlEntities(ogImgMatch?.[1] ?? fallbackImg ?? ''));

  const descMatch = html.match(
    /<meta\s+(?:property=["']og:description["']|name=["']description["'])\s+content=["']([^"']+)["']/i
  );
  const synopsis = descMatch ? decodeHtmlEntities(descMatch[1]).trim() : '';

  const ratingMatch = html.match(
    /rating-stars[\s\S]{0,600}(?:&quot;average&quot;|"average")\s*:\s*(\d+(?:\.\d+)?)/i
  );
  const rating = ratingMatch?.[1] ?? '';

  const genres: string[] = [];
  const seenGenres = new Set<string>();
  let type = '';
  for (const m of body.matchAll(
    /<a[^>]+href="https?:\/\/mangablackcat\.com\/genre\/([^"/?#]+)"[^>]*>([\s\S]*?)<\/a>/gi
  )) {
    const gSlug = decodeURIComponent(m[1]).toLowerCase();
    const label = stripHtmlTags(m[2]).replace(/\s+/g, ' ').trim();
    if (gSlug === 'manga' && !type) type = 'Manga';
    else if (gSlug === 'manhwa' && !type) type = 'Manhwa';
    else if (gSlug === 'manhua' && !type) type = 'Manhua';
    if (label && !seenGenres.has(label.toLowerCase())) {
      seenGenres.add(label.toLowerCase());
      genres.push(label);
    }
  }

  let chapters = extractBlackcatChaptersFromHtml(html, slug);

  // Detail page paginates chapters after 20; the chapter reader page contains the full dropdown list.
  if (chapters.length > 0 && /page=2\b/i.test(body)) {
    try {
      const chHtml = await fetchHtml(chapters[0].url, signal);
      const fullChapters = extractBlackcatChaptersFromHtml(chHtml, slug);
      if (fullChapters.length > chapters.length) {
        chapters = fullChapters;
      }
    } catch {
      // Keep the chapters already parsed from the detail page.
    }
  }

  // The page lists the oldest chapters first; the newest one is dated only by the page's own data.
  const updatedDay = html.match(/"dateModified"\s*:\s*"(\d{4}-\d{2}-\d{2})/)?.[1];
  if (chapters.length > 0 && updatedDay) chapters[0] = { ...chapters[0], date: updatedDay };

  const info: Record<string, string> = {};
  if (type) info['Type'] = type;

  return {
    sourceId: 'blackcat',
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

export async function fetchBlackcatChapter(
  chapterUrl: string,
  signal?: AbortSignal
): Promise<ChapterData> {
  const match = chapterUrl.match(/\/manga\/([^/?#]+)\/([^/?#]+)/i);
  if (!match) {
    throw new Error('ลิงก์ตอนของ BlackCat ไม่ถูกต้อง');
  }
  const slug = match[1];
  const rawNum = match[2];
  const cleanNum = cleanChapterNum(rawNum);
  const seriesUrl = `${BLACKCAT_BASE}/manga/${slug}`;

  const html = await fetchHtml(chapterUrl, signal);
  const body = extractBody(html);

  const seriesLinkRegex = new RegExp(
    `<a[^>]+href="${escapeRegExp(seriesUrl)}"[^>]*>([\\s\\S]*?)<\\/a>`,
    'i'
  );
  const seriesTitleMatch = body.match(seriesLinkRegex);
  const pageTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const seriesTitle =
    (seriesTitleMatch ? stripHtmlTags(seriesTitleMatch[1]).replace(/\s+/g, ' ').trim() : '') ||
    (pageTitleMatch
      ? decodeHtmlEntities(pageTitleMatch[1])
          .replace(/\s*[-–|].*$/, '')
          .trim()
      : slug);

  const seenImages = new Set<string>();
  const images: string[] = [];
  for (const m of body.matchAll(
    /<img[^>]+src=["'](https?:\/\/cdn\.mangablackcat\.com\/[^"']+)["']/gi
  )) {
    const imgUrl = safeEncodeUrl(decodeHtmlEntities(m[1]));
    if (imgUrl && !seenImages.has(imgUrl)) {
      seenImages.add(imgUrl);
      images.push(imgUrl);
    }
  }

  const allChapters = extractBlackcatChaptersFromHtml(html, slug);
  const idx = allChapters.findIndex((c) => c.number === cleanNum);
  // allChapters is sorted newest -> oldest: older (prev) is idx + 1, newer (next) is idx - 1.
  const prevUrl = idx !== -1 && idx + 1 < allChapters.length ? allChapters[idx + 1].url : null;
  const nextUrl = idx > 0 ? allChapters[idx - 1].url : null;

  const chapterLabel = cleanNum ? `ตอนที่ ${cleanNum}` : '';
  return {
    sourceId: 'blackcat',
    chapterUrl,
    title: `${seriesTitle} ${chapterLabel}`.trim(),
    chapterLabel,
    chapterNum: normalizeChapterNumber(cleanNum) || cleanNum || undefined,
    seriesUrl,
    seriesTitle,
    prevUrl,
    nextUrl,
    images,
    sources: images.length > 0 ? [{ source: 'Server 1', images }] : [],
  };
}
