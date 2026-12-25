import { normalizeUrl } from './parser';
import { areDifferentPages, mergeTwoCards } from './seriesMatcher';
import type { LinkedSeriesRecord, MangaCardItem } from './types';

/**
 * Joins results that are linked with each other on a title page, automatically or by the reader.
 * Their names can be entirely different.
 */
export function joinLinkedCards(
  cards: MangaCardItem[],
  records: readonly LinkedSeriesRecord[]
): MangaCardItem[] {
  const groups = records.map((record) => ({
    linked: new Set(record.links.map((l) => normalizeUrl(l.seriesUrl))),
    removed: new Set((record.removedUrls ?? []).map(normalizeUrl)),
  }));
  const pagesOf = (card: MangaCardItem) =>
    [card.url, ...(card.linkedSources ?? []).map((l) => l.seriesUrl)].map(normalizeUrl);

  const joined: MangaCardItem[] = [];
  for (const card of cards) {
    const pages = pagesOf(card);
    const related = groups.filter(
      (g) => pages.some((p) => g.linked.has(p)) || pages.some((p) => g.removed.has(p))
    );
    const index = related.length === 0 ? -1 : joined.findIndex((result) => {
      const others = pagesOf(result);
      const inBoth = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
        pages.some((p) => a.has(p)) && others.some((p) => b.has(p));
      return (
        related.some((g) => inBoth(g.linked, g.linked)) &&
        !related.some((g) => inBoth(g.linked, g.removed) || inBoth(g.removed, g.linked)) &&
        !areDifferentPages(result, card)
      );
    });
    if (index === -1) joined.push(card);
    else joined[index] = mergeTwoCards(joined[index], card);
  }
  return joined.length === cards.length ? cards : joined;
}
