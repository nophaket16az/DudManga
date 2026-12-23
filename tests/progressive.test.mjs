import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { mergePagesAsTheyArrive } = require('../.tmp-test/progressivePages.js');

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
