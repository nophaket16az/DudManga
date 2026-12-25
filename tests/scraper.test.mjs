import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const parser = require('../.tmp-test/parser.js');
const matcher = require('../.tmp-test/seriesMatcher.js');
const gomanga = require('../.tmp-test/gomanga.js');
const manga168 = require('../.tmp-test/manga168.js');
const sources = require('../.tmp-test/sources.js');
const updaterParser = require('../.tmp-test/updaterParser.js');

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

test('seriesMatcher merges real screenshot duplicate pairs and rejects spin-offs', () => {
  // Screenshot pair 1: possessive `’s` vs no possessive
  const p1A = '100 Million Years Later The Ultimate Weapon Return อาวุธสุดท้าย ตื่นขึ้นมาไร้เทียมทานหลังผ่านไป 100 ล้านปี';
  const p1B = '100 Million Years Later: The Ultimate Weapon’s Return อาวุธสุดท้าย ตื่นขึ้นมาไร้เทียมทานหลังผ่านไป 100 ล้านปี';
  assert.equal(matcher.isSameSeries(p1A, p1B), true);

  // Screenshot pair 2: long subtitle vs short English + Thai subtitle
  const p2A = 'I am the strongest awakeners, recognized by all of the world‘s cheat masters';
  const p2B = 'I Am the Strongest Awakeners ฮันเตอร์สกิลโกง';
  assert.equal(matcher.isSameSeries(p2A, p2B), true);

  // Card merge check
  const merged = matcher.mergeSeriesCardsAcrossSources([
    { id: '1', sourceId: 'gomanga', title: p1A, url: 'https://go/1', coverUrl: 'https://go/c1.jpg', type: 'Manga', chapterLabel: 'ตอนที่ 31', isChapterLink: false },
    { id: '2', sourceId: 'darkmanga', title: p1B, url: 'https://dark/1', coverUrl: 'https://dark/c1.jpg', type: 'Manga', chapterLabel: 'ตอนที่ 11', isChapterLink: false },
    { id: '3', sourceId: 'gomanga', title: p2A, url: 'https://go/2', coverUrl: 'https://go/c2.jpg', type: 'Manga', chapterLabel: 'ตอนที่ 95', isChapterLink: false },
    { id: '4', sourceId: 'darkmanga', title: p2B, url: 'https://dark/2', coverUrl: 'https://dark/c2.jpg', type: 'Manga', chapterLabel: 'ตอนที่ 87', isChapterLink: false },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].linkedSources.length, 2);
  assert.equal(merged[0].chapterLabel, 'ตอนที่ 31');
  assert.equal(merged[1].linkedSources.length, 2);
  assert.equal(merged[1].chapterLabel, 'ตอนที่ 95');

  // Negative spin-off/sequel checks
  assert.equal(matcher.isSameSeries('Blue Lock', 'Blue Lock Episode Nagi'), false);
  assert.equal(matcher.isSameSeries('Solo Leveling', 'Solo Leveling Ragnarok'), false);
});

test('updaterParser handles both version.json and GitHub Releases API', () => {
  const direct = updaterParser.parseUpdateManifest(
    { versionCode: 6, versionName: '1.2.1', apkUrl: 'http://192.168.1.5:8787/DudManga.apk', changelog: 'Fix bug' },
    5,
    '1.2.0'
  );
  assert.equal(direct.isNewer, true);
  assert.equal(direct.versionName, '1.2.1');
  assert.equal(direct.apkUrl, 'http://192.168.1.5:8787/DudManga.apk');

  const gh = updaterParser.parseUpdateManifest(
    {
      tag_name: 'v1.3.0',
      body: 'Release notes',
      assets: [{ name: 'DudManga.apk', browser_download_url: 'https://github.com/u/r/releases/download/v1.3.0/DudManga.apk' }],
    },
    5,
    '1.2.0'
  );
  assert.equal(gh.isNewer, true);
  assert.equal(gh.versionName, '1.3.0');
  assert.match(gh.apkUrl, /DudManga\.apk$/);

  const same = updaterParser.parseUpdateManifest(
    { versionCode: 5, versionName: '1.2.0', apkUrl: 'http://x/a.apk' },
    5,
    '1.2.0'
  );
  assert.equal(same.isNewer, false);
});

test('the release page stands in for the GitHub API when its rate limit is used up', () => {
  const api = 'https://api.github.com/repos/nophaket16az/DudManga/releases/latest';
  const page = 'https://github.com/nophaket16az/DudManga/releases';
  assert.equal(updaterParser.releasePageForApi(api), `${page}/latest`);
  assert.equal(updaterParser.releasePageForApi('http://192.168.1.5:8787/version.json'), null);

  const manifest = updaterParser.manifestFromReleasePage(`${page}/tag/v1.2.4`);
  const info = updaterParser.parseUpdateManifest(manifest, 7, '1.2.2');
  assert.equal(info.isNewer, true);
  assert.equal(info.versionName, '1.2.4');
  assert.equal(info.apkUrl, `${page}/download/v1.2.4/DudManga.apk`);
  // Without a release GitHub stays on the list instead of redirecting to a tag.
  assert.equal(updaterParser.manifestFromReleasePage(page), null);
});

test('mergeChaptersAcrossSources merges mirrors by normalized chapter number descending', () => {
  const mkDetail = (sourceId, nums) => ({
    sourceId,
    seriesUrl: `https://${sourceId}.example/s/`,
    title: 'Demo',
    altTitles: '',
    coverUrl: '',
    synopsis: '',
    status: '',
    type: 'Manga',
    released: '',
    author: '',
    artist: '',
    genres: [],
    info: {},
    chapters: nums.map((n) => ({
      number: String(n),
      title: `ตอนที่ ${n}`,
      url: `https://${sourceId}.example/ch-${n}/`,
      date: '',
    })),
  });

  const merged = matcher.mergeChaptersAcrossSources([
    { sourceId: 'darkmanga', seriesUrl: 'https://darkmanga.example/s/', detail: mkDetail('darkmanga', [198, 197]) },
    { sourceId: 'upmanga', seriesUrl: 'https://upmanga.example/s/', detail: mkDetail('upmanga', [200, 199, 198]) },
  ]);

  assert.equal(merged.length, 4);
  assert.equal(merged[0].key, '200');
  assert.equal(merged[2].key, '198');
  assert.equal(merged[2].mirrors.length, 2);
});

test('parseCardList reads the type from the class when the label is empty (Sodsai)', () => {
  const card = (label) =>
    `<div class="bs"><div class="bsx"><a href="https://www.xn--l3c0azab5a2gta.com/manga/a/" title="A">
      <div class="limit">${label}<img src="https://x.test/a.jpg"/></div><div class="tt">A</div></a></div></div>`;
  const typeOf = (label) => parser.parseCardList(card(label), 'catalog', 1, 'sodsai').items[0].type;
  assert.equal(typeOf('<span class="type Manhwa"></span>'), 'Manhwa');
  assert.equal(typeOf('<span class="type "></span>'), '');
  assert.equal(typeOf('<span class="typename Manga">Manga</span>'), 'Manga');
});

test('decodeManga168Images handles plain data, XOR payload, and malformed input', () => {
  const sampleUrls = [
    'https://server1.webtoon168.com/img-api/page1.webp',
    'https://server1.webtoon168.com/img-api/page2.webp',
  ];
  assert.deepEqual(manga168.decodeManga168Images({ data: sampleUrls }, '560156', '143'), sampleUrls);

  const key = 'mf7:560156:143';
  const raw = Buffer.from(JSON.stringify(sampleUrls), 'utf8');
  const encoded = Buffer.alloc(raw.length);
  for (let i = 0; i < raw.length; i++) {
    encoded[i] = raw[i] ^ key.charCodeAt(i % key.length);
  }
  assert.deepEqual(
    manga168.decodeManga168Images({ p: encoded.toString('base64') }, 560156, '143.0'),
    sampleUrls
  );

  assert.deepEqual(manga168.decodeManga168Images({ p: '!!!not-valid-base64!!!' }, 560156, '143'), []);
});

test('live: sodsai catalog, search, detail, and chapter parsing', async () => {
  const catalog = await gomanga.fetchSourceCatalog('sodsai', 1, true);
  assert.ok(catalog.items.length >= 15, `expected >=15 sodsai items, got ${catalog.items.length}`);
  assert.equal(catalog.hasNextPage, true);

  const search = await gomanga.searchSource('sodsai', 'Kagurabachi', true);
  assert.ok(search.length >= 1, 'expected sodsai Kagurabachi search result');

  const detail = await gomanga.fetchMangaDetail(catalog.items[0].url);
  assert.ok(detail.chapters.length >= 1, 'expected sodsai detail chapters >= 1');

  const chapter = await gomanga.fetchChapter(detail.chapters[0].url);
  assert.ok(chapter.images.length >= 1, 'expected sodsai chapter images >= 1');
});

test('live: manga168 catalog, search, detail, chapter, and image referer', async () => {
  const catalog = await gomanga.fetchSourceCatalog('manga168', 1, true);
  assert.ok(catalog.items.length >= 15, `expected >=15 manga168 items, got ${catalog.items.length}`);
  assert.equal(catalog.hasNextPage, true);
  assert.ok(
    catalog.items.every((i) => i.type === 'Manga'),
    'expected every manga168 manga-only catalog item to have type Manga'
  );

  const search = await gomanga.searchSource('manga168', 'Kagurabachi', true);
  assert.ok(
    search.some((i) => i.url.includes('/manga/kagurabachi')),
    'expected manga168 Kagurabachi search result'
  );

  const detail = await gomanga.fetchMangaDetail('https://manga168x.com/manga/kagurabachi');
  assert.ok(detail.chapters.length >= 50, `expected >=50 chapters, got ${detail.chapters.length}`);

  const chapter = await gomanga.fetchChapter(detail.chapters[0].url);
  assert.ok(chapter.images.length >= 1, 'expected manga168 chapter images >= 1');
  assert.ok(chapter.seriesUrl, 'expected manga168 chapter seriesUrl');
  assert.ok(chapter.prevUrl, 'expected manga168 latest chapter to have prevUrl');

  const imgRes = await fetch(chapter.images[0], {
    headers: { Referer: 'https://manga168x.com/', 'User-Agent': gomanga.USER_AGENT },
  });
  assert.equal(imgRes.status, 200, `expected image HTTP 200, got ${imgRes.status}`);
  assert.match(imgRes.headers.get('content-type') ?? '', /^image\//i);
});

test('live: blackcat catalog, search, detail (>20 chapters), chapter, and image', async () => {
  const catalog = await gomanga.fetchSourceCatalog('blackcat', 1, true);
  assert.ok(catalog.items.length >= 15, `expected >=15 blackcat items, got ${catalog.items.length}`);
  assert.equal(catalog.hasNextPage, true);

  const search = await gomanga.searchSource('blackcat', 'Kagurabachi', true);
  assert.ok(
    search.some((i) => i.url.includes('/manga/kagurabachi')),
    'expected blackcat Kagurabachi search result'
  );

  const detail = await gomanga.fetchMangaDetail('https://mangablackcat.com/manga/kagurabachi');
  assert.ok(detail.chapters.length >= 50, `expected >=50 blackcat chapters, got ${detail.chapters.length}`);
  assert.match(detail.chapters[0].date, /^\d{4}-\d{2}-\d{2}$/);

  const chapter = await gomanga.fetchChapter(detail.chapters[0].url);
  assert.ok(chapter.images.length >= 1, 'expected blackcat chapter images >= 1');
  assert.ok(chapter.seriesUrl, 'expected blackcat seriesUrl');
  assert.ok(chapter.prevUrl, 'expected blackcat latest chapter to have prevUrl');

  const imgRes = await fetch(chapter.images[0], {
    headers: { Referer: 'https://mangablackcat.com/', 'User-Agent': gomanga.USER_AGENT },
  });
  assert.equal(imgRes.status, 200, `expected blackcat image HTTP 200, got ${imgRes.status}`);
  assert.match(imgRes.headers.get('content-type') ?? '', /^image\//i);
});

test('live: bullymanga catalog, search, detail, chapter, and image', async () => {
  const catalog = await gomanga.fetchSourceCatalog('bullymanga', 1, true);
  assert.ok(catalog.items.length >= 15, `expected >=15 bullymanga items, got ${catalog.items.length}`);
  assert.equal(catalog.hasNextPage, true);

  const search = await gomanga.searchSource('bullymanga', 'Chainsaw', true);
  assert.ok(
    search.some((i) => i.url.includes('/chainsaw-man')),
    'expected bullymanga Chainsaw Man search result'
  );

  const detail = await gomanga.fetchMangaDetail('https://bully-manga.com/chainsaw-man');
  assert.ok(detail.title.toLowerCase().includes('chainsaw'), `unexpected title: ${detail.title}`);
  assert.ok(detail.chapters.length >= 50, `expected >=50 bullymanga chapters, got ${detail.chapters.length}`);

  const chapter = await gomanga.fetchChapter(detail.chapters[0].url);
  assert.ok(chapter.images.length >= 1, 'expected bullymanga chapter images >= 1');
  assert.ok(chapter.seriesUrl, 'expected bullymanga seriesUrl');
  assert.ok(chapter.prevUrl, 'expected bullymanga latest chapter to have prevUrl');

  const imgRes = await fetch(chapter.images[0], {
    headers: { Referer: 'https://bully-manga.com/', 'User-Agent': gomanga.USER_AGENT },
  });
  assert.equal(imgRes.status, 200, `expected bullymanga image HTTP 200, got ${imgRes.status}`);
  assert.match(imgRes.headers.get('content-type') ?? '', /^image\//i);
});

test('live: nanomanga catalog, search, detail, chapter, and image', async () => {
  const catalog = await gomanga.fetchSourceCatalog('nanomanga', 1, true);
  assert.ok(catalog.items.length >= 10, `expected >=10 nanomanga items, got ${catalog.items.length}`);
  assert.equal(catalog.hasNextPage, true);

  const search = await gomanga.searchSource('nanomanga', 'Blue Lock', true);
  assert.ok(
    search.some((i) => i.url.includes('/manga/blue-lock')),
    'expected nanomanga Blue Lock search result'
  );

  const detail = await gomanga.fetchMangaDetail('https://nano-manga.com/manga/blue-lock/');
  assert.ok(detail.chapters.length >= 50, `expected >=50 nanomanga chapters, got ${detail.chapters.length}`);

  const chapter = await gomanga.fetchChapter(detail.chapters[0].url);
  assert.ok(chapter.images.length >= 1, 'expected nanomanga chapter images >= 1');
  assert.ok(chapter.seriesUrl, 'expected nanomanga seriesUrl');

  const imgRes = await fetch(chapter.images[0], {
    headers: { Referer: 'https://nano-manga.com/', 'User-Agent': gomanga.USER_AGENT },
  });
  assert.equal(imgRes.status, 200, `expected nanomanga image HTTP 200, got ${imgRes.status}`);
  assert.match(imgRes.headers.get('content-type') ?? '', /^image\//i);
});

test('live: mgeko catalog, search, detail, chapter, and image', async () => {
  const catalog = await gomanga.fetchSourceCatalog('mgeko', 1, true);
  assert.ok(catalog.items.length >= 15, `expected >=15 mgeko items, got ${catalog.items.length}`);
  assert.equal(catalog.hasNextPage, true);

  const search = await gomanga.searchSource('mgeko', 'Kagurabachi', true);
  assert.ok(
    search.some((i) => i.url.includes('/manga/kagura-bachi')),
    'expected mgeko Kagurabachi search result'
  );

  const detail = await gomanga.fetchMangaDetail('https://www.mgeko.cc/manga/kagura-bachi/');
  assert.ok(detail.chapters.length >= 50, `expected >=50 mgeko chapters, got ${detail.chapters.length}`);
  assert.match(detail.chapters[0].date, /^\d{4}-\d{2}-\d{2}$/);

  const chapter = await gomanga.fetchChapter(detail.chapters[0].url);
  assert.ok(chapter.images.length >= 1, 'expected mgeko chapter images >= 1');
  assert.ok(chapter.seriesUrl, 'expected mgeko seriesUrl');
  assert.ok(
    chapter.seriesTitle.toLowerCase().includes('kagurabachi'),
    `unexpected mgeko seriesTitle: ${chapter.seriesTitle}`
  );
  assert.ok(chapter.prevUrl, 'expected mgeko latest chapter to have prevUrl');

  const imgRes = await fetch(chapter.images[0], {
    headers: { Referer: 'https://www.mgeko.cc/', 'User-Agent': gomanga.USER_AGENT },
  });
  assert.equal(imgRes.status, 200, `expected mgeko image HTTP 200, got ${imgRes.status}`);
  assert.match(imgRes.headers.get('content-type') ?? '', /^image\//i);
});

test('live: 11-source catalog merges screenshot duplicates and syncs Kagurabachi', async () => {
  const catalog = await gomanga.fetchAggregatedCatalog(sources.SOURCES.map((s) => s.id), 1, true);
  assert.ok(catalog.items.length >= 20, `expected >=20 aggregated items, got ${catalog.items.length}`);

  const weapons = catalog.items.filter((i) => /100\s+Million\s+Years\s+Later/i.test(i.title));
  assert.ok(weapons.length <= 1, `expected 100 Million Years Later to merge into <=1 card, got ${weapons.length}`);

  const awakeners = catalog.items.filter((i) => /Strongest\s+Awakeners/i.test(i.title));
  assert.ok(awakeners.length <= 1, `expected Strongest Awakeners to merge into <=1 card, got ${awakeners.length}`);

  const search = await gomanga.searchAllSources('Kagurabachi', 'all', true);
  assert.ok(search.length >= 1, 'expected Kagurabachi search result');
  const kagura = search.find((item) => item.title.toLowerCase().includes('kagurabachi')) ?? search[0];
  assert.ok((kagura.linkedSources?.length ?? 0) >= 3, 'expected Kagurabachi to link >=3 sources');
});
