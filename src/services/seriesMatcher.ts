import { getSourceById, type SourceId } from './sources';
import type {
  ChapterMirror,
  LinkedSeriesRef,
  MangaCardItem,
  MangaDetail,
  SyncedChapter,
} from './types';

const SPINOFF_OR_SEQUEL_WORDS = new Set([
  'episode',
  'gaiden',
  'side',
  'spin',
  'spinoff',
  'part',
  'season',
  'vol',
  'volume',
  'book',
  'arc',
  'extra',
  'special',
  'after',
  'zero',
  'ragnarok',
  'remake',
  'reboot',
  'anthology',
  'next',
  '2',
  '3',
  'ii',
  'iii',
  'iv',
]);

const MAX_MEMO_ENTRIES = 5000;

/** Titles are compared pairwise, so each derived key would otherwise be rebuilt thousands of times. */
function memoizeByString<T>(compute: (input: string) => T): (input: string) => T {
  const cache = new Map<string, T>();
  return (input) => {
    const hit = cache.get(input);
    if (hit !== undefined) return hit;
    const value = compute(input);
    if (cache.size >= MAX_MEMO_ENTRIES) cache.clear();
    cache.set(input, value);
    return value;
  };
}

function extractLatinPrefix(title: string): string {
  const cleaned = (title ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const thaiIdx = cleaned.search(/[\u0E00-\u0E7F]/);
  const candidate = thaiIdx === -1 ? cleaned : cleaned.slice(0, thaiIdx);
  return candidate.replace(/[\s\-:|/–—]+$/g, '').replace(/^[\s\-:|/–—]+/g, '').trim();
}

const extractThaiPart = memoizeByString((title: string): string => {
  const cleaned = (title ?? '').replace(/\s+/g, ' ').trim();
  const thaiIdx = cleaned.search(/[\u0E00-\u0E7F]/);
  if (thaiIdx === -1) return '';
  return cleaned
    .slice(thaiIdx)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
});

export function extractSearchQueryFromTitle(title: string): string {
  const cleaned = (title ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  const prefix = extractLatinPrefix(cleaned);
  const latinCount = (prefix.match(/[a-zA-Z]/g) ?? []).length;
  if (latinCount >= 3) {
    return prefix.slice(0, 60).trim();
  }
  return cleaned.slice(0, 40).trim();
}

function normalizeForKey(raw: string): string {
  return raw
    .toLowerCase()
    // Strip possessive `'s` / `’s` / `‘s` BEFORE stripping punctuation so
    // "Weapon’s Return" and "Weapon Return" normalize identically.
    .replace(/['’‘]s\b/gi, '')
    .replace(/[’‘'"]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const buildCanonicalSeriesKey = memoizeByString((title: string): string => {
  const prefix = extractLatinPrefix(title);
  const latinCount = (prefix.match(/[a-zA-Z]/g) ?? []).length;
  const base = latinCount >= 3 ? prefix : title;
  return normalizeForKey(base);
});

const withoutSpaces = memoizeByString((key: string): string => key.replace(/ /g, ''));

const tokenize = memoizeByString((key: string): readonly string[] =>
  key ? key.split(' ').filter(Boolean) : []
);
const tokenSet = memoizeByString((key: string): ReadonlySet<string> => new Set(tokenize(key)));

function jaccardSimilarity(a: string, b: string): number {
  const tokensA = tokenize(a);
  const tokensB = tokenize(b);
  if (tokensA.length < 2 || tokensB.length < 2) return 0;
  const setA = tokenSet(a);
  const setB = tokenSet(b);
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function isSafePrefixMatch(keyA: string, keyB: string): boolean {
  const tokensA = tokenize(keyA);
  const tokensB = tokenize(keyB);
  if (tokensA.length === tokensB.length) return false;

  const [shorter, longer] =
    tokensA.length < tokensB.length ? [tokensA, tokensB] : [tokensB, tokensA];
  const shorterJoined = shorter.join(' ');
  const qualifiesLength =
    shorter.length >= 4 || (shorter.length >= 3 && shorterJoined.length >= 18);
  if (!qualifiesLength) return false;

  for (let i = 0; i < shorter.length; i++) {
    if (shorter[i] !== longer[i]) return false;
  }

  const nextToken = longer[shorter.length];
  if (!nextToken || SPINOFF_OR_SEQUEL_WORDS.has(nextToken)) {
    return false;
  }
  return true;
}

function isSameThaiSubtitle(titleA: string, titleB: string): boolean {
  const thaiA = extractThaiPart(titleA);
  const thaiB = extractThaiPart(titleB);
  if (thaiA.length < 10 || thaiB.length < 10) return false;
  if (thaiA === thaiB) return true;
  const [shorter, longer] = thaiA.length < thaiB.length ? [thaiA, thaiB] : [thaiB, thaiA];
  return shorter.length >= 12 && longer.startsWith(shorter);
}

export function isSameSeries(
  titleA: string,
  titleB: string,
  altTitlesA?: string
): boolean {
  const keyA = buildCanonicalSeriesKey(titleA);
  const keyB = buildCanonicalSeriesKey(titleB);
  if (!keyA || !keyB) return false;
  // "Full-Time" and "FullTime", or "10,000" and "10000".
  if (withoutSpaces(keyA) === withoutSpaces(keyB)) return true;

  if (isSameThaiSubtitle(titleA, titleB)) return true;

  if (altTitlesA) {
    const alts = altTitlesA
      .split(/[,;|/]/)
      .map((s) => normalizeForKey(s))
      .filter((s) => s.length >= 3);
    if (alts.includes(keyB)) return true;
  }

  if (isSafePrefixMatch(keyA, keyB)) return true;

  return jaccardSimilarity(keyA, keyB) >= 0.85;
}

export function normalizeChapterNumber(rawNum?: string, title?: string): string {
  const source = `${rawNum ?? ''}`.trim();
  const extract = (txt: string): string => {
    const m = txt.match(/(\d+(?:\.\d+)?)/);
    if (!m) return '';
    const num = Number.parseFloat(m[1]);
    if (!Number.isFinite(num)) return '';
    return Number.isInteger(num) ? String(num) : String(num);
  };

  if (source) {
    const parsed = extract(source);
    if (parsed) return parsed;
  }

  const t = (title ?? '').trim();
  if (!t) return '';
  const thaiMatch = t.match(/ตอนที่\s*(\d+(?:\.\d+)?)/);
  if (thaiMatch) return extract(thaiMatch[1]);
  const chMatch = t.match(/(?:ch(?:apter)?\.?\s*)(\d+(?:\.\d+)?)/i);
  if (chMatch) return extract(chMatch[1]);
  const trailingMatch = t.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(?:แปลไทย)?$/);
  if (trailingMatch) return extract(trailingMatch[1]);
  return '';
}

/**
 * Where the chapter on screen is in the list, or -1. The number finds a chapter opened from a
 * site that the list does not have; it must belong to the chapter at `url`.
 */
export function findSyncedIndex(
  chapters: SyncedChapter[] | undefined,
  url: string,
  chapterNum?: string
): number {
  if (!chapters) return -1;
  const byUrl = chapters.findIndex((c) => c.mirrors.some((m) => m.url === url));
  if (byUrl !== -1 || !chapterNum) return byUrl;
  return chapters.findIndex((c) => c.key === chapterNum);
}

/** One link per site, the first candidate winning, without the pages that the reader unlinked. */
export function combineLinks(
  primary: LinkedSeriesRef,
  candidates: LinkedSeriesRef[],
  removedUrls: readonly string[]
): LinkedSeriesRef[] {
  const links = [primary];
  for (const candidate of candidates) {
    if (removedUrls.includes(candidate.seriesUrl)) continue;
    if (!links.some((l) => l.sourceId === candidate.sourceId)) links.push(candidate);
  }
  return links;
}

/** The links to visible sites. A title always keeps the site it was opened from. */
export function visibleLinks(
  links: LinkedSeriesRef[],
  visible: readonly SourceId[],
  ownSourceId?: SourceId
): LinkedSeriesRef[] {
  return links.filter((l) => l.sourceId === ownSourceId || visible.includes(l.sourceId));
}

export function parseChapterNumericOrder(chapterNum: string): number {
  const n = Number.parseFloat(chapterNum);
  return Number.isFinite(n) ? n : -1;
}

function mergeTwoCards(existing: MangaCardItem, incoming: MangaCardItem): MangaCardItem {
  const incomingLinks: LinkedSeriesRef[] =
    incoming.linkedSources && incoming.linkedSources.length > 0
      ? incoming.linkedSources
      : [
          {
            sourceId: incoming.sourceId,
            seriesUrl: incoming.url,
            title: incoming.title,
            latestChapter: incoming.chapterLabel,
            coverUrl: incoming.coverUrl,
          },
        ];

  const mergedLinks = [...(existing.linkedSources ?? [])];
  for (const link of incomingLinks) {
    if (!mergedLinks.some((l) => l.sourceId === link.sourceId)) {
      mergedLinks.push(link);
    }
  }

  const existingNum = parseChapterNumericOrder(
    normalizeChapterNumber(undefined, existing.chapterLabel)
  );
  const incomingNum = parseChapterNumericOrder(
    normalizeChapterNumber(undefined, incoming.chapterLabel)
  );

  const bestChapterLabel =
    incomingNum > existingNum ? incoming.chapterLabel : existing.chapterLabel || incoming.chapterLabel;
  const bestCover = existing.coverUrl || incoming.coverUrl;
  const bestType = existing.type || incoming.type;

  const preferIncomingTitle =
    incomingNum > existingNum && incoming.title.length > 0 && !existing.title;

  return {
    ...existing,
    title: preferIncomingTitle ? incoming.title : existing.title,
    coverUrl: bestCover,
    chapterLabel: bestChapterLabel,
    type: bestType,
    linkedSources: mergedLinks,
  };
}

export function mergeSeriesCardsAcrossSources(cards: MangaCardItem[]): MangaCardItem[] {
  return appendSeriesCards([], cards);
}

/**
 * Adds cards to an already merged list. Existing cards are not compared with each other again, and
 * those that gain nothing stay the same object, so React does not redraw them.
 */
export function appendSeriesCards(
  merged: MangaCardItem[],
  cards: MangaCardItem[]
): MangaCardItem[] {
  const mergedList = [...merged];
  const keyToIndex = new Map(merged.map((card, index) => [card.canonicalKey ?? card.id, index]));

  for (const card of cards) {
    const canonicalKey = card.canonicalKey || buildCanonicalSeriesKey(card.title) || card.url;
    const normalizedCard: MangaCardItem = {
      ...card,
      canonicalKey,
      id: canonicalKey,
      linkedSources:
        card.linkedSources && card.linkedSources.length > 0
          ? [...card.linkedSources]
          : [
              {
                sourceId: card.sourceId,
                seriesUrl: card.url,
                title: card.title,
                latestChapter: card.chapterLabel,
                coverUrl: card.coverUrl,
              },
            ],
    };

    let targetIndex = keyToIndex.get(canonicalKey);
    if (targetIndex === undefined) {
      // Fuzzy fallback catches possessive differences, Thai subtitle matches, and long-title prefixes.
      for (let i = 0; i < mergedList.length; i++) {
        if (isSameSeries(mergedList[i].title, card.title)) {
          targetIndex = i;
          break;
        }
      }
    }

    if (targetIndex === undefined) {
      keyToIndex.set(canonicalKey, mergedList.length);
      mergedList.push(normalizedCard);
    } else {
      mergedList[targetIndex] = mergeTwoCards(mergedList[targetIndex], normalizedCard);
      keyToIndex.set(canonicalKey, targetIndex);
    }
  }

  return mergedList;
}

export function mergeChaptersAcrossSources(
  entries: Array<{ sourceId: SourceId; seriesUrl: string; detail: MangaDetail }>
): SyncedChapter[] {
  const map = new Map<string, SyncedChapter>();

  for (const entry of entries) {
    const srcConfig = getSourceById(entry.sourceId);
    for (const ch of entry.detail.chapters) {
      const normalized = normalizeChapterNumber(ch.number, ch.title);
      const key = normalized || `url:${ch.url.toLowerCase().replace(/\/+$/, '')}`;
      const numericOrder = normalized ? parseChapterNumericOrder(normalized) : -1;
      const mirror: ChapterMirror = {
        sourceId: entry.sourceId,
        sourceName: srcConfig.name,
        url: ch.url,
        title: ch.title,
        date: ch.date,
      };

      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          numericOrder,
          label: normalized ? `ตอนที่ ${normalized}` : ch.title,
          date: ch.date,
          mirrors: [mirror],
        });
      } else {
        if (!existing.mirrors.some((m) => m.sourceId === entry.sourceId)) {
          existing.mirrors.push(mirror);
        }
        if (!existing.date && ch.date) {
          existing.date = ch.date;
        }
      }
    }
  }

  return [...map.values()].sort((a, b) => {
    if (a.numericOrder !== b.numericOrder) {
      return b.numericOrder - a.numericOrder;
    }
    return a.label.localeCompare(b.label);
  });
}
