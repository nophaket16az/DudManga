import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const layout = require('../.tmp-test/readerLayout.js');
const { createChapterCache } = require('../.tmp-test/chapterCache.js');

const bytes = (...parts) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));

test('parseImageSize reads JPEG dimensions after metadata segments', () => {
  const app0 = [0xff, 0xe0, 0x00, 0x04, 0x01, 0x02];
  const sof = [0xff, 0xc2, 0x00, 0x11, 0x08, 0x45, 0x89, 0x02, 0xd0, 0x03];
  assert.deepEqual(layout.parseImageSize(bytes([0xff, 0xd8], app0, sof)), { width: 720, height: 17801 });
});

test('parseImageSize reads PNG dimensions', () => {
  const png = bytes([0x89], 'PNG', [13, 10, 26, 10, 0, 0, 0, 13], 'IHDR', [0, 0, 3, 32, 0, 0, 4, 176]);
  assert.deepEqual(layout.parseImageSize(png), { width: 800, height: 1200 });
});

test('parseImageSize reads all three WebP variants', () => {
  const head = (kind) => ['RIFF', [0, 0, 0, 0], 'WEBP', kind, [0, 0, 0, 0]];
  assert.deepEqual(
    layout.parseImageSize(bytes(...head('VP8 '), [0, 0, 0, 0x9d, 0x01, 0x2a, 0xd0, 0x02, 0xa0, 0x0f])),
    { width: 720, height: 4000 }
  );
  assert.deepEqual(
    layout.parseImageSize(bytes(...head('VP8X'), [0, 0, 0, 0, 0x64, 0x04, 0, 0xdb, 0x16, 0])),
    { width: 1125, height: 5852 }
  );
  const packed = (720 - 1) | ((1000 - 1) << 14);
  assert.deepEqual(
    layout.parseImageSize(bytes(...head('VP8L'), [0x2f, packed & 255, (packed >> 8) & 255, (packed >> 16) & 255, (packed >>> 24) & 255, 0, 0, 0, 0, 0])),
    { width: 720, height: 1000 }
  );
});

test('parseImageSize returns null for truncated or unknown data', () => {
  assert.equal(layout.parseImageSize(bytes([0xff, 0xd8, 0xff, 0xe0, 0x40, 0x00])), null);
  assert.equal(layout.parseImageSize(bytes('<html>blocked</html>........')), null);
  assert.equal(layout.parseImageSize(new Uint8Array()), null);
});

test('buildPageLayouts uses real sizes and estimates unknown pages from their neighbours', () => {
  const strip = { width: 720, height: 14400 };
  const pages = layout.buildPageLayouts([strip, undefined, strip], 360);
  assert.deepEqual(pages.map((p) => p.length), [7200, 7200, 7200]);
  assert.deepEqual(pages.map((p) => p.offset), [0, 7200, 14400]);
});

test('findPageAtOffset finds the page inside strips much taller than the screen', () => {
  const pages = layout.buildPageLayouts(Array(3).fill({ width: 720, height: 14400 }), 360);
  assert.equal(layout.findPageAtOffset(pages, 0), 0);
  assert.equal(layout.findPageAtOffset(pages, 7199), 0);
  assert.equal(layout.findPageAtOffset(pages, 7200), 1);
  assert.equal(layout.findPageAtOffset(pages, 999999), 2);
  assert.equal(layout.findPageAtOffset([], 10), 0);
});

test('countPagesToPrefetch loads several normal pages but never decodes a giant strip twice', () => {
  const page = { width: 1000, height: 1449 };
  const strip = { width: 720, height: 17801 };
  assert.equal(layout.countPagesToPrefetch(Array(20).fill(page), 1, false), 6);
  assert.equal(layout.countPagesToPrefetch(Array(20).fill(strip), 1, false), 0);
  assert.equal(layout.countPagesToPrefetch([page, page, page, strip, page], 1, false), 2);
  assert.equal(layout.countPagesToPrefetch([page, undefined], 1, false), 1);
  assert.equal(layout.countPagesToPrefetch(Array(3).fill({ width: 1000, height: 1449 }), 3, false), 0);
});

test('isGiantStrip singles out pages that are heavy to draw', () => {
  assert.equal(layout.isGiantStrip({ width: 800, height: 19021 }), true);
  assert.equal(layout.isGiantStrip({ width: 900, height: 8000 }), true);
  assert.equal(layout.isGiantStrip({ width: 1000, height: 1449 }), false);
  assert.equal(layout.isGiantStrip(undefined), false);
});

// The most picture memory the list can hold at any scroll position with this window.
const heaviestMoment = (sizes, width, viewport, windowSize) => {
  const pages = layout.buildPageLayouts(sizes, width);
  const end = pages.at(-1).offset + pages.at(-1).length;
  let worst = 0;
  for (let top = 0; top < end; top += 7) {
    const bytes = pages
      .filter((p) => p.offset < top + windowSize * viewport && p.offset + p.length > top)
      .reduce((sum, p) => sum + layout.decodedPageBytes(sizes[p.index]), 0);
    worst = Math.max(worst, bytes);
  }
  return worst;
};

test('the reader never keeps more pictures than the screen has graphics memory for', () => {
  // Dark-Manga chapter that froze from page 5: nine of these pages are over the 121 MB limit.
  const chapter = Array(50).fill({ width: 1000, height: 3537 });
  const pages = layout.buildPageLayouts(chapter, 384);
  for (const [w, h] of [[720, 1560], [720, 1600], [1080, 2340], [1080, 2400], [1440, 3120]]) {
    const viewport = (384 * h) / w;
    const size = layout.listWindowSize(chapter, pages, viewport, layout.graphicsBudgetBytes(w, h));
    const used = heaviestMoment(chapter, 384, viewport, size);
    assert.ok(used < w * h * 48, `${w}x${h}: ${used} bytes with a window of ${size}`);
    assert.ok(size >= 3, `${w}x${h}: keeps a screen ready on each side`);
  }
});

test('the reader still looks far ahead when the pictures are light or the screen is large', () => {
  const windowFor = (page, w, h) => {
    const sizes = Array(50).fill(page);
    const pages = layout.buildPageLayouts(sizes, 384);
    return layout.listWindowSize(sizes, pages, (384 * h) / w, layout.graphicsBudgetBytes(w, h));
  };
  assert.equal(windowFor({ width: 1000, height: 3537 }, 1440, 3120), 9);
  assert.equal(windowFor({ width: 720, height: 1040 }, 1080, 2340), 9);
  assert.equal(windowFor({ width: 720, height: 17801 }, 1080, 2340), 9);
});

test('one heavy stretch is enough to make the reader keep fewer pages', () => {
  const light = { width: 720, height: 1040 };
  const heavy = { width: 1000, height: 3537 };
  const sizes = [...Array(20).fill(light), ...Array(10).fill(heavy), ...Array(20).fill(light)];
  const pages = layout.buildPageLayouts(sizes, 384);
  const size = layout.listWindowSize(sizes, pages, 832, layout.graphicsBudgetBytes(1080, 2340));
  assert.ok(size < 9);
});

test('pages that are not measured yet count as heavy as the heaviest known one', () => {
  const heavy = { width: 1000, height: 3537 };
  const budget = layout.graphicsBudgetBytes(1080, 2340);
  const windowFor = (sizes) =>
    layout.listWindowSize(sizes, layout.buildPageLayouts(sizes, 384), 832, budget);
  assert.equal(windowFor([heavy, ...Array(49).fill(undefined)]), windowFor(Array(50).fill(heavy)));
  assert.ok(windowFor(Array(50).fill(undefined)) >= 3);
  assert.equal(windowFor([]), 9);
});

test('pages the list already holds are not downloaded a second time', () => {
  const pages = layout.buildPageLayouts(Array(20).fill({ width: 1000, height: 2000 }), 500);
  // 1000 high each. The list of 5 screens holds one screen plus two ahead: up to 800 * 3.
  assert.equal(layout.firstPageBeyondList(pages, 0, 800, 5), 3);
  assert.equal(layout.firstPageBeyondList(pages, 1000, 800, 5), 4);
  assert.equal(layout.firstPageBeyondList(pages, 0, 800, 3), 2);
  assert.equal(layout.firstPageBeyondList(pages, 19000, 800, 5), 20);
  assert.equal(layout.firstPageBeyondList([], 0, 800, 5), 0);
});

test('when only files are saved, the next giant strip is fetched early too', () => {
  const page = { width: 1000, height: 1449 };
  const strip = { width: 1000, height: 6500 };
  assert.equal(layout.countPagesToPrefetch(Array(20).fill(strip), 1, true), 1);
  assert.equal(layout.countPagesToPrefetch([page, page, strip, page], 1, true), 3);
  assert.equal(layout.countPagesToPrefetch(Array(20).fill(page), 1, true), 6);
  assert.equal(layout.countPagesToPrefetch([strip], 1, true), 0);
});

test('chapter cache shares one request and serves it again', async () => {
  let calls = 0;
  const cache = createChapterCache(async (url) => ({ url, n: ++calls }));
  const [a, b] = await Promise.all([cache.load('u1'), cache.load('u1')]);
  assert.equal(a, b);
  assert.equal(calls, 1);
  assert.equal(cache.peek('u1'), a);
});

test('chapter cache does not remember failures', async () => {
  let calls = 0;
  const cache = createChapterCache(async () => {
    if (++calls === 1) throw new Error('offline');
    return 'ok';
  });
  await assert.rejects(cache.load('u1'), /offline/);
  assert.equal(await cache.load('u1'), 'ok');
});

test('chapter cache expires old entries and drops the oldest over the limit', async () => {
  let now = 0;
  const cache = createChapterCache(async (url) => url, { ttlMs: 100, maxEntries: 2, now: () => now });
  await cache.load('a');
  await cache.load('b');
  await cache.load('c');
  assert.equal(cache.peek('a'), null);
  assert.equal(cache.peek('c'), 'c');
  now = 101;
  assert.equal(cache.peek('c'), null);
});
