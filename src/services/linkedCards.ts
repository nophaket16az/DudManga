import type { StoriesByAddress } from './knownStories';
import { normalizeUrl } from './parser';
import { areDifferentPages, mergeTwoCards } from './seriesMatcher';
import { addressesOf } from './storyMatch';
import type { LinkedSeriesRecord, MangaCardItem } from './types';

/**
 * Joins results that are linked with each other on a title page, automatically or by the reader,
 * and those whose chapters were compared: here ([sameStories]) or before the app was built
 * ([knownStories]). Their names can be entirely different.
 */
export function joinLinkedCards(
  cards: MangaCardItem[],
  records: readonly LinkedSeriesRecord[],
  sameStories: ReadonlySet<string> = new Set(),
  knownStories: StoriesByAddress = new Map()
): MangaCardItem[] {
  const groups = records.map((record) => ({
    linked: new Set(record.links.map((l) => normalizeUrl(l.seriesUrl))),
    removed: new Set((record.removedUrls ?? []).map(normalizeUrl)),
  }));
  const sameAs = new Map<string, Set<string>>();
  for (const pair of sameStories) {
    const [a, b] = addressesOf(pair);
    sameAs.set(a, (sameAs.get(a) ?? new Set()).add(b));
    sameAs.set(b, (sameAs.get(b) ?? new Set()).add(a));
  }
  const pagesOf = (card: MangaCardItem) =>
    [card.url, ...(card.linkedSources ?? []).map((l) => l.seriesUrl)].map(normalizeUrl);

  const joined: MangaCardItem[] = [];
  for (const card of cards) {
    const pages = pagesOf(card);
    const related = groups.filter(
      (g) => pages.some((p) => g.linked.has(p)) || pages.some((p) => g.removed.has(p))
    );
    const same = pages.flatMap((p) => [...(sameAs.get(p) ?? []), ...(knownStories.get(p) ?? [])]);
    const index = related.length === 0 && same.length === 0 ? -1 : joined.findIndex((result) => {
      const others = pagesOf(result);
      const inBoth = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
        pages.some((p) => a.has(p)) && others.some((p) => b.has(p));
      if (related.some((g) => inBoth(g.linked, g.removed) || inBoth(g.removed, g.linked))) {
        return false;
      }
      if (others.some((p) => same.includes(p))) return true;
      return related.some((g) => inBoth(g.linked, g.linked)) && !areDifferentPages(result, card);
    });
    if (index === -1) joined.push(card);
    else joined[index] = mergeTwoCards(joined[index], card);
  }
  return joined.length === cards.length ? cards : joined;
}
