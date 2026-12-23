import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const parser = require('../.tmp-test/parser.js');
const gomanga = require('../.tmp-test/gomanga.js');

test('decodeHtmlEntities handles numeric and named entities', () => {
  assert.equal(
    parser.decodeHtmlEntities('The Mercenary&#8217;s &amp; &quot;Hero&quot; &#x2014; ok'),
    'The Mercenary’s & "Hero" — ok'
  );
});

test('extractImgSrc supports unquoted and quoted src and lazy attrs', () => {
  assert.equal(
    parser.extractImgSrc('<img src=https://www.go-mangax.com/wp-content/uploads/a.jpg />'),
    'https://www.go-mangax.com/wp-content/uploads/a.jpg'
  );
  assert.equal(
    parser.extractImgSrc('<img data-lazy-src="https://cdn.example.com/b.webp" src="https://cdn.example.com/placeholder.svg" />'),
    'https://cdn.example.com/b.webp'
  );
  assert.equal(
    parser.extractImgSrc("<img src='https://www.go-mangax.com/c.png'>"),
    'https://www.go-mangax.com/c.png'
  );
});

test('groupUpdatesBySeries collapses duplicates while keeping newest first', () => {
  const sample = [
    { id: '1', title: 'Alpha', url: 'https://x/73', coverUrl: '', type: 'Manhwa', chapterLabel: 'ตอนที่ 73', isChapterLink: true },
    { id: '2', title: 'Beta', url: 'https://x/10', coverUrl: '', type: 'Manga', chapterLabel: 'ตอนที่ 10', isChapterLink: true },
    { id: '3', title: 'alpha', url: 'https://x/72', coverUrl: '', type: 'Manhwa', chapterLabel: 'ตอนที่ 72', isChapterLink: true },
  ];
  const grouped = parser.groupUpdatesBySeries(sample);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].url, 'https://x/73');
  assert.equal(grouped[0].extraChaptersCount, 1);
  assert.equal(grouped[1].title, 'Beta');
  assert.equal(grouped[1].extraChaptersCount, 0);
});

test('parseChapter falls back to #readerarea when ts_reader is absent', () => {
  const html = `
    <html><head><style>.listupd{}</style></head><body>
      <h1 class="entry-title">Demo Title ตอนที่ 5 แปลไทย</h1>
      <div class="allc">มังงะเรื่อง <a href="https://www.go-mangax.com/demo/">Demo Title</a></div>
      <div id="readerarea">
        <img src="https://www.go-mangax.com/wp-content/themes/loader.svg" />
        <img src="https://www.go-mangax.com/wp-content/uploads/2026/01/01.webp" />
        <img data-src="https://www.go-mangax.com/wp-content/uploads/2026/01/02.webp" />
      </div>
    </body></html>
  `;
  const ch = parser.parseChapter(html, 'https://www.go-mangax.com/demo-ch-5/');
  assert.equal(ch.seriesUrl, 'https://www.go-mangax.com/demo/');
  assert.equal(ch.chapterLabel, 'ตอนที่ 5');
  assert.deepEqual(ch.images, [
    'https://www.go-mangax.com/wp-content/uploads/2026/01/01.webp',
    'https://www.go-mangax.com/wp-content/uploads/2026/01/02.webp',
  ]);
});

test('live: fetchAuthorUpdates, fetchChapter, fetchMangaDetail, and searchManga', async () => {
  const updates = await gomanga.fetchAuthorUpdates(1);
  assert.ok(updates.items.length >= 5, `expected >=5 author items, got ${updates.items.length}`);
  assert.ok(updates.hasNextPage, 'expected author page 1 to have next page');
  assert.ok(updates.maxPage > 100, `expected maxPage > 100, got ${updates.maxPage}`);
  assert.match(updates.items[0].coverUrl, /^https:\/\//);

  const chapter = await gomanga.fetchChapter(updates.items[0].url);
  assert.ok(chapter.images.length > 5, `expected >5 images, got ${chapter.images.length}`);
  assert.ok(chapter.seriesUrl && chapter.seriesUrl.startsWith('https://'), 'expected valid seriesUrl from .allc');

  const detail = await gomanga.fetchMangaDetail(chapter.seriesUrl);
  assert.ok(detail.title.length > 0, 'expected series title');
  assert.ok(detail.chapters.length > 0, 'expected non-empty chapter list');
  assert.match(detail.coverUrl, /^https:\/\//);

  const search = await gomanga.searchManga('เกิดใหม่', 1);
  assert.ok(search.items.length > 0, 'expected Thai search results');
  assert.match(search.items[0].coverUrl, /^https:\/\//);
});
