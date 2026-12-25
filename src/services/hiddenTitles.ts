import { findBookmarkIndex, identitiesOf, type BookmarkQuery } from './bookmarkUpdates';
import type { HiddenTitle, MangaCardItem } from './types';

/** The saved blacklist, without entries that cannot be recognised. */
export function readHiddenTitles(saved: unknown): HiddenTitle[] {
  if (!Array.isArray(saved)) return [];
  return (saved as (HiddenTitle | null)[]).filter(
    (h): h is HiddenTitle => typeof h?.title === 'string' && typeof h.seriesUrl === 'string'
  );
}

export function isTitleHidden(hidden: readonly HiddenTitle[], item: BookmarkQuery): boolean {
  return findBookmarkIndex(hidden, item) !== -1;
}

/** Shows a title again, also when it was hidden from another site. */
export function unhideTitle(hidden: readonly HiddenTitle[], item: BookmarkQuery): HiddenTitle[] {
  return hidden.filter((h) => !isTitleHidden([h], item));
}

/** Puts a title at the top of the blacklist, with every page that was already known for it. */
export function hideTitle(
  hidden: readonly HiddenTitle[],
  item: Omit<HiddenTitle, 'hiddenAt'>,
  now = Date.now()
): HiddenTitle[] {
  const known = hidden.filter((h) => isTitleHidden([h], item)).flatMap((h) => h.linkedSources ?? []);
  const { canonicalKey, title, seriesUrl, coverUrl, linkedSources = [] } = item;
  return [
    {
      canonicalKey,
      title,
      seriesUrl,
      coverUrl,
      linkedSources: [...linkedSources, ...known],
      hiddenAt: now,
    },
    ...unhideTitle(hidden, item),
  ];
}

/** Leaves out the titles that the reader does not want to see, whichever site they come from. */
export function withoutHiddenCards(
  cards: MangaCardItem[],
  hidden: readonly HiddenTitle[]
): MangaCardItem[] {
  if (hidden.length === 0) return cards;
  const identities = new Set(hidden.flatMap(identitiesOf));
  return cards.filter(
    (card) => !identitiesOf({ ...card, seriesUrl: card.url }).some((id) => identities.has(id))
  );
}
