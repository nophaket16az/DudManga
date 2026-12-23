import type {
  ChapterData,
  ChapterSource,
  ChapterSummary,
  MangaCardItem,
  MangaDetail,
  PaginatedCards,
} from './types';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
  reg: '®',
  trade: '™',
};

export function decodeHtmlEntities(input: string): string {
  if (!input) return '';
  return input
    .replace(/&#(\d+);/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _match;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _match;
    })
    .replace(/&([a-zA-Z]+);/g, (_match, name: string) => {
      const key = name.toLowerCase();
      return key in NAMED_ENTITIES ? NAMED_ENTITIES[key] : _match;
    });
}

export function stripHtmlTags(input: string): string {
  if (!input) return '';
  const withBreaks = input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeHtmlEntities(withBreaks)
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function extractBody(html: string): string {
  const idx = html.search(/<body\b/i);
  return idx === -1 ? html : html.slice(idx);
}

export function normalizeUrl(url: string): string {
  const trimmed = (url ?? '').trim();
  if (!trimmed) return '';
  let normalized = trimmed;
  try {
    normalized = decodeURI(trimmed);
  } catch {
    normalized = trimmed;
  }
  return normalized.toLowerCase().replace(/\/+$/, '');
}

function getAttrValue(tag: string, attrName: string): string {
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Matches double-quoted, single-quoted, or unquoted attribute values.
  const regex = new RegExp(
    `\\b${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`,
    'i'
  );
  const match = tag.match(regex);
  if (!match) return '';
  const raw = match[1] ?? match[2] ?? match[3] ?? '';
  // Unquoted URLs ending right before "/>" may carry a trailing slash in naive regexes.
  return decodeHtmlEntities(raw.replace(/\/+$/, (suffix) => (raw.startsWith('http') && tag.endsWith('/>') && raw === match[3] ? suffix.slice(0, 0) : suffix)).trim());
}

export function extractImgSrc(imgTag: string): string {
  if (!imgTag) return '';
  const candidates = ['data-lazy-src', 'data-src', 'src'];
  for (const attr of candidates) {
    const val = getAttrValue(imgTag, attr);
    if (val && /^https?:\/\//i.test(val)) {
      return val.replace(/\/(?=>|$)/, '');
    }
  }
  return '';
}

function cleanText(raw?: string): string {
  return raw ? stripHtmlTags(raw).replace(/\s+/g, ' ').trim() : '';
}

function extractPagination(body: string, currentPage: number): { hasNextPage: boolean; maxPage: number } {
  const pagMatch = body.match(/<div\s+class="[^"]*\bpagination\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  if (!pagMatch) {
    return { hasNextPage: false, maxPage: currentPage };
  }
  const block = pagMatch[1];
  const hasNextPage = /class="[^"]*\bnext\b[^"]*"/i.test(block);
  let maxPage = currentPage;
  const pageMatches = block.matchAll(/page-numbers[^>]*>([\d,\s]+)</gi);
  for (const m of pageMatches) {
    const parsed = Number.parseInt(m[1].replace(/[,\s]/g, ''), 10);
    if (Number.isFinite(parsed) && parsed > maxPage) {
      maxPage = parsed;
    }
  }
  return { hasNextPage, maxPage };
}

export function parseCardList(
  html: string,
  source: 'author' | 'search',
  page: number
): PaginatedCards {
  const body = extractBody(html);
  const startIdx = body.indexOf('postbody');
  const slicedFromStart = startIdx === -1 ? body : body.slice(startIdx);

  const pagIdx = slicedFromStart.search(/<div\s+class="[^"]*\bpagination\b/i);
  const sidebarIdx = slicedFromStart.search(/id=["']sidebar["']/i);
  const footerIdx = slicedFromStart.search(/id=["']footer["']/i);
  const endCandidates = [pagIdx, sidebarIdx, footerIdx].filter((n) => n !== -1);
  const endIdx = endCandidates.length > 0 ? Math.min(...endCandidates) : slicedFromStart.length;

  const listRegion = slicedFromStart.slice(0, endIdx);
  const blocks = listRegion.split(/<div\s+class="bs"\s*>/i).slice(1);

  const items: MangaCardItem[] = [];
  for (const block of blocks) {
    const anchorMatch = block.match(/<a\b[^>]*>/i);
    if (!anchorMatch) continue;
    const anchorTag = anchorMatch[0];
    const url = getAttrValue(anchorTag, 'href');
    if (!url || !/^https?:\/\//i.test(url)) continue;

    const ttMatch = block.match(/<div\s+class="tt"[^>]*>([\s\S]*?)<\/div>/i);
    const title = cleanText(ttMatch?.[1]) || getAttrValue(anchorTag, 'title');
    if (!title) continue;

    const imgMatch = block.match(/<img\b[^>]*>/i);
    const coverUrl = imgMatch ? extractImgSrc(imgMatch[0]) : '';

    const typeMatch = block.match(/<span\s+class="(?:type|typename)\s+[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
    const type = cleanText(typeMatch?.[1]);

    const epMatch = block.match(/<div\s+class="epxs"[^>]*>([\s\S]*?)<\/div>/i);
    const chapterLabel = cleanText(epMatch?.[1]);

    const ratingMatch = block.match(/<div\s+class="numscore"[^>]*>([\s\S]*?)<\/div>/i);
    const rating = cleanText(ratingMatch?.[1]) || undefined;

    items.push({
      id: url,
      title,
      url,
      coverUrl,
      type,
      chapterLabel,
      rating,
      isChapterLink: source === 'author',
    });
  }

  const { hasNextPage, maxPage } = extractPagination(body, page);
  return {
    items,
    page,
    hasNextPage,
    maxPage,
  };
}

export function groupUpdatesBySeries(items: MangaCardItem[]): MangaCardItem[] {
  const groups = new Map<string, MangaCardItem[]>();
  const order: string[] = [];

  for (const item of items) {
    const key = item.title.trim().toLowerCase();
    const existing = groups.get(key);
    if (existing) {
      existing.push(item);
    } else {
      groups.set(key, [item]);
      order.push(key);
    }
  }

  return order.map((key) => {
    const group = groups.get(key)!;
    const newest = group[0];
    return {
      ...newest,
      extraChaptersCount: group.length - 1,
      recentChapters: group.map((ch) => ({
        chapterLabel: ch.chapterLabel,
        url: ch.url,
      })),
    };
  });
}

export function parseMangaDetail(html: string, seriesUrl: string): MangaDetail {
  const body = extractBody(html);

  const titleMatch = body.match(/<h1[^>]*class="[^"]*entry-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
  const title = cleanText(titleMatch?.[1]);

  const altMatch = body.match(/<div\s+class="seriestualt"[^>]*>([\s\S]*?)<\/div>/i);
  const altTitles = cleanText(altMatch?.[1]);

  const thumbMatch = body.match(/<div\s+class="thumb"[\s\S]*?<\/div>/i);
  const thumbImgMatch = thumbMatch?.[0].match(/<img\b[^>]*>/i);
  const coverUrl = thumbImgMatch ? extractImgSrc(thumbImgMatch[0]) : '';

  const ratingAttrMatch = body.match(/itemprop=["']ratingValue["'][^>]*content=["']([^"']+)["']/i);
  const ratingTextMatch = body.match(/<div\s+class="num"[^>]*>([^<]+)<\/div>/i);
  const rating = cleanText(ratingAttrMatch?.[1] ?? ratingTextMatch?.[1]);

  const synMatch = body.match(/itemprop=["']description["'][^>]*>([\s\S]*?)<\/div>/i);
  const synopsis = synMatch ? stripHtmlTags(synMatch[1]) : '';

  const info: Record<string, string> = {};
  const tableMatch = body.match(/<table\s+class="infotable"[^>]*>([\s\S]*?)<\/table>/i);
  if (tableMatch) {
    const rowMatches = tableMatch[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const row of rowMatches) {
      const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
      if (cells.length >= 2) {
        const key = cleanText(cells[0][1]);
        const value = cleanText(cells[1][1]);
        if (key && value && value !== '?') {
          info[key] = value;
        }
      }
    }
  }

  const genreBlockMatch =
    body.match(/<div\s+class="seriestugenre"[^>]*>([\s\S]*?)<\/div>/i) ??
    body.match(/<div\s+class="mgen"[^>]*>([\s\S]*?)<\/div>/i);
  const genres: string[] = [];
  if (genreBlockMatch) {
    const genreLinks = genreBlockMatch[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi);
    for (const m of genreLinks) {
      const g = cleanText(m[1]);
      if (g) genres.push(g);
    }
  }

  const chapters: ChapterSummary[] = [];
  const clStart = body.search(/id=["']chapterlist["']|class=["'][^"']*\beplister\b/i);
  if (clStart !== -1) {
    const clSection = body.slice(clStart);
    const listEnd = clSection.search(/<\/ul>/i);
    const chapterBlock = listEnd === -1 ? clSection : clSection.slice(0, listEnd);
    const liMatches = chapterBlock.matchAll(/<li[^>]*data-num=["']([^"']*)["'][^>]*>([\s\S]*?)<\/li>/gi);
    for (const li of liMatches) {
      const number = decodeHtmlEntities(li[1]).trim();
      const liBody = li[2];
      const aMatch = liBody.match(/<a\b[^>]*>/i);
      const url = aMatch ? getAttrValue(aMatch[0], 'href') : '';
      if (!url || !/^https?:\/\//i.test(url)) continue;
      const chTitleMatch = liBody.match(/<span\s+class="chapternum"[^>]*>([\s\S]*?)<\/span>/i);
      const chDateMatch = liBody.match(/<span\s+class="chapterdate"[^>]*>([\s\S]*?)<\/span>/i);
      const chTitle = cleanText(chTitleMatch?.[1]) || `ตอนที่ ${number}`;
      const date = cleanText(chDateMatch?.[1]);
      chapters.push({ number, title: chTitle, url, date });
    }
  }

  return {
    seriesUrl,
    title,
    altTitles,
    coverUrl,
    rating,
    synopsis,
    status: info['สถานะ'] ?? '',
    type: info['ประเภท'] ?? '',
    released: info['วันที่ปล่อย'] ?? '',
    author: info['นักเขียน'] ?? '',
    artist: info['นักวาด'] ?? '',
    genres,
    info,
    chapters,
  };
}

function isValidPageImageUrl(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  const lower = url.toLowerCase();
  if (lower.includes('readerarea.svg') || lower.includes('loader.svg') || lower.includes('loading.gif')) {
    return false;
  }
  return true;
}

function extractChapterLabel(title: string): string {
  const match = title.match(/ตอนที่\s*[\d.,-]+/);
  return match ? match[0].trim() : title;
}

interface RawTsReader {
  prevUrl?: string;
  nextUrl?: string;
  defaultSource?: string;
  sources?: { source?: string; images?: unknown[] }[];
}

export function parseChapter(html: string, chapterUrl: string): ChapterData {
  const body = extractBody(html);

  const titleMatch = body.match(/<h1[^>]*class="[^"]*entry-title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
  const title = cleanText(titleMatch?.[1]);

  const allcMatch = body.match(/<div\s+class="allc"[^>]*>[\s\S]*?<a\b([^>]*)>([\s\S]*?)<\/a>/i);
  const seriesUrl = allcMatch ? getAttrValue(`<a ${allcMatch[1]}>`, 'href') || null : null;
  const seriesTitle = allcMatch ? cleanText(allcMatch[2]) : '';

  let prevUrl: string | null = null;
  let nextUrl: string | null = null;
  const sources: ChapterSource[] = [];

  const tsMatch = body.match(/ts_reader\.run\(\s*(\{[\s\S]*?\})\s*\);/);
  if (tsMatch) {
    try {
      const parsed = JSON.parse(tsMatch[1]) as RawTsReader;
      prevUrl = typeof parsed.prevUrl === 'string' && parsed.prevUrl.trim() ? parsed.prevUrl.trim() : null;
      nextUrl = typeof parsed.nextUrl === 'string' && parsed.nextUrl.trim() ? parsed.nextUrl.trim() : null;
      if (Array.isArray(parsed.sources)) {
        for (const s of parsed.sources) {
          const imgs = Array.isArray(s.images)
            ? s.images
                .filter((img): img is string => typeof img === 'string')
                .map((img) => img.trim())
                .filter(isValidPageImageUrl)
            : [];
          if (imgs.length > 0) {
            sources.push({
              source: typeof s.source === 'string' && s.source.trim() ? s.source.trim() : `Server ${sources.length + 1}`,
              images: imgs,
            });
          }
        }
      }
    } catch {
      // Fallback to #readerarea below if JSON fails to parse.
    }
  }

  let images = sources[0]?.images ?? [];

  if (images.length === 0) {
    const readerMatch = body.match(/<div\s+id=["']readerarea["'][^>]*>([\s\S]*?)<\/div>/i);
    if (readerMatch) {
      const fallbackImages: string[] = [];
      const imgTags = readerMatch[1].matchAll(/<img\b[^>]*>/gi);
      for (const m of imgTags) {
        const src = extractImgSrc(m[0]);
        if (isValidPageImageUrl(src)) {
          fallbackImages.push(src);
        }
      }
      if (fallbackImages.length > 0) {
        images = fallbackImages;
        sources.push({ source: 'Server 1', images: fallbackImages });
      }
    }
  }

  return {
    chapterUrl,
    title,
    chapterLabel: extractChapterLabel(title),
    seriesUrl,
    seriesTitle,
    prevUrl,
    nextUrl,
    images,
    sources,
  };
}
