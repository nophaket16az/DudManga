import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { hideTitle, isTitleHidden, readHiddenTitles, unhideTitle, withoutHiddenCards } = require('../.tmp-test/hiddenTitles.js');

const link = (sourceId, slug, title) => ({ sourceId, seriesUrl: `https://${sourceId}.test/${slug}/`, title });
const title = (name, slug, links = []) => ({
  title: name,
  seriesUrl: `https://gomanga.test/${slug}/`,
  coverUrl: `https://img.test/${slug}.jpg`,
  linkedSources: links,
});
const card = (name, url, links = []) => ({ id: name, title: name, url, linkedSources: links });
const names = (cards) => cards.map((c) => c.title);

test('a hidden title disappears on every site, and spin-offs and other titles stay', () => {
  const hidden = hideTitle([], title('Solo Leveling', 'solo', [link('blackcat', 'solo-th', 'เลเวลอัพคนเดียว')]), 1);
  const cards = [
    card('Solo Leveling', 'https://upmanga.test/solo/'),
    card('Another name', 'https://gomanga.test/solo'),
    card('เลเวลอัพคนเดียว', 'https://nanomanga.test/1/'),
    card('Merged', 'https://x.test/1/', [link('blackcat', 'solo-th', 'Merged')]),
    card('Solo Leveling Ragnarok', 'https://gomanga.test/ragnarok/'),
    card('Naruto', 'https://gomanga.test/naruto/'),
  ];
  assert.deepEqual(names(withoutHiddenCards(cards, hidden)), ['Solo Leveling Ragnarok', 'Naruto']);
});

test('without hidden titles the same list comes back, so nothing is drawn again', () => {
  const cards = [card('Naruto', 'https://gomanga.test/naruto/')];
  assert.equal(withoutHiddenCards(cards, []), cards);
});

test('the newest hidden title comes first and the same title is kept once', () => {
  let hidden = hideTitle([], title('Naruto', 'naruto'), 1);
  hidden = hideTitle(hidden, title('Bleach', 'bleach'), 2);
  hidden = hideTitle(hidden, title('Naruto', 'naruto-2'), 3);
  assert.deepEqual(names(hidden), ['Naruto', 'Bleach']);
  assert.equal(hidden[0].hiddenAt, 3);
});

test('hiding a title again keeps the pages that were known before', () => {
  let hidden = hideTitle([], title('Naruto', 'naruto', [link('blackcat', 'n', 'นารูโตะ')]), 1);
  hidden = hideTitle(hidden, title('Naruto', 'naruto'), 2);
  assert.equal(isTitleHidden(hidden, title('นารูโตะ', 'other')), true);
});

test('a title can be shown again, also from another site', () => {
  const hidden = hideTitle(hideTitle([], title('Naruto', 'naruto'), 1), title('Bleach', 'bleach'), 2);
  const other = { title: 'Naruto', seriesUrl: 'https://upmanga.test/n/' };
  assert.equal(isTitleHidden(hidden, other), true);
  const after = unhideTitle(hidden, other);
  assert.deepEqual(names(after), ['Bleach']);
  assert.equal(isTitleHidden(after, other), false);
});

test('a damaged saved list hides nothing by mistake', () => {
  assert.deepEqual(readHiddenTitles(null), []);
  assert.deepEqual(readHiddenTitles({ a: 1 }), []);
  assert.deepEqual(names(readHiddenTitles([null, 'x', {}, { ...title('Naruto', 'naruto'), hiddenAt: 1 }])), ['Naruto']);
});
