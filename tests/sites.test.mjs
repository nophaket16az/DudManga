import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const gomanga = require('../.tmp-test/gomanga.js');
const matcher = require('../.tmp-test/seriesMatcher.js');
const { parseMgekoChaptersHtml } = require('../.tmp-test/mgeko.js');
const { parseCardList } = require('../.tmp-test/parser.js');
const { chapterPagesFor, trimReadKeys } = require('../.tmp-test/bookmarkUpdates.js');

/** Answers every request from `pages` (URL prefix to HTML) and returns the URLs that were asked for. */
async function withPages(pages, run) {
  const realFetch = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    const match = Object.keys(pages)
      .sort((a, b) => b.length - a.length)
      .find((prefix) => String(url).startsWith(prefix));
    return new Response(match ? pages[match] : '', { status: match ? 200 : 404 });
  };
  try {
    return { result: await run(), asked };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const bullyPage = (prev, next) => {
  const data = `{"labels":{"prev":"ก่อนหน้า","next":"ถัดไป"}},{"TitleManga":"A","num":"2","prev":"${prev}","next":"${next}","images":["/img/1.jpg"]}`;
  return `<script>self.__next_f.push([1,${JSON.stringify(data)}])</script>`;
};

test('BullyManga chapters link to their neighbours, not to the button labels', async () => {
  const url = 'https://bully-manga.com/a-ep0002';
  const middle = await withPages({ [url]: bullyPage('/a-ep0001', '/a-ep0003') }, () => gomanga.fetchChapter(url));
  assert.equal(middle.result.prevUrl, 'https://bully-manga.com/a-ep0001');
  assert.equal(middle.result.nextUrl, 'https://bully-manga.com/a-ep0003');
  const newest = await withPages({ [url]: bullyPage('/a-ep0001', '') }, () => gomanga.fetchChapter(url));
  assert.equal(newest.result.nextUrl, null);
});

test('NanoManga chapters carry the name of the title, not of a menu link', async () => {
  const url = 'https://nano-manga.com/manga/demon-king/ch-66/';
  const html = `<body><a href="https://nano-manga.com/manga/demon-king/"> Manga Info </a>
    <h1>Why I Quit Being the Demon King - ตอนที่ 66</h1></body>`;
  const { result } = await withPages({ [url]: html }, () => gomanga.fetchChapter(url));
  assert.equal(result.seriesTitle, 'Why I Quit Being the Demon King');
  assert.equal(result.seriesUrl, 'https://nano-manga.com/manga/demon-king/');
});

test('BlackCat chapters carry the name of the title without the words around it', async () => {
  const url = 'https://mangablackcat.com/manga/kagurabachi/1';
  const html = `<title>อ่าน Kagurabachi คากุระบาจิ Chapter 1</title><body>
    <a href="https://mangablackcat.com/manga/kagurabachi"> <svg></svg> </a>
    <h1> Kagurabachi คากุระบาจิ </h1></body>`;
  const { result } = await withPages({ [url]: html }, () => gomanga.fetchChapter(url));
  assert.equal(result.seriesTitle, 'Kagurabachi คากุระบาจิ');
});

test('SlowManga title pages are asked for in a way that skips its outdated copy', async () => {
  const url = 'https://www.slowmanga.net/manga/kagurabachi/';
  const { result, asked } = await withPages({ [url]: '<body></body>' }, () => gomanga.fetchMangaDetail(url));
  assert.match(asked[0], /^https:\/\/www\.slowmanga\.net\/manga\/kagurabachi\/\?t=\d+$/);
  assert.equal(result.seriesUrl, url);
});

test('Sing-Manga cards get their chapter from the front page', async () => {
  const site = 'https://www.sing-manga.com';
  const card = (slug, extra) =>
    `<div class="bs"><div class="bsx"><a href="${site}/manga/${slug}/" title="${slug}"><div class="tt">${slug}</div>${extra}</a></div></div>`;
  const pages = {
    [`${site}/manga/`]: `<body><div class="listupd">${card('a', '')}${card('b', '')}</div></body>`,
    [`${site}/`]: `<body><div class="listupd">${card('a', '')}</div><div class="listupd">${card('a', '<div class="epxs"> Chapter 45 </div><div class="epxs"> Chapter 44 </div>')}</div></body>`,
  };
  const { result } = await withPages(pages, () => gomanga.fetchSourceCatalog('singmanga', 1, false));
  assert.deepEqual(result.items.map((i) => i.chapterLabel), ['ตอนที่ 45', '']);
  assert.equal(result.items[0].linkedSources[0].latestChapter, 'ตอนที่ 45');
  delete pages[`${site}/`];
  const without = await withPages(pages, () => gomanga.fetchSourceCatalog('singmanga', 1, false));
  assert.equal(without.result.items.length, 2);
});

test('a card without any chapter does not show "ตอนที่ ?"', () => {
  const html = `<div class="listupd"><div class="bs"><div class="bsx"><a href="https://x.test/a/"><div class="tt">A</div><div class="epxs">ตอนที่ ?</div></a></div></div></div>`;
  assert.equal(parseCardList(html, 'catalog', 1, 'slowmanga').items[0].chapterLabel, '');
});

test('titles that differ only in spacing or number commas are the same series', () => {
  assert.ok(matcher.isSameSeries('Full-Time Swordsman ผู้ฝึกกระบี่เต็มเวลา', 'FullTime Swordsman'));
  assert.ok(matcher.isSameSeries('Player Who Returned 10,000 Years Later', 'Player Who Returned 10000 Years Later'));
  assert.ok(!matcher.isSameSeries('Solo Leveling', 'Solo Leveling 2'));
});

test('findSyncedIndex follows the chapter on screen, also past the end of the list', () => {
  const chapters = ['98', '97', '96'].map((key) => ({ key, mirrors: [{ url: `https://slow.test/${key}/` }] }));
  assert.equal(matcher.findSyncedIndex(chapters, 'https://slow.test/97/', '96'), 1);
  assert.equal(matcher.findSyncedIndex(chapters, 'https://other.test/96', '96'), 2);
  assert.equal(matcher.findSyncedIndex(chapters, 'https://slow.test/99/', '99'), -1);
  assert.equal(matcher.findSyncedIndex(chapters, 'https://slow.test/99/', undefined), -1);
  assert.equal(matcher.findSyncedIndex(undefined, 'https://slow.test/99/', '98'), -1);
});

test('a site the reader unlinked is not linked again by itself', () => {
  const link = (sourceId, seriesUrl) => ({ sourceId, seriesUrl, title: 'A' });
  const primary = link('gomanga', 'https://go.test/a');
  const wrong = link('upmanga', 'https://up.test/wrong');
  const right = link('upmanga', 'https://up.test/a');
  assert.deepEqual(matcher.combineLinks(primary, [wrong, right], []), [primary, wrong]);
  assert.deepEqual(matcher.combineLinks(primary, [wrong], [wrong.seriesUrl]), [primary]);
  assert.deepEqual(matcher.combineLinks(primary, [wrong, right], [wrong.seriesUrl]), [primary, right]);
  const saved = { seriesUrl: primary.seriesUrl, title: 'A', linkedSources: [primary, wrong] };
  assert.deepEqual(chapterPagesFor(saved, [], [wrong.seriesUrl]), [primary.seriesUrl]);
});

test('trimReadKeys never forgets how far a title was read', () => {
  const keys = ['b::3', 'b::2', 'b::1', 'a::9', 'a::8', 'a::10'];
  assert.deepEqual(trimReadKeys(keys, 10), keys);
  assert.deepEqual(trimReadKeys(keys, 2), ['b::3', 'b::2', 'a::10']);
});

test('Mgeko chapters skip disabled nav links, icon-only series links, and format Django dates', async () => {
  const chListHtml = `<body><ul class="chapter-list">
    <li><a href="/reader/en/kagura-bachi-chapter-143-eng-li/"><strong class="chapter-title">143-eng-li</strong><time datetime="Dec. 19, 2026, 5:50 a.m.">6 days</time></a></li>
    <li><a href="/reader/en/kagura-bachi-chapter-142-eng-li/"><strong class="chapter-title">142-eng-li</strong><time datetime="Dec. 6, 2026, 11:50 a.m.">2 weeks</time></a></li>
  </ul></body>`;
  const list = parseMgekoChaptersHtml(chListHtml);
  assert.deepEqual(list.map((c) => c.number), ['143', '142']);
  assert.equal(list[0].date, '2026-12-19');
  assert.equal(list[1].date, '2026-12-06');

  const url = 'https://www.mgeko.cc/reader/en/kagura-bachi-chapter-143-eng-li/';
  const html = `<body>
    <a href="/manga/kagura-bachi/" class="navChapter"><i class="fas fa-angle-double-left"></i></a>
    <a href="/manga/kagura-bachi/" title="Kagurabachi">Kagurabachi</a>
    <a class="prevchap" href="/reader/en/kagura-bachi-chapter-142-eng-li/"><span>Prev</span></a>
    <a class="nextchap isDisabled" href="#"><span>Next</span></a>
    <div id="chapter-reader">
      <img class="mgr-page" src="https://imgsrv5.com/sv2/comic/kagura-bachi/chapter-143/0.jpg" />
    </div>
  </body>`;
  const { result } = await withPages({ [url]: html }, () => gomanga.fetchChapter(url));
  assert.equal(result.seriesTitle, 'Kagurabachi');
  assert.equal(result.seriesUrl, 'https://www.mgeko.cc/manga/kagura-bachi/');
  assert.equal(result.prevUrl, 'https://www.mgeko.cc/reader/en/kagura-bachi-chapter-142-eng-li/');
  assert.equal(result.nextUrl, null);
  assert.deepEqual(result.images, ['https://imgsrv5.com/sv2/comic/kagura-bachi/chapter-143/0.jpg']);
});
