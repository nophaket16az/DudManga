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

const THAI_LETTER = /[\u0E00-\u0E7F]/;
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
  const thaiIdx = cleaned.search(THAI_LETTER);
  const candidate = thaiIdx === -1 ? cleaned : cleaned.slice(0, thaiIdx);
  return candidate.replace(/[\s\-:|/–—]+$/g, '').replace(/^[\s\-:|/–—]+/g, '').trim();
}

/**
 * The Thai name without spaces, which sites put in different places. An English name after it is
 * left out, but not a word that marks another part of the story.
 */
const thaiName = memoizeByString((title: string): string => {
  const thaiIdx = (title ?? '').search(THAI_LETTER);
  if (thaiIdx === -1) return '';
  return title
    .slice(thaiIdx)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((word) => !/^[a-z]+$/.test(word) || SPINOFF_OR_SEQUEL_WORDS.has(word))
    .join('');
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

const ARTICLES = new Set(['the', 'a', 'an']);
const JOINING_WORDS = new Set(['of', 'and']);

/** The words without articles and plurals, as sites drop "The" and the mark in "Party's". */
function mainWords(key: string): string[] {
  return tokenize(key.replace(/\bim\b/g, 'i am'))
    .filter((word) => !ARTICLES.has(word))
    .map((word) => (/[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word));
}

interface TitleNames {
  /** Titles with one of these in common are the same. */
  exact: readonly string[];
  /** The same too, unless one site has both titles with different chapters. */
  similar: readonly string[];
}

const namesOf = memoizeByString((title: string): TitleNames => {
  const key = buildCanonicalSeriesKey(title);
  if (!key) return { exact: [], similar: [] };
  // "Full-Time" and "FullTime", or "10,000" and "10000".
  const exact = [`name:${withoutSpaces(key)}`];
  const similar: string[] = [];

  const words = mainWords(key);
  if (words.length >= 2) exact.push(`words:${words.join('')}`);
  // Some titles have the English name after the Thai one.
  const lastWords = mainWords(normalizeForKey(/[^\u0E00-\u0E7F]*$/.exec(title)?.[0] ?? ''));
  if (THAI_LETTER.test(key) && lastWords.length >= 3) exact.push(`words:${lastWords.join('')}`);
  // "Return of the Frozen Player" and "The Frozen Player Returns". Other small words count:
  // healing monsters is not healing with monsters.
  const sorted = [...new Set(words.filter((word) => !JOINING_WORDS.has(word)))].sort();
  if (sorted.length >= 3) similar.push(`sorted:${sorted.join(' ')}`);

  const thai = thaiName(title);
  if (thai.length >= 10) similar.push(`thai:${thai}`);
  return { exact, similar };
});

function hasSameName(titleA: string, titleB: string): boolean {
  const a = namesOf(titleA);
  const b = namesOf(titleB);
  return (
    a.exact.some((name) => b.exact.includes(name)) ||
    a.similar.some((name) => b.similar.includes(name))
  );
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

/** BlackCat ends some long titles after this many letters, in the middle of a word. */
const CUT_TITLE_LENGTH = 100;

/**
 * Whether one Thai name goes on where the other ends. Other stories can begin the same way, so it
 * only counts for a title that was cut short, or when the English names begin the same too.
 */
function hasSameThaiStart(titleA: string, titleB: string): boolean {
  const [short, long] =
    thaiName(titleA).length < thaiName(titleB).length ? [titleA, titleB] : [titleB, titleA];
  if (thaiName(short).length < 12 || !thaiName(long).startsWith(thaiName(short))) return false;
  if (short.trim().length === CUT_TITLE_LENGTH) return true;

  const wordsA = tokenize(buildCanonicalSeriesKey(titleA));
  const wordsB = tokenize(buildCanonicalSeriesKey(titleB));
  const isOtherPart = (words: readonly string[]) =>
    words.some((word) => SPINOFF_OR_SEQUEL_WORDS.has(word));
  return (
    wordsA[0] === wordsB[0] &&
    wordsA[1] === wordsB[1] &&
    isOtherPart(wordsA) === isOtherPart(wordsB)
  );
}

export function isSameSeries(
  titleA: string,
  titleB: string,
  altTitlesA?: string
): boolean {
  const keyA = buildCanonicalSeriesKey(titleA);
  const keyB = buildCanonicalSeriesKey(titleB);
  if (!keyA || !keyB) return false;
  if (hasSameName(titleA, titleB)) return true;

  if (altTitlesA) {
    const alts = altTitlesA
      .split(/[,;|/]/)
      .map((s) => normalizeForKey(s))
      .filter((s) => s.length >= 3);
    if (alts.includes(keyB)) return true;
  }

  if (hasSameThaiStart(titleA, titleB)) return true;

  // A Thai key falls apart into syllables, so these would match names that only begin the same.
  if (THAI_LETTER.test(keyA) || THAI_LETTER.test(keyB)) return false;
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

function latestNumber(label: string | undefined): number {
  return parseChapterNumericOrder(normalizeChapterNumber(undefined, label));
}

/** Whether a site has both titles, with a different number of chapters. */
export function areDifferentPages(a: MangaCardItem, b: MangaCardItem): boolean {
  return (a.linkedSources ?? []).some((linkA) =>
    (b.linkedSources ?? []).some(
      (linkB) =>
        linkA.sourceId === linkB.sourceId &&
        linkA.seriesUrl !== linkB.seriesUrl &&
        latestNumber(linkA.latestChapter) !== latestNumber(linkB.latestChapter)
    )
  );
}

export function mergeTwoCards(existing: MangaCardItem, incoming: MangaCardItem): MangaCardItem {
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
  let url = existing.url;
  for (const link of incomingLinks) {
    const index = mergedLinks.findIndex((l) => l.sourceId === link.sourceId);
    if (index === -1) {
      mergedLinks.push(link);
    } else if (latestNumber(link.latestChapter) > latestNumber(mergedLinks[index].latestChapter)) {
      // The site has the title twice, and this page has more chapters.
      if (url === mergedLinks[index].seriesUrl) url = link.seriesUrl;
      mergedLinks[index] = link;
    }
  }

  const existingNum = latestNumber(existing.chapterLabel);
  const incomingNum = latestNumber(incoming.chapterLabel);

  const bestChapterLabel =
    incomingNum > existingNum ? incoming.chapterLabel : existing.chapterLabel || incoming.chapterLabel;
  const bestCover = existing.coverUrl || incoming.coverUrl;
  const bestType = existing.type || incoming.type;

  const preferIncomingTitle =
    incomingNum > existingNum && incoming.title.length > 0 && !existing.title;

  return {
    ...existing,
    url,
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
  // A result that turns out to be the same title as an earlier one leaves an empty place behind.
  const results: Array<MangaCardItem | null> = [...merged];
  const byName = new Map<string, Set<number>>();
  const indexesFor = (name: string) => byName.get(name) ?? new Set<number>();
  const register = (card: MangaCardItem, index: number) => {
    const names = [`key:${card.canonicalKey ?? card.id}`];
    for (const title of new Set([card.title, ...(card.linkedSources ?? []).map((l) => l.title)])) {
      const { exact, similar } = namesOf(title);
      names.push(...exact, ...similar);
    }
    for (const name of names) byName.set(name, indexesFor(name).add(index));
  };
  merged.forEach(register);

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

    const { exact, similar } = namesOf(card.title);
    const matches = new Set<number>();
    for (const name of [`key:${canonicalKey}`, ...exact]) {
      for (const index of indexesFor(name)) if (results[index]) matches.add(index);
    }
    for (const name of similar) {
      for (const index of indexesFor(name)) {
        const result = results[index];
        if (result && !areDifferentPages(result, normalizedCard)) matches.add(index);
      }
    }
    if (matches.size === 0) {
      // Long names that begin the same or share nearly all words. That is too little to also join
      // two results with each other.
      const index = results.findIndex(
        (result) =>
          result && !hasSameName(result.title, card.title) && isSameSeries(result.title, card.title)
      );
      if (index !== -1) matches.add(index);
    }

    if (matches.size === 0) {
      register(normalizedCard, results.push(normalizedCard) - 1);
      continue;
    }
    // This card can show that two results are one title, by having the English name of one and the
    // Thai name of the other.
    const [target, ...others] = [...matches].sort((a, b) => a - b);
    let result = mergeTwoCards(results[target] as MangaCardItem, normalizedCard);
    for (const index of others) {
      const other = results[index] as MangaCardItem;
      if (areDifferentPages(result, other)) continue;
      result = mergeTwoCards(result, other);
      results[index] = null;
      register(other, target);
    }
    results[target] = result;
    register(normalizedCard, target);
  }

  return results.filter((result) => result !== null);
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
