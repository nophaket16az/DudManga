import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { findBookmarkIndex, markBookmarkedCards, unlinkFromBookmarks } = require('../.tmp-test/bookmarkUpdates.js');
const { parseCardList, parseMangaDetail } = require('../.tmp-test/parser.js');

const link = (sourceId, slug, title) => ({ sourceId, seriesUrl: `https://${sourceId}.test/${slug}/`, title });
const card = (title, links = []) => ({ id: title, title, url: `https://card.test/${title}`, linkedSources: links });
const saved = (title, slug, links = []) => ({
  title,
  seriesUrl: `https://gomanga.test/${slug}/`,
  linkedSources: links,
  addedAt: 1,
});

test('markBookmarkedCards marks a bookmarked title on every site and leaves the others alone', () => {
  const bookmarks = [
    saved('Solo Leveling', 'solo'),
    saved('Rogue First Prince', 'rogue', [link('blackcat', 'rogue', 'เจ้าชายนอกคอก')]),
  ];
  const cards = [
    card('Solo Leveling'),
    card('Other name', [link('gomanga', 'solo', 'Other name')]),
    card('เจ้าชายนอกคอก'),
    card('Merged', [link('upmanga', 'x', 'Merged'), link('blackcat', 'rogue', 'Merged')]),
    card('Solo Leveling Ragnarok'),
  ];
  const marked = markBookmarkedCards(cards, bookmarks);
  assert.deepEqual(marked.map((c) => Boolean(c.isBookmarked)), [true, true, true, true, false]);
  // Cards that stay the same object are not drawn again.
  assert.equal(marked[4], cards[4]);
  assert.equal(markBookmarkedCards(cards, []), cards);
});

test('findBookmarkIndex prefers the very same page to the same title on another site', () => {
  const list = [saved('Solo Leveling', 'a'), saved('Solo Leveling', 'b')];
  assert.equal(findBookmarkIndex(list, { title: 'Solo Leveling', seriesUrl: 'https://gomanga.test/b' }), 1);
  assert.equal(findBookmarkIndex(list, { title: 'Solo Leveling', seriesUrl: 'https://upmanga.test/s' }), 0);
  assert.equal(findBookmarkIndex(list, { title: 'Tower', seriesUrl: 'https://upmanga.test/t' }), -1);
  assert.equal(findBookmarkIndex([saved('', 'a')], { title: '', seriesUrl: '' }), -1);
});

test('a page that was unlinked no longer counts as bookmarked', () => {
  const wrong = link('upmanga', 'wrong', 'Wrong Title');
  const right = link('darkmanga', 'solo', 'Solo Leveling');
  const other = saved('Tower', 'tower', [wrong]);
  const list = unlinkFromBookmarks([saved('Solo Leveling', 'solo', [right, wrong]), other], 'solo leveling', [
    wrong.seriesUrl,
  ]);
  assert.deepEqual(list[0].linkedSources, [right]);
  assert.equal(list[1], other);
});

test('ratings are not read from the sites any more', () => {
  const html = `<body><div class="listupd"><div class="bs"><div class="bsx"><a href="https://x.test/a/"><div class="tt">A</div><div class="numscore">7.9</div></a></div></div></div></body>`;
  assert.ok(!('rating' in parseCardList(html, 'catalog', 1, 'gomanga').items[0]));
  assert.ok(!('rating' in parseMangaDetail(html, 'https://x.test/a/', 'gomanga')));
});
