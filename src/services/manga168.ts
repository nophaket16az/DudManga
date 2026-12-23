import { decodeHtmlEntities, stripHtmlTags } from './parser';
import { normalizeChapterNumber } from './seriesMatcher';
import { SOURCE_MAP } from './sources';
import type {
  ChapterData,
  ChapterSummary,
  MangaCardItem,
  MangaDetail,
  PaginatedCards,
} from './types';

const MANGA168_BASE = SOURCE_MAP.manga168.baseUrl;
const REQUEST_TIMEOUT_MS = 18000;
const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Uint8Array(256);
BASE64_LOOKUP.fill(255);
for (let i = 0; i < BASE64_CHARS.length; i++) {
  BASE64_LOOKUP[BASE64_CHARS.charCodeAt(i)] = i;
}

const MAX_DETAIL_CACHE = 200;

interface CachedDetailMeta {
  mangaId: string;
  seriesUrl: string;
  title: string;
  chapters: ChapterSummary[];
}

const detailMetaCache = new Map<string, CachedDetailMeta>();

function setDetailMetaCache(key: string, meta: CachedDetailMeta): void {
  if (!key) return;
  if (detailMetaCache.has(key)) {
    detailMetaCache.delete(key);
  } else if (detailMetaCache.size >= MAX_DETAIL_CACHE) {
    const oldest = detailMetaCache.keys().next().value;
    if (oldest !== undefined) detailMetaCache.delete(oldest);
  }
  detailMetaCache.set(key, meta);
}

function cleanChapterNum(raw: string | number): string {
  return String(raw ?? '').trim().replace(/\.0+$/, '');
}

function formatMangaType(raw?: string): string {
  const cleaned = String(raw ?? '').trim();
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  const len = clean.length;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const outLen = Math.floor((len * 3) / 4) - padding;
  if (outLen <= 0) return new Uint8Array(0);

  const out = new Uint8Array(outLen);
  let outIdx = 0;
  for (let i = 0; i < len; i += 4) {
    const c0 = BASE64_LOOKUP[clean.charCodeAt(i)];
    const c1 = BASE64_LOOKUP[clean.charCodeAt(i + 1)];
    const ch2 = i + 2 < len ? clean.charCodeAt(i + 2) : 61;
    const ch3 = i + 3 < len ? clean.charCodeAt(i + 3) : 61;
    const c2 = ch2 === 61 ? 0 : BASE64_LOOKUP[ch2];
    const c3 = ch3 === 61 ? 0 : BASE64_LOOKUP[ch3];

    if (c0 === 255 || c1 === 255 || (ch2 !== 61 && c2 === 255) || (ch3 !== 61 && c3 === 255)) {
      throw new Error('Invalid base64 character');
    }

    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (outIdx < outLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < outLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < outLen) out[outIdx++] = triple & 0xff;
  }
  return out;
}

function decodeUtf8Bytes(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(bytes);
  }
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
      const b1 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const cp =
        ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const adj = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
    }
  }
  return out;
}

function filterValidImageUrls(list: unknown[]): string[] {
  const result: string[] = [];
  for (const entry of list) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      result.push(trimmed);
    }
  }
  return result;
}

export function decodeManga168Images(
  payload: unknown,
  mangaId: string | number,
  chapterNum: string | number
): string[] {
  const obj = payload as { data?: unknown; p?: unknown } | null | undefined;
  if (!obj || typeof obj !== 'object') return [];

  if (Array.isArray(obj.data)) {
    return filterValidImageUrls(obj.data);
  }

  if (typeof obj.p !== 'string' || !obj.p.trim()) return [];

  try {
    const key = `mf7:${String(mangaId).trim()}:${cleanChapterNum(chapterNum)}`;
    const bytes = decodeBase64ToBytes(obj.p);
    if (bytes.length === 0 || key.length === 0) return [];
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] ^= key.charCodeAt(i % key.length);
    }
    const parsed = JSON.parse(decodeUtf8Bytes(bytes)) as unknown;
    return Array.isArray(parsed) ? filterValidImageUrls(parsed) : [];
  } catch {
    return [];
  }
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseManga168SeriesSlug(seriesUrl: string): string {
  const match = (seriesUrl ?? '').match(/\/manga\/([^/?#]+)/i);
  if (!match) return '';
  return safeDecodeURIComponent(match[1].trim());
}

export function parseManga168ChapterUrl(
  chapterUrl: string
): { slug: string; chapterNum: string } | null {
  const match = (chapterUrl ?? '').match(/\/manga\/([^/?#]+)\/chapter\/(?:ch-)?([^/?#]+)/i);
  if (!match) return null;
  const slug = safeDecodeURIComponent(match[1].trim());
  const chapterNum = safeDecodeURIComponent(match[2].trim());
  if (!slug || !chapterNum) return null;
  return { slug, chapterNum };
}

async function fetchJson<T>(url: string, externalSignal?: AbortSignal): Promise<T> {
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
        Accept: 'application/json',
        'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
        Referer: `${MANGA168_BASE}/`,
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`เซิร์ฟเวอร์ตอบกลับผิดพลาด (HTTP ${response.status})`);
    }
    return (await response.json()) as T;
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

interface RawCatalogItem {
  slug?: string;
  title?: string;
  coverImage?: string;
  type?: string;
  latestChapter?: string | number | null;
  rating?: number | string | null;
}

interface RawCatalogResponse {
  data?: {
    items?: RawCatalogItem[];
    totalPages?: number;
  };
}

function mapCatalogItem(item: RawCatalogItem): MangaCardItem | null {
  const slug = String(item.slug ?? '').trim();
  if (!slug) return null;
  const seriesUrl = `${MANGA168_BASE}/manga/${slug}`;
  const title = decodeHtmlEntities(String(item.title ?? '')).replace(/\s+/g, ' ').trim();
  if (!title) return null;

  const coverUrl = String(item.coverImage ?? '').trim();
  const type = formatMangaType(item.type);
  const latestClean =
    item.latestChapter != null && String(item.latestChapter).trim() !== ''
      ? cleanChapterNum(item.latestChapter)
      : '';
  const chapterLabel = latestClean ? `ตอนที่ ${latestClean}` : '';
  const numericRating = typeof item.rating === 'number' ? item.rating : Number(item.rating);
  const rating = Number.isFinite(numericRating) && numericRating > 0 ? String(numericRating) : undefined;

  return {
    id: `manga168:${seriesUrl}`,
    sourceId: 'manga168',
    title,
    url: seriesUrl,
    coverUrl,
    type,
    chapterLabel,
    rating,
    isChapterLink: false,
    linkedSources: [
      {
        sourceId: 'manga168',
        seriesUrl,
        title,
        latestChapter: chapterLabel || undefined,
        coverUrl: coverUrl || undefined,
      },
    ],
  };
}

export async function fetchManga168Catalog(
  page = 1,
  mangaOnly = true,
  signal?: AbortSignal
): Promise<PaginatedCards> {
  const safePage = Math.max(1, Math.floor(page));
  const typeParam = mangaOnly ? '&type=manga' : '';
  const url = `${MANGA168_BASE}/api/manga/catalog?view=titles&sort=latest&page=${safePage}${typeParam}`;
  const json = await fetchJson<RawCatalogResponse>(url, signal);

  const rawItems = Array.isArray(json?.data?.items) ? json.data.items : [];
  const items: MangaCardItem[] = [];
  for (const raw of rawItems) {
    const mapped = mapCatalogItem(raw);
    if (!mapped) continue;
    if (mangaOnly && mapped.type.toLowerCase() !== 'manga') continue;
    items.push(mapped);
  }

  const totalPages = Math.max(safePage, Number(json?.data?.totalPages) || safePage);
  return {
    items,
    page: safePage,
    hasNextPage: safePage < totalPages,
    maxPage: totalPages,
  };
}

export async function searchManga168(
  query: string,
  mangaOnly = true,
  signal?: AbortSignal
): Promise<MangaCardItem[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const typeParam = mangaOnly ? '&type=manga' : '';
  const url = `${MANGA168_BASE}/api/manga/catalog?view=titles&search=${encodeURIComponent(trimmed)}${typeParam}`;
  const json = await fetchJson<RawCatalogResponse>(url, signal);

  const rawItems = Array.isArray(json?.data?.items) ? json.data.items : [];
  const items: MangaCardItem[] = [];
  for (const raw of rawItems) {
    const mapped = mapCatalogItem(raw);
    if (!mapped) continue;
    if (mangaOnly && mapped.type.toLowerCase() !== 'manga') continue;
    items.push(mapped);
  }
  return items;
}

interface RawManga168Chapter {
  ero_chapter?: string | number;
  post_title?: string;
  post_date?: string;
  update_date?: string;
}

interface RawManga168DetailResponse {
  data?: {
    ID?: string | number;
    id_manga?: string | number;
    slug?: string;
    post_title?: string;
    post_content?: string;
    post_type?: string;
    ero_type?: string;
    ero_published?: string;
    ero_status?: string;
    ero_artist?: string | string[];
    ero_author?: string | string[];
    thumbnail_url?: string;
    genres?: unknown[];
    ero_chapters?: RawManga168Chapter[];
  };
}

function formatPeopleField(value: string | string[] | undefined): string {
  const text = Array.isArray(value)
    ? value.map((v) => String(v ?? '').trim()).filter(Boolean).join(', ')
    : String(value ?? '').trim();
  return text.toLowerCase() === 'unknown' ? '' : text;
}

export async function fetchManga168Detail(
  seriesUrl: string,
  signal?: AbortSignal
): Promise<MangaDetail> {
  const slug = parseManga168SeriesSlug(seriesUrl);
  if (!slug) {
    throw new Error('ลิงก์เรื่องของ Manga168 ไม่ถูกต้อง');
  }

  const url = `${MANGA168_BASE}/api/manga/mangas/${encodeURIComponent(slug)}`;
  const json = await fetchJson<RawManga168DetailResponse>(url, signal);
  const d = json?.data;
  if (!d) {
    throw new Error('ไม่พบข้อมูลเรื่องจาก Manga168');
  }

  const mangaId = String(d.ID ?? d.id_manga ?? '').trim();
  const canonicalSlug = String(d.slug || slug).trim();
  const canonicalSeriesUrl = `${MANGA168_BASE}/manga/${canonicalSlug}`;
  const title = decodeHtmlEntities(String(d.post_title ?? '')).replace(/\s+/g, ' ').trim();
  const coverUrl = String(d.thumbnail_url ?? '').trim();
  const synopsis = stripHtmlTags(String(d.post_content ?? ''));
  const status = String(d.ero_status ?? '').trim();
  const type = formatMangaType(d.ero_type || d.post_type || 'Manga');
  const released = String(d.ero_published ?? '').trim();
  const author = formatPeopleField(d.ero_author);
  const artist = formatPeopleField(d.ero_artist);
  const genres = Array.isArray(d.genres)
    ? d.genres.map((g) => decodeHtmlEntities(String(g ?? '')).trim()).filter(Boolean)
    : [];

  const seenChapters = new Set<string>();
  const chapters: ChapterSummary[] = [];
  if (Array.isArray(d.ero_chapters)) {
    for (const c of d.ero_chapters) {
      const rawCh =
        cleanChapterNum(c.ero_chapter ?? '') ||
        normalizeChapterNumber(undefined, String(c.post_title ?? ''));
      if (!rawCh || seenChapters.has(rawCh)) continue;
      seenChapters.add(rawCh);
      const date = String(c.post_date ?? c.update_date ?? '').trim().slice(0, 10);
      chapters.push({
        number: rawCh,
        title: `ตอนที่ ${rawCh}`,
        url: `${canonicalSeriesUrl}/chapter/ch-${encodeURIComponent(rawCh)}`,
        date,
      });
    }
  }

  chapters.sort((a, b) => {
    const na = Number.parseFloat(a.number);
    const nb = Number.parseFloat(b.number);
    const aValid = Number.isFinite(na);
    const bValid = Number.isFinite(nb);
    if (aValid && bValid && na !== nb) return nb - na;
    return b.number.localeCompare(a.number, undefined, { numeric: true });
  });

  const meta: CachedDetailMeta = {
    mangaId,
    seriesUrl: canonicalSeriesUrl,
    title,
    chapters,
  };
  setDetailMetaCache(slug, meta);
  if (canonicalSlug && canonicalSlug !== slug) {
    setDetailMetaCache(canonicalSlug, meta);
  }

  const info: Record<string, string> = {};
  if (status) info['Status'] = status;
  if (type) info['Type'] = type;
  if (released) info['Released'] = released;
  if (author) info['Author'] = author;
  if (artist) info['Artist'] = artist;

  return {
    sourceId: 'manga168',
    seriesUrl: canonicalSeriesUrl,
    title,
    altTitles: '',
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

export async function fetchManga168Chapter(
  chapterUrl: string,
  signal?: AbortSignal
): Promise<ChapterData> {
  const parsed = parseManga168ChapterUrl(chapterUrl);
  if (!parsed) {
    throw new Error('ลิงก์ตอนของ Manga168 ไม่ถูกต้อง');
  }

  const cleanNum = cleanChapterNum(parsed.chapterNum);
  let meta = detailMetaCache.get(parsed.slug);
  if (!meta) {
    await fetchManga168Detail(`${MANGA168_BASE}/manga/${parsed.slug}`, signal);
    meta = detailMetaCache.get(parsed.slug);
  }
  if (!meta?.mangaId) {
    throw new Error('ไม่พบรหัสเรื่องสำหรับโหลดภาพจาก Manga168');
  }

  // meta.chapters is sorted newest -> oldest: older (prev) is idx + 1, newer (next) is idx - 1.
  const idx = meta.chapters.findIndex((c) => cleanChapterNum(c.number) === cleanNum);
  const prevUrl = idx !== -1 && idx + 1 < meta.chapters.length ? meta.chapters[idx + 1].url : null;
  const nextUrl = idx > 0 ? meta.chapters[idx - 1].url : null;

  const imgApiUrl = `${MANGA168_BASE}/api/manga/mangas/${encodeURIComponent(meta.mangaId)}/${encodeURIComponent(cleanNum)}/images?v=2`;
  const imgJson = await fetchJson<unknown>(imgApiUrl, signal);
  const images = decodeManga168Images(imgJson, meta.mangaId, cleanNum);

  const chapterLabel = `ตอนที่ ${cleanNum}`;
  return {
    sourceId: 'manga168',
    chapterUrl,
    title: `${meta.title} ${chapterLabel}`.trim(),
    chapterLabel,
    chapterNum: normalizeChapterNumber(cleanNum) || cleanNum,
    seriesUrl: meta.seriesUrl,
    seriesTitle: meta.title,
    prevUrl,
    nextUrl,
    images,
    sources: images.length > 0 ? [{ source: 'Server 1', images }] : [],
  };
}
