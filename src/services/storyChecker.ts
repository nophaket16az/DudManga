import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { USER_AGENT, fetchChapter, fetchMangaDetail } from './gomanga';
import { readGreyPng } from './greyPng';
import { getKnownStories } from './knownStories';
import { joinLinkedCards } from './linkedCards';
import { detectSourceFromUrl } from './sources';
import { getAllLinkedSeries, getStoryChecks, saveStoryCheck } from './storage';
import {
  SEARCH_ROWS,
  STRIP_WIDTH,
  findSimilarCards,
  isSameStory,
  sharedChapters,
  storyPairKey,
  type StoryPair,
} from './storyMatch';
import type { MangaCardItem } from './types';

/** Each check loads the start of two chapters, about 1 to 2 MB from each site. */
const MAX_CHECKS_PER_SEARCH = 6;
/** Some give no answer, because a site has lost its pictures. */
const MAX_TRIES_PER_SEARCH = 12;
/** Older chapters are only compared when the newest has too few pictures left. */
const MAX_CHAPTERS = 3;
const MAX_COVERS = 40;
const MAX_KEPT_COVERS = 300;
const MAX_PAGES = 40;
const LOADS_AT_ONCE = 3;
/** The covers on screen come first; they are then taken from the cache here. */
const START_DELAY_MS = 1500;

const smallCovers = new Map<string, Uint8Array>();
/** Not tried again until the app is opened again. */
const withoutAnswer = new Set<string>();
let nextFile = 0;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function remove(file: File | null): void {
  try {
    if (file?.exists) file.delete();
  } catch {
    // Android empties the cache folder when it needs the room.
  }
}

/** The picture in grey, [STRIP_WIDTH] points wide. A square picture is as high as it is wide. */
async function readSmall(uri: string, square: boolean): Promise<Uint8Array> {
  // Halving a few times keeps thin lines that one large step would skip.
  const context = ImageManipulator.manipulate(uri, { maxWidth: STRIP_WIDTH * 4 });
  context.resize({ width: STRIP_WIDTH * 2 });
  context.resize({ width: STRIP_WIDTH, height: square ? STRIP_WIDTH : undefined });
  const image = await context.renderAsync();
  let saved: File | null = null;
  try {
    saved = new File((await image.saveAsync({ format: SaveFormat.PNG })).uri);
    return readGreyPng(await saved.bytes()).grey;
  } finally {
    remove(saved);
    image.release();
    context.release();
  }
}

async function loadSmall(
  url: string,
  siteUrl: string,
  square: boolean,
  signal: AbortSignal
): Promise<Uint8Array> {
  const file = new File(Paths.cache, `story-check-${nextFile++}`);
  try {
    await File.downloadFileAsync(url, file, {
      headers: { Referer: `${detectSourceFromUrl(siteUrl).baseUrl}/`, 'User-Agent': USER_AGENT },
      idempotent: true,
      signal,
    });
    return await readSmall(file.uri, square);
  } finally {
    remove(file);
  }
}

async function loadCover(card: MangaCardItem, signal: AbortSignal): Promise<void> {
  if (!card.coverUrl || smallCovers.has(card.url)) return;
  const cached = await Image.getCachePathAsync(card.coverUrl).catch(() => null);
  const small = cached
    ? await readSmall(cached.startsWith('/') ? `file://${cached}` : cached, true)
    : await loadSmall(card.coverUrl, card.url, true, signal);
  if (smallCovers.size >= MAX_KEPT_COVERS) smallCovers.clear();
  smallCovers.set(card.url, small);
}

async function loadCovers(cards: MangaCardItem[], signal: AbortSignal): Promise<void> {
  for (let i = 0; i < cards.length && !signal.aborted; i += LOADS_AT_ONCE) {
    const some = cards.slice(i, i + LOADS_AT_ONCE);
    await Promise.allSettled(some.map((card) => loadCover(card, signal)));
  }
}

/** The start of a chapter as one long strip, without the pages that the site has lost. */
async function loadStrip(chapterUrl: string, signal: AbortSignal): Promise<Uint8Array> {
  const pages = (await fetchChapter(chapterUrl, signal)).images.slice(0, MAX_PAGES);
  const parts: Uint8Array[] = [];
  const enough = SEARCH_ROWS * STRIP_WIDTH;
  let size = 0;
  // Some sites have a whole chapter in a few long pages. The first one tells how many to load.
  let count = 1;
  for (let i = 0; i < pages.length && size < enough; ) {
    const some = pages.slice(i, i + count);
    i += count;
    const loaded = (
      await Promise.allSettled(some.map((page) => loadSmall(page, chapterUrl, false, signal)))
    ).flatMap((page) => (page.status === 'fulfilled' ? [page.value] : []));
    // The rest will be missing too, unless it was only the first one.
    if (loaded.length === 0 && i > 1) break;
    for (const part of loaded) {
      parts.push(part);
      size += part.length;
    }
    const pagesLeft = size > 0 ? Math.ceil((enough - size) / (size / parts.length)) : LOADS_AT_ONCE;
    count = Math.max(1, Math.min(LOADS_AT_ONCE, pagesLeft));
  }
  const strip = new Uint8Array(size);
  let filled = 0;
  for (const part of parts) {
    strip.set(part, filled);
    filled += part.length;
  }
  return strip;
}

/** Compares the newest chapter that both have. Null when that cannot be told. */
async function haveSameStory({ a, b }: StoryPair, signal: AbortSignal): Promise<boolean | null> {
  const [detailA, detailB] = await Promise.all([
    fetchMangaDetail(a.url, signal),
    fetchMangaDetail(b.url, signal),
  ]);
  const shared = sharedChapters(detailA.chapters, detailB.chapters);
  for (const chapters of shared.slice(0, MAX_CHAPTERS)) {
    const [stripA, stripB] = await Promise.all(
      chapters.map((chapter) => loadStrip(chapter.url, signal))
    );
    const same = await isSameStory(stripA, stripB, () => wait(0));
    if (same !== null || signal.aborted) return same;
  }
  return null;
}

/**
 * Looks for results with a similar name or cover that are the same story, by comparing the pictures
 * of the newest chapter that both have. Every answer is kept, so a pair is only compared once.
 */
export async function checkSimilarCards(
  cards: MangaCardItem[],
  signal: AbortSignal,
  {
    onSameStories,
    onChecking,
  }: {
    onSameStories: (pairs: ReadonlySet<string>) => void;
    onChecking: (checking: boolean) => void;
  }
): Promise<void> {
  const checks = await getStoryChecks();
  const report = () => {
    if (signal.aborted) return;
    onSameStories(new Set([...checks].filter(([, same]) => same).map(([pair]) => pair)));
  };
  report();
  await wait(START_DELAY_MS);
  const titles = cards.filter((card) => !card.isChapterLink);
  await loadCovers(titles.slice(0, MAX_COVERS), signal);

  const linked = Object.values(await getAllLinkedSeries());
  const pairs = findSimilarCards(titles, smallCovers)
    .filter(
      ({ a, b }) =>
        !checks.has(storyPairKey(a.url, b.url)) &&
        !withoutAnswer.has(storyPairKey(a.url, b.url)) &&
        joinLinkedCards([a, b], linked, undefined, getKnownStories()).length === 2
    )
    .slice(0, MAX_TRIES_PER_SEARCH);
  if (signal.aborted || pairs.length === 0) return;

  onChecking(true);
  let answers = 0;
  for (const pair of pairs) {
    const same = await haveSameStory(pair, signal).catch(() => null);
    if (signal.aborted) return;
    const key = storyPairKey(pair.a.url, pair.b.url);
    if (same === null) {
      withoutAnswer.add(key);
      continue;
    }
    checks.set(key, same);
    await saveStoryCheck(key, same);
    if (same) report();
    if (++answers === MAX_CHECKS_PER_SEARCH) break;
  }
  if (!signal.aborted) onChecking(false);
}
