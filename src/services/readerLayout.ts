export interface PageSize {
  width: number;
  height: number;
}

export interface PageLayout {
  length: number;
  offset: number;
  index: number;
}

const DEFAULT_HEIGHT_RATIO = 1 / 0.65;
const PREFETCH_BUDGET_BYTES = 48 * 1024 * 1024;
const MAX_PREFETCH_PAGES = 6;
const GIANT_STRIP_BYTES = 16 * 1024 * 1024;

// Android gives an app graphics memory for 12 screens of 4-byte pixels. Pictures over that limit are
// all sent to the graphics chip again on every frame, which freezes scrolling.
const GRAPHICS_BYTES_PER_SCREEN_PIXEL = 48;
// The rest is for the text and icons on the page and for pictures that were just scrolled away.
const GRAPHICS_SHARE_FOR_PAGES = 0.8;
const UNKNOWN_PAGE_BYTES = GIANT_STRIP_BYTES;
export const MAX_LIST_WINDOW = 9;
const MIN_LIST_WINDOW = 3;

const decodedBytes = (size: PageSize) => size.width * size.height * 4;

/** Some sites join ten or more screens into one picture that takes 25-60 MB once decoded. */
export function isGiantStrip(size: PageSize | undefined): boolean {
  return size !== undefined && decodedBytes(size) > GIANT_STRIP_BYTES;
}

/** Bytes a page takes while it is in the list. Giant strips are decoded in 16-bit colour. */
export function decodedPageBytes(size: PageSize): number {
  return isGiantStrip(size) ? decodedBytes(size) / 2 : decodedBytes(size);
}

export function graphicsBudgetBytes(screenWidthPx: number, screenHeightPx: number): number {
  return screenWidthPx * screenHeightPx * GRAPHICS_BYTES_PER_SCREEN_PIXEL * GRAPHICS_SHARE_FOR_PAGES;
}

/** Reads pixel dimensions from the first bytes of a JPEG, PNG or WebP file. */
export function parseImageSize(b: Uint8Array): PageSize | null {
  const ascii = (at: number, text: string) =>
    b.length >= at + text.length && [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
  const be16 = (at: number) => (b[at] << 8) | b[at + 1];
  const le16 = (at: number) => b[at] | (b[at + 1] << 8);
  const le24 = (at: number) => le16(at) | (b[at + 2] << 16);
  const size = (width: number, height: number) =>
    width > 0 && height > 0 ? { width, height } : null;

  if (ascii(1, 'PNG') && b.length >= 24) {
    return size(be16(16) * 65536 + be16(18), be16(20) * 65536 + be16(22));
  }

  if (ascii(0, 'RIFF') && ascii(8, 'WEBP') && b.length >= 30) {
    if (ascii(12, 'VP8X')) return size(1 + le24(24), 1 + le24(27));
    if (ascii(12, 'VP8L')) {
      return size(1 + (le16(21) & 0x3fff), 1 + ((le24(22) >> 6) & 0x3fff));
    }
    if (ascii(12, 'VP8 ')) return size(le16(26) & 0x3fff, le16(28) & 0x3fff);
    return null;
  }

  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 <= b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      const isFrameHeader =
        marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrameHeader) return size(be16(i + 7), be16(i + 5));
      i += 2 + be16(i + 2);
    }
  }
  return null;
}

/** Pages with unknown sizes borrow the median shape of the pages already measured. */
export function buildPageLayouts(
  sizes: ReadonlyArray<PageSize | undefined>,
  width: number
): PageLayout[] {
  const known = sizes
    .filter((s): s is PageSize => s !== undefined)
    .map((s) => s.height / s.width)
    .sort((a, b) => a - b);
  const fallback = known.length > 0 ? known[known.length >> 1] : DEFAULT_HEIGHT_RATIO;

  let offset = 0;
  return sizes.map((s, index) => {
    const length = Math.max(1, Math.round(width * (s ? s.height / s.width : fallback)));
    const page = { length, offset, index };
    offset += length;
    return page;
  });
}

/**
 * How many screens of pages the list may keep, so that the pictures in it stay within the budget
 * wherever the reader stops. Goes down to one screen ahead and one behind, but not further.
 */
export function listWindowSize(
  sizes: ReadonlyArray<PageSize | undefined>,
  pages: ReadonlyArray<PageLayout>,
  viewportHeight: number,
  budgetBytes: number
): number {
  const known = sizes.filter((s): s is PageSize => s !== undefined).map(decodedPageBytes);
  const unknown = known.reduce((a, b) => Math.max(a, b), 0) || UNKNOWN_PAGE_BYTES;
  const bytes = sizes.map((s) => (s ? decodedPageBytes(s) : unknown));

  const fits = (windowSize: number) =>
    pages.every((first, i) => {
      // The heaviest moment is when only the last edge of the first page is still inside.
      const end = first.offset + first.length + windowSize * viewportHeight;
      let total = 0;
      for (let j = i; j < pages.length && pages[j].offset < end; j++) total += bytes[j];
      return total <= budgetBytes;
    });

  let windowSize = MAX_LIST_WINDOW;
  while (windowSize > MIN_LIST_WINDOW && !fits(windowSize)) windowSize--;
  return windowSize;
}

export function findPageAtOffset(pages: ReadonlyArray<PageLayout>, offset: number): number {
  let low = 0;
  let high = pages.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (pages[mid].offset <= offset) low = mid;
    else high = mid - 1;
  }
  return Math.max(0, low);
}

/** The list loads the pages it holds by itself. This is the first one below them. */
export function firstPageBeyondList(
  pages: ReadonlyArray<PageLayout>,
  offset: number,
  viewportHeight: number,
  windowSize: number
): number {
  const end = offset + viewportHeight * (1 + (windowSize - 1) / 2);
  const index = pages.findIndex((page) => page.offset >= end);
  return index === -1 ? pages.length : index;
}

/**
 * How many pages to fetch ahead, starting with `firstIndex`, limited by decoded size. Giant strips
 * are only worth it when just the file is saved. Decoding them early costs too much, so then they
 * are left to the list, which mounts them early.
 */
export function countPagesToPrefetch(
  sizes: ReadonlyArray<PageSize | undefined>,
  firstIndex: number,
  filesOnly: boolean
): number {
  let bytes = 0;
  let count = 0;
  for (let i = firstIndex; i < sizes.length && count < MAX_PREFETCH_PAGES; i++) {
    const s = sizes[i];
    if (!filesOnly && isGiantStrip(s)) break;
    bytes += s ? decodedBytes(s) : PREFETCH_BUDGET_BYTES / 3;
    if (count > 0 && bytes > PREFETCH_BUDGET_BYTES) break;
    count++;
  }
  return count;
}
