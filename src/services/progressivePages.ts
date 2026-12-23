import { mergeSeriesCardsAcrossSources } from './seriesMatcher';
import type { MangaCardItem, PaginatedCards } from './types';

/** Sites that answer this close together are shown as one mixed batch. */
const BATCH_MS = 150;

type Arrival = { siteIndex: number; items: MangaCardItem[] };

/** Takes one card from each site in turn, so every site in the batch is visible near the top. */
function interleave(batch: Arrival[]): MangaCardItem[] {
  const lists = [...batch].sort((a, b) => a.siteIndex - b.siteIndex).map((a) => a.items);
  const longest = Math.max(0, ...lists.map((l) => l.length));
  const mixed: MangaCardItem[] = [];
  for (let i = 0; i < longest; i++) {
    for (const list of lists) {
      if (list[i]) mixed.push(list[i]);
    }
  }
  return mixed;
}

/**
 * Merges one page from several sites. With `onPartial`, cards are reported as sites answer; later
 * sites only add cards at the end or badges to existing cards, so nothing on screen moves.
 * Rejects only when every site failed.
 */
export async function mergePagesAsTheyArrive(
  requests: Promise<PaginatedCards>[],
  page: number,
  onPartial?: (items: MangaCardItem[]) => void,
  batchMs = BATCH_MS
): Promise<PaginatedCards> {
  const arrived: PaginatedCards[] = [];
  let waiting: Arrival[] = [];
  let items: MangaCardItem[] = [];
  let firstError: Error | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const mergeWaiting = () => {
    items = mergeSeriesCardsAcrossSources([...items, ...interleave(waiting)]);
    waiting = [];
  };

  await Promise.all(
    requests.map(async (request, siteIndex) => {
      try {
        const result = await request;
        arrived.push(result);
        if (result.items.length === 0) return;
        waiting.push({ siteIndex, items: result.items });
        if (onPartial && timer === undefined) {
          timer = setTimeout(() => {
            timer = undefined;
            mergeWaiting();
            onPartial(items);
          }, batchMs);
        }
      } catch (err) {
        firstError ??= err instanceof Error ? err : new Error(String(err));
      }
    })
  );
  clearTimeout(timer);

  if (arrived.length === 0) {
    throw firstError ?? new Error('ไม่สามารถโหลดรายการจากทุกเว็บไซต์ได้');
  }
  if (waiting.length > 0) mergeWaiting();

  return {
    items,
    page,
    hasNextPage: arrived.some((p) => p.hasNextPage),
    maxPage: Math.max(page, ...arrived.map((p) => p.maxPage)),
  };
}
