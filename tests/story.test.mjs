import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  STRIP_ROWS,
  STRIP_WIDTH,
  findSimilarCards,
  isSameStory,
  sharedChapters,
  sharedPictures,
  storyPairKey,
} = require('../.tmp-test/storyMatch.js');
const { readGreyPng } = require('../.tmp-test/greyPng.js');
const { joinLinkedCards } = require('../.tmp-test/linkedCards.js');
const { KNOWN_STORIES, storiesByAddress } = require('../.tmp-test/knownStories.js');
const { detectSourceFromUrl } = require('../.tmp-test/sources.js');
const { normalizeUrl } = require('../.tmp-test/parser.js');
const { mergeSeriesCardsAcrossSources } = require('../.tmp-test/seriesMatcher.js');

function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

/** Drawings made of blocks, so that they are as uneven as real pages. */
function drawing(seed, rows) {
  const random = randomFrom(seed);
  const strip = new Uint8Array(rows * STRIP_WIDTH);
  for (let y = 0; y < rows; y += 4) {
    for (let x = 0; x < STRIP_WIDTH; x += 4) {
      const value = Math.floor(random() * 256);
      for (let dy = 0; dy < 4 && y + dy < rows; dy++) {
        strip.fill(value, (y + dy) * STRIP_WIDTH + x, (y + dy) * STRIP_WIDTH + x + 4);
      }
    }
  }
  return strip;
}
const join = (...strips) => Uint8Array.from(strips.flatMap((strip) => [...strip]));
const ROWS = STRIP_ROWS * 1.5;

test('the same chapter is found again behind a page that the site put first', async () => {
  const pages = drawing(1, ROWS);
  assert.equal(await isSameStory(pages, join(drawing(2, 60), pages)), true);
  assert.equal(await isSameStory(join(drawing(2, 60), pages), pages), true);
});

test('another translation is the same story: some places of a page differ', async () => {
  const pages = drawing(3, ROWS);
  const random = randomFrom(4);
  const translated = pages.map((value, i) => ((i >> 4) % 40 < 6 ? 255 : value + (random() < 0.1 ? 8 : 0)));
  assert.equal(await isSameStory(pages, translated), true);
});

test('other chapters are not the same story, also with the same first page', async () => {
  assert.equal(await isSameStory(drawing(5, ROWS), drawing(6, ROWS)), false);
  const credits = drawing(7, 40);
  assert.equal(await isSameStory(join(credits, drawing(5, ROWS)), join(credits, drawing(6, ROWS))), false);
});

test('the same pictures in another order do not count', async () => {
  const parts = Array.from({ length: 10 }, (_, i) => drawing(20 + i, 25));
  const share = await sharedPictures(join(...parts), join(...[...parts].reverse()));
  assert.ok(share < 0.4, String(share));
});

test('nothing is decided from empty pages or too few of them', async () => {
  const empty = new Uint8Array(ROWS * STRIP_WIDTH).fill(255);
  assert.equal(await isSameStory(empty, empty), null);
  assert.equal(await isSameStory(drawing(8, 10), drawing(8, 10)), null);
  // A chapter with only a notice in it.
  assert.equal(await isSameStory(drawing(8, 20), drawing(9, ROWS)), null);
  assert.equal(await isSameStory(drawing(9, ROWS), drawing(8, 20)), null);
});

const card = (sourceId, title, label = 'ตอนที่ 30') => {
  const url = `https://${sourceId}.example/${encodeURIComponent(title)}/`;
  return {
    id: url,
    sourceId,
    title,
    url,
    coverUrl: `${url}cover.jpg`,
    type: 'Manhwa',
    chapterLabel: label,
    isChapterLink: false,
    linkedSources: [{ sourceId, seriesUrl: url, title, latestChapter: label }],
  };
};
const baby = card('singmanga', 'The Baby Sprout Blooming in the Family');
const little = card('blackcat', 'The Little Sprout Blooming in the Family');
const other = card('upmanga', 'Another Story');
const titles = (pairs) => pairs.map(({ a, b }) => [a.title, b.title]);

test('results with a similar name or cover are worth a look, others are not', () => {
  assert.deepEqual(titles(findSimilarCards([baby, other, little])), [[baby.title, little.title]]);
  const cover = drawing(9, 16);
  const covers = new Map([[baby.url, cover], [other.url, cover], [little.url, drawing(10, 16)]]);
  assert.deepEqual(titles(findSimilarCards([baby, other], covers)), [[baby.title, other.title]]);
  assert.deepEqual(findSimilarCards([other, card('gomanga', 'ดาบพิฆาต')]), []);
});

test('the chapters that both sites have are compared from the newest on', () => {
  const list = (site, ...numbers) =>
    numbers.map((n) => ({ number: String(n), title: `ตอนที่ ${n}`, url: `${site}/${n}`, date: '' }));
  const shared = sharedChapters(list('a', 9, 12, 11, 10), list('b', 10, 9, 8));
  assert.deepEqual(shared.map(([a, b]) => [a.url, b.url]), [['a/10', 'b/10'], ['a/9', 'b/9']]);
  assert.deepEqual(sharedChapters(list('a', 3), list('b', 2, 1)), []);
});

const same = new Set([storyPairKey(baby.url, little.url)]);

test('results with the same story become one card', () => {
  const results = mergeSeriesCardsAcrossSources([baby, other, little]);
  assert.equal(results.length, 3);
  const joined = joinLinkedCards(results, [], same);
  assert.deepEqual(joined.map((c) => c.linkedSources.map((l) => l.sourceId)), [['singmanga', 'blackcat'], ['upmanga']]);
});

test('the same story is one card also when a site has it twice with different chapters', () => {
  const first = card('gomanga', 'Hero Became the Eldest Son', 'ตอนที่ 90');
  const second = card('gomanga', 'Hero Becomes Eldest Son', 'ตอนที่ 11');
  const checked = new Set([storyPairKey(first.url, second.url)]);
  const [joined, ...rest] = joinLinkedCards(mergeSeriesCardsAcrossSources([second, first]), [], checked);
  assert.equal(rest.length, 0);
  assert.equal(joined.linkedSources.length, 1);
  assert.equal(joined.linkedSources[0].seriesUrl, first.url);
});

test('titles that the reader unlinked stay apart, whatever their story', () => {
  const link = (c) => ({ sourceId: c.sourceId, seriesUrl: c.url, title: c.title });
  const record = { canonicalKey: 'baby', displayTitle: 'baby', links: [link(baby)], removedUrls: [little.url], updatedAt: 1 };
  assert.equal(joinLinkedCards(mergeSeriesCardsAcrossSources([baby, little]), [record], same).length, 2);
});

test('stories that came with the app are one card at once, from any of their sites', () => {
  const third = card('nanomanga', 'A Family With a Sprout');
  const known = storiesByAddress([[baby.url, little.url, third.url].map(normalizeUrl)]);
  const joined = joinLinkedCards(mergeSeriesCardsAcrossSources([other, little, third]), [], new Set(), known);
  assert.deepEqual(joined.map((c) => c.linkedSources.map((l) => l.sourceId)), [['upmanga'], ['blackcat', 'nanomanga']]);
  const link = { sourceId: 'blackcat', seriesUrl: little.url, title: little.title };
  const unlinked = { canonicalKey: 'little', displayTitle: 'little', links: [link], removedUrls: [third.url], updatedAt: 1 };
  assert.equal(joinLinkedCards([little, third], [unlinked], new Set(), known).length, 2);
});

test('the list that comes with the app has whole addresses of known sites, each in one story', () => {
  assert.ok(KNOWN_STORIES.length > 100);
  const seen = new Set();
  for (const story of KNOWN_STORIES) {
    assert.ok(story.length >= 2);
    for (const address of story) {
      assert.equal(address, normalizeUrl(address));
      assert.ok(address.startsWith(normalizeUrl(detectSourceFromUrl(address).baseUrl)), address);
      assert.ok(!seen.has(address), address);
      seen.add(address);
    }
  }
});

function png(width, height, colorType, filter, pointAt) {
  const channels = { 0: 1, 2: 3, 6: 4 }[colorType];
  const rows = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => pointAt(x, y)).flat());
  const raw = rows.flatMap((row, y) => [
    filter,
    ...row.map((value, i) => {
      const left = i >= channels ? row[i - channels] : 0;
      const up = y ? rows[y - 1][i] : 0;
      const corner = y && i >= channels ? rows[y - 1][i - channels] : 0;
      const p = left + up - corner;
      const [dl, du, dc] = [left, up, corner].map((v) => Math.abs(p - v));
      const paeth = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      return (value - [0, left, up, (left + up) >> 1, paeth][filter]) & 255;
    }),
  ]);
  const chunk = (name, data) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    return Buffer.concat([size, Buffer.from(name), data, Buffer.alloc(4)]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = colorType;
  const packed = deflateSync(Buffer.from(raw));
  return new Uint8Array(Buffer.concat([
    Buffer.alloc(8),
    chunk('IHDR', header),
    chunk('IDAT', packed.subarray(0, 9)),
    chunk('IDAT', packed.subarray(9)),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

test('small pictures are read in every way that a PNG can be written', () => {
  const value = (x, y) => (x * 37 + y * 91) % 256;
  for (const filter of [0, 1, 2, 3, 4]) {
    const grey = readGreyPng(png(5, 7, 0, filter, (x, y) => [value(x, y)]));
    const color = readGreyPng(png(5, 7, 6, filter, (x, y) => [value(x, y), value(x, y), value(x, y), 255]));
    for (const { width, height, grey: points } of [grey, color]) {
      assert.deepEqual([width, height], [5, 7]);
      points.forEach((point, i) => assert.equal(point, value(i % 5, Math.floor(i / 5)), `filter ${filter}`));
    }
  }
});
