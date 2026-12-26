import {
  areDifferentPages,
  buildCanonicalSeriesKey,
  normalizeChapterNumber,
  parseChapterNumericOrder,
} from './seriesMatcher';
import { normalizeUrl } from './parser';
import type { ChapterSummary, MangaCardItem } from './types';

/** Pictures are compared in grey at this width: enough for the drawing, too small for the text. */
export const STRIP_WIDTH = 16;
/** How much of the start of a chapter is compared, in rows at that width. */
export const STRIP_ROWS = 250;

const WINDOW_ROWS = 16;
const WINDOW_SIZE = STRIP_WIDTH * WINDOW_ROWS;
const WINDOWS = 20;
/** Sites put their own pictures before the first page, so the other chapter is read further. */
export const SEARCH_ROWS = Math.round(STRIP_ROWS * 1.5);
/** Plain areas match everywhere. */
const MIN_CONTRAST = 25;
const MIN_WINDOWS = 6;
/** Less than this is a notice or a broken chapter. */
const MIN_ROWS = 100;
const SAME_PICTURE = 0.9;
const SAME_DISTANCE_ROWS = 12;
const SAME_STORY_SHARE = 0.4;
/** Few enough for a slow phone to compare between two frames. */
const ROWS_BETWEEN_PAUSES = 60;

const SIMILAR_NAME = 0.5;
const SIMILAR_COVER = 0.85;
const SMALL_WORDS = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'to', 'is', 'with', 'i']);

interface Windows {
  count: number;
  sums: Float64Array;
  spreads: Float64Array;
}

function windowsOf(strip: Uint8Array): Windows {
  const count = Math.max(0, Math.floor(strip.length / STRIP_WIDTH) - WINDOW_ROWS + 1);
  const sums = new Float64Array(count);
  const spreads = new Float64Array(count);
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < WINDOW_SIZE && count > 0; i++) {
    sum += strip[i];
    squares += strip[i] * strip[i];
  }
  for (let row = 0; row < count; row++) {
    sums[row] = sum;
    spreads[row] = Math.sqrt(Math.max(0, squares - (sum * sum) / WINDOW_SIZE));
    if (row + 1 === count) break;
    const first = row * STRIP_WIDTH;
    for (let i = first; i < first + STRIP_WIDTH; i++) {
      const gone = strip[i];
      const added = strip[i + WINDOW_SIZE];
      sum += added - gone;
      squares += added * added - gone * gone;
    }
  }
  return { count, sums, spreads };
}

function likeness(
  a: Uint8Array,
  windowsA: Windows,
  rowA: number,
  b: Uint8Array,
  windowsB: Windows,
  rowB: number
): number {
  const startA = rowA * STRIP_WIDTH;
  const startB = rowB * STRIP_WIDTH;
  let products = 0;
  for (let i = 0; i < WINDOW_SIZE; i++) products += a[startA + i] * b[startB + i];
  return (
    (products - (windowsA.sums[rowA] * windowsB.sums[rowB]) / WINDOW_SIZE) /
    (windowsA.spreads[rowA] * windowsB.spreads[rowB])
  );
}

/**
 * The share of pictures at the start of chapter [a] that are in [b] too, in the same order and
 * distance. Sites cut a chapter into pages differently, so the pages of each are one long strip.
 * Null when there is too little drawing to tell. [pause] lets the screen go on between steps.
 */
export async function sharedPictures(
  a: Uint8Array,
  b: Uint8Array,
  pause: () => Promise<void> = async () => {}
): Promise<number | null> {
  const from = a.subarray(0, STRIP_ROWS * STRIP_WIDTH);
  const other = b.subarray(0, SEARCH_ROWS * STRIP_WIDTH);
  const windowsA = windowsOf(from);
  const windowsB = windowsOf(other);
  const minSpread = MIN_CONTRAST * Math.sqrt(WINDOW_SIZE);

  let compared = 0;
  const distances: number[] = [];
  for (let k = 0; k < WINDOWS; k++) {
    const rowA = Math.floor(((windowsA.count - 1) * (k + 0.5)) / WINDOWS);
    if (rowA < 0 || windowsA.spreads[rowA] < minSpread) continue;
    compared++;
    let best = SAME_PICTURE;
    let distance: number | null = null;
    for (let rowB = 0; rowB < windowsB.count; rowB++) {
      if (rowB % ROWS_BETWEEN_PAUSES === ROWS_BETWEEN_PAUSES - 1) await pause();
      if (windowsB.spreads[rowB] < minSpread / 2) continue;
      const found = likeness(from, windowsA, rowA, other, windowsB, rowB);
      if (found > best) {
        best = found;
        distance = rowB - rowA;
      }
    }
    if (distance !== null) distances.push(distance);
  }
  if (compared < MIN_WINDOWS || windowsB.count < WINDOW_ROWS) return null;
  const inOrder = distances.map(
    (d) => distances.filter((other) => Math.abs(other - d) <= SAME_DISTANCE_ROWS).length
  );
  return Math.max(0, ...inOrder) / compared;
}

/** Whether two chapters tell the same story, or null when that cannot be told. */
export async function isSameStory(
  a: Uint8Array,
  b: Uint8Array,
  pause?: () => Promise<void>
): Promise<boolean | null> {
  if (Math.min(a.length, b.length) < MIN_ROWS * STRIP_WIDTH) return null;
  const share = await sharedPictures(a, b, pause);
  if (share !== null && share >= SAME_STORY_SHARE) return true;
  // The other site can have more pictures of its own at the start.
  const otherShare = await sharedPictures(b, a, pause);
  if (share === null && otherShare === null) return null;
  return otherShare !== null && otherShare >= SAME_STORY_SHARE;
}

/** From 0 to 1, for two covers shrunk to squares of the same size. */
export function coverLikeness(a: Uint8Array, b: Uint8Array): number {
  const size = Math.min(a.length, b.length);
  let sumA = 0;
  let sumB = 0;
  let squaresA = 0;
  let squaresB = 0;
  let products = 0;
  for (let i = 0; i < size; i++) {
    sumA += a[i];
    sumB += b[i];
    squaresA += a[i] * a[i];
    squaresB += b[i] * b[i];
    products += a[i] * b[i];
  }
  const spread = Math.sqrt(
    (squaresA - (sumA * sumA) / size) * (squaresB - (sumB * sumB) / size)
  );
  return spread > 0 ? Math.max(0, (products - (sumA * sumB) / size) / spread) : 0;
}

function shareInCommon(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let common = 0;
  for (const part of a) if (b.has(part)) common++;
  return common / (a.size + b.size - common);
}

function namePartsOf(title: string): { words: Set<string>; thai: Set<string> } {
  const words = buildCanonicalSeriesKey(title)
    .split(' ')
    .filter((word) => /[a-z0-9]/.test(word) && !SMALL_WORDS.has(word));
  const thaiName = (/[\u0E00-\u0E7F].*/.exec(title)?.[0] ?? '').replace(/[^\u0E00-\u0E7F0-9]/g, '');
  const thai = new Set<string>();
  for (let i = 0; i + 3 <= thaiName.length; i++) thai.add(thaiName.slice(i, i + 3));
  return { words: new Set(words), thai };
}

/** An address can have a space, but no new line. */
const ADDRESS_END = '\n';

/** The same for both orders of the two titles. */
export function storyPairKey(urlA: string, urlB: string): string {
  return [normalizeUrl(urlA), normalizeUrl(urlB)].sort().join(ADDRESS_END);
}

export function addressesOf(pairKey: string): string[] {
  return pairKey.split(ADDRESS_END);
}

export interface StoryPair {
  a: MangaCardItem;
  b: MangaCardItem;
}

/**
 * Results whose name or cover is so alike that they can be the same story, the most alike first.
 * [covers] has the small covers by card address.
 */
export function findSimilarCards(
  cards: readonly MangaCardItem[],
  covers: ReadonlyMap<string, Uint8Array> = new Map()
): StoryPair[] {
  const names = cards.map((card) => namePartsOf(card.title));
  const pairs: (StoryPair & { score: number })[] = [];
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const name = Math.max(
        shareInCommon(names[i].words, names[j].words),
        shareInCommon(names[i].thai, names[j].thai)
      );
      const coverA = covers.get(cards[i].url);
      const coverB = covers.get(cards[j].url);
      const cover = coverA && coverB ? coverLikeness(coverA, coverB) : 0;
      if (name < SIMILAR_NAME && cover < SIMILAR_COVER) continue;
      const score = name + (cover >= SIMILAR_COVER ? cover : 0);
      // One site rarely has a story twice.
      const onOneSite = areDifferentPages(cards[i], cards[j]) ? 0.5 : 0;
      pairs.push({ a: cards[i], b: cards[j], score: score - onOneSite });
    }
  }
  return pairs.sort((x, y) => y.score - x.score).map(({ a, b }) => ({ a, b }));
}

/** The chapters that both titles have, the newest first. */
export function sharedChapters(
  a: readonly ChapterSummary[],
  b: readonly ChapterSummary[]
): [ChapterSummary, ChapterSummary][] {
  const orderOf = (chapter: ChapterSummary) =>
    parseChapterNumericOrder(normalizeChapterNumber(chapter.number, chapter.title));
  const inB = new Map(b.map((chapter) => [orderOf(chapter), chapter]));
  return a
    .map((chapter) => ({ chapter, order: orderOf(chapter) }))
    .filter(({ order }) => order > 0)
    .sort((x, y) => y.order - x.order)
    .flatMap(({ chapter, order }) => {
      const same = inB.get(order);
      return same ? [[chapter, same] as [ChapterSummary, ChapterSummary]] : [];
    });
}
