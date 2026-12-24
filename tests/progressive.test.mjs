import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { mergePagesAsTheyArrive } = require('../.tmp-test/progressivePages.js');
const { appendSeriesCards, mergeSeriesCardsAcrossSources } = require('../.tmp-test/seriesMatcher.js');
const { readMergedSources, SOURCES } = require('../.tmp-test/sources.js');

const card = (sourceId, title) => ({
  id: `${sourceId}:${title}`,
  sourceId,
  title,
  url: `https://${sourceId}.test/${encodeURIComponent(title)}`,
  coverUrl: '',
  type: 'Manga',
  chapterLabel: '',
  isChapterLink: false,
});
const page = (sourceId, titles, hasNextPage = false) => ({
  items: titles.map((t) => card(sourceId, t)),
  page: 1,
  hasNextPage,
  maxPage: hasNextPage ? 2 : 1,
});
const after = (ms, value) =>
  new Promise((resolve, reject) =>
    setTimeout(() => (value instanceof Error ? reject(value) : resolve(value)), ms)
  );
const titles = (items) => items.map((i) => i.title);

test('fast sites are shown without waiting for a slow one', async () => {
  const partials = [];
  const start = Date.now();
  const result = await mergePagesAsTheyArrive(
    [
      after(400, page('gomanga', ['Naruto', 'Bleach'], true)),
      after(5, page('upmanga', ['Blue Lock', 'Naruto'])),
      after(15, page('singmanga', ['Kagurabachi'])),
    ],
    1,
    (items) => partials.push({ at: Date.now() - start, items }),
    50
  );
  assert.equal(partials.length, 1);
  assert.ok(partials[0].at < 300, `first cards after ${partials[0].at} ms`);
  assert.deepEqual(titles(partials[0].items), ['Blue Lock', 'Kagurabachi', 'Naruto']);
  assert.equal(result.hasNextPage, true);
});

test('a late site never moves cards that are already on screen', async () => {
  let shown = [];
  const result = await mergePagesAsTheyArrive(
    [
      after(200, page('gomanga', ['Naruto', 'Bleach'])),
      after(5, page('upmanga', ['Blue Lock', 'Naruto'])),
    ],
    1,
    (items) => (shown = items),
    20
  );
  assert.deepEqual(
    result.items.slice(0, shown.length).map((i) => i.id),
    shown.map((i) => i.id)
  );
  assert.deepEqual(titles(result.items), ['Blue Lock', 'Naruto', 'Bleach']);
  const naruto = result.items[1].linkedSources.map((l) => l.sourceId).sort();
  assert.deepEqual(naruto, ['gomanga', 'upmanga']);
});

test('a failed site is skipped, and only a total failure is an error', async () => {
  const down = () => after(5, new Error('HTTP 503'));
  const result = await mergePagesAsTheyArrive([down(), after(5, page('upmanga', ['Bleach']))], 1);
  assert.deepEqual(titles(result.items), ['Bleach']);
  await assert.rejects(mergePagesAsTheyArrive([down(), down()], 1), /HTTP 503/);
});

test('adding cards leaves the ones already on screen untouched, so they are not redrawn', () => {
  const shown = appendSeriesCards([], page('gomanga', ['Naruto', 'Bleach']).items);
  const next = appendSeriesCards(shown, page('upmanga', ['Blue Lock', 'Naruto']).items);
  assert.deepEqual(titles(next), ['Naruto', 'Bleach', 'Blue Lock']);
  assert.equal(next[1], shown[1]);
  assert.notEqual(next[0], shown[0]);
  assert.equal(shown[0].linkedSources.length, 1);
});

test('adding cards in steps gives the same list as merging everything at once', () => {
  const a = page('gomanga', ["The Weapon's Return", 'Naruto', 'Bleach']).items;
  const b = page('upmanga', ['The Weapon Return', 'Blue Lock', 'Bleach']).items;
  assert.deepEqual(
    appendSeriesCards(appendSeriesCards([], a), b),
    mergeSeriesCardsAcrossSources([...a, ...b])
  );
});

test('the saved choice of sites to combine survives bad data and needs at least two sites', () => {
  const all = SOURCES.map((s) => s.id);
  assert.deepEqual(readMergedSources(['manga168', 'gomanga']), ['gomanga', 'manga168']);
  assert.deepEqual(readMergedSources(['gomanga', 'closed-site', 'upmanga']), ['gomanga', 'upmanga']);
  assert.deepEqual(readMergedSources(['gomanga']), all);
  assert.deepEqual(readMergedSources(null), all);
});
