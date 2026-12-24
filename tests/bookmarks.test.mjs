import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const {
  chapterPagesFor,
  checkBookmarksForUpdates,
  findLatestChapter,
  formatDay,
  hasUnreadChapter,
  highestReadBySeries,
  isCaughtUp,
  markReadCards,
  parseChapterDate,
  sortBookmarks,
} = require('../.tmp-test/bookmarkUpdates.js');

const day = (y, m, d) => new Date(y, m - 1, d).getTime();
const ch = (number, date) => ({ number, title: `ตอนที่ ${number}`, url: `https://x.test/${number}`, date });
const bookmark = (title, extra = {}) => ({
  seriesUrl: `https://x.test/${title}`,
  title,
  coverUrl: '',
  type: 'Manga',
  addedAt: 0,
  ...extra,
});
const { parseBlackcatCardList } = require('../.tmp-test/blackcat.js');
const { mergeSeriesCardsAcrossSources } = require('../.tmp-test/seriesMatcher.js');
const order = (list) => list.map((b) => b.title);

test('parseChapterDate reads the date formats the sites use', () => {
  assert.equal(parseChapterDate('ธันวาคม 23, 2026'), day(2026, 12, 23));
  assert.equal(parseChapterDate('พฤษภาคม 7, 2025'), day(2025, 5, 7));
  assert.equal(parseChapterDate('2026-12-23'), day(2026, 12, 23));
  assert.equal(parseChapterDate(''), undefined);
  assert.equal(parseChapterDate('เร็ว ๆ นี้'), undefined);
});

test('parseChapterDate reads relative dates and day-first dates', () => {
  const now = new Date(2026, 11, 24, 14, 30).getTime();
  assert.equal(parseChapterDate('วันนี้', now), day(2026, 12, 24));
  assert.equal(parseChapterDate('เมื่อวาน', now), day(2026, 12, 23));
  assert.equal(parseChapterDate('16 วินาที ago', now), day(2026, 12, 24));
  assert.equal(parseChapterDate('7 นาที ago', now), day(2026, 12, 24));
  assert.equal(parseChapterDate('20 ชั่วโมง ago', now), day(2026, 12, 23));
  assert.equal(parseChapterDate('3 วัน', now), day(2026, 12, 21));
  assert.equal(parseChapterDate('2 สัปดาห์', now), day(2026, 12, 10));
  assert.equal(parseChapterDate('16/12/2026', now), day(2026, 12, 16));
  assert.equal(parseChapterDate('09/12/2026', now), day(2026, 12, 9));
});

test('findLatestChapter dates the newest chapter, not an old one a slower site just added', () => {
  const chapters = [ch('302', '2026-12-01'), ch('302', '2026-12-05'), ch('228', '2026-12-24')];
  assert.deepEqual(findLatestChapter(chapters), {
    latestChapter: 'ตอนที่ 302',
    latestChapterAt: day(2026, 12, 1),
  });
});

test('findLatestChapter works for sites that list the oldest chapter first', () => {
  const expected = { latestChapter: 'ตอนที่ 200', latestChapterAt: day(2026, 12, 23) };
  const oldestFirst = [ch('1', 'กุมภาพันธ์ 9, 2025'), ch('200', 'ธันวาคม 23, 2026')];
  assert.deepEqual(findLatestChapter(oldestFirst), expected);
  assert.deepEqual(findLatestChapter([...oldestFirst].reverse()), expected);
  assert.deepEqual(findLatestChapter([]), {});
});

test('sortBookmarks puts the newest chapter first and unchecked titles last', () => {
  const list = [
    bookmark('unchecked', { addedAt: 9 }),
    bookmark('old', { latestChapterAt: day(2026, 1, 1), addedAt: 3 }),
    bookmark('new', { latestChapterAt: day(2026, 12, 23), addedAt: 1 }),
    bookmark('new, saved later', { latestChapterAt: day(2026, 12, 23), addedAt: 2 }),
  ];
  assert.deepEqual(order(sortBookmarks(list, 'updated')), ['new, saved later', 'new', 'old', 'unchecked']);
  assert.deepEqual(order(sortBookmarks(list, 'added')), ['unchecked', 'old', 'new, saved later', 'new']);
  assert.equal(list[0].title, 'unchecked');
});

test('checkBookmarksForUpdates skips recent checks, survives failures and limits parallel loads', async () => {
  const now = day(2026, 12, 24);
  let running = 0;
  let peak = 0;
  const asked = [];
  const load = async ({ seriesUrl: url }) => {
    asked.push(url);
    peak = Math.max(peak, ++running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    if (url.endsWith('down')) throw new Error('HTTP 503');
    return [ch('5', '2026-12-23')];
  };
  const list = [
    ...['a', 'b', 'c', 'd', 'down'].map((t) => bookmark(t)),
    bookmark('fresh', { checkedAt: now - 60_000 }),
  ];
  const updates = await checkBookmarksForUpdates(list, load, { now });
  assert.equal(peak, 3);
  assert.equal(asked.includes('https://x.test/fresh'), false);
  assert.deepEqual([...updates.keys()].sort(), ['a', 'b', 'c', 'd'].map((t) => `https://x.test/${t}`));
  assert.deepEqual(updates.get('https://x.test/a'), {
    latestChapter: 'ตอนที่ 5',
    latestChapterAt: day(2026, 12, 23),
    checkedAt: now,
  });
  const forced = await checkBookmarksForUpdates(list, load, { now, force: true });
  assert.equal(forced.has('https://x.test/fresh'), true);
});

test('a check that misses the newest site never moves a bookmark back in time', async () => {
  const now = day(2026, 12, 24);
  const known = { latestChapter: 'ตอนที่ 302', latestChapterAt: day(2026, 12, 24) };
  const list = [bookmark('a', known)];
  const older = await checkBookmarksForUpdates(list, async () => [ch('298', '2026-11-27')], { now });
  assert.deepEqual(older.get(list[0].seriesUrl), { checkedAt: now });
  const newer = await checkBookmarksForUpdates(list, async () => [ch('303', '2026-12-25')], { now });
  assert.equal(newer.get(list[0].seriesUrl).latestChapter, 'ตอนที่ 303');
});

test('a rounded date such as "1 สัปดาห์" does not move a chapter that was already dated', async () => {
  const now = day(2026, 12, 24);
  const list = [bookmark('a', { latestChapter: 'ตอนที่ 5', latestChapterAt: day(2026, 12, 11) })];
  const updates = await checkBookmarksForUpdates(list, async () => [ch('5', '1 สัปดาห์')], { now });
  assert.deepEqual(updates.get(list[0].seriesUrl), { checkedAt: now });
});

test('a new chapter without a date counts from the moment the app found it', async () => {
  const now = new Date(2026, 11, 24, 14, 30).getTime();
  const list = [
    bookmark('known', { latestChapter: 'ตอนที่ 5', latestChapterAt: day(2026, 12, 1) }),
    bookmark('never checked'),
  ];
  const updates = await checkBookmarksForUpdates(list, async () => [ch('6', '')], { now });
  assert.deepEqual(updates.get(list[0].seriesUrl), {
    latestChapter: 'ตอนที่ 6',
    latestChapterAt: day(2026, 12, 24),
    checkedAt: now,
  });
  assert.deepEqual(updates.get(list[1].seriesUrl), { latestChapter: 'ตอนที่ 6', checkedAt: now });
});

test('hasUnreadChapter compares the newest chapter with the furthest one read', () => {
  const read = highestReadBySeries(new Set(['a::9', 'a::10', 'a::2', 'b: side story::3.5']));
  const item = (canonicalKey, latestChapter) => bookmark('x', { canonicalKey, latestChapter });
  assert.equal(hasUnreadChapter(item('a', 'ตอนที่ 11'), read), true);
  assert.equal(hasUnreadChapter(item('a', 'ตอนที่ 10'), read), false);
  assert.equal(hasUnreadChapter(item('A', 'ตอนที่ 10'), read), false);
  assert.equal(hasUnreadChapter(item('b: side story', 'ตอนที่ 3.5'), read), false);
  assert.equal(hasUnreadChapter(item('never opened', 'ตอนที่ 1'), read), true);
  assert.equal(hasUnreadChapter(item('a', undefined), read), false);
});

test('isCaughtUp needs a known newest chapter that was read', () => {
  const read = highestReadBySeries(new Set(['a::10']));
  const item = (canonicalKey, latestChapter) => bookmark('x', { canonicalKey, latestChapter });
  assert.equal(isCaughtUp(item('a', 'ตอนที่ 10'), read), true);
  assert.equal(isCaughtUp(item('a', 'ตอนที่ 11'), read), false);
  assert.equal(isCaughtUp(item('never opened', 'ตอนที่ 1'), read), false);
  assert.equal(isCaughtUp(item('a', undefined), read), false);
  assert.equal(isCaughtUp(item('never opened', 'จบแล้ว'), read), false);
});

test('markReadCards marks cards whose newest shown chapter was read and keeps the others', () => {
  const card = (title, chapterLabel, extra = {}) => ({ id: title, title, chapterLabel, ...extra });
  const read = highestReadBySeries(new Set(['solo leveling::77', 'merged key::5']));
  const cards = [
    card('Solo Leveling', 'ตอนที่ 77'),
    card('Solo Leveling', 'ตอนที่ 78'),
    card('Some Title', 'ตอนที่ 5', { canonicalKey: 'merged key' }),
    card('Never Opened', 'ตอนที่ 1'),
    card('Solo Leveling', ''),
  ];
  const marked = markReadCards(cards, read);
  assert.deepEqual(marked.map((c) => Boolean(c.isRead)), [true, false, true, false, false]);
  // Cards that stay the same object are not drawn again.
  assert.equal(marked[1], cards[1]);
  assert.equal(markReadCards(cards, new Map()), cards);
});

const blackcatCard = (title, count) => `<article class="manga-card group">
  <a href="https://mangablackcat.com/manga/rogue"><figure>
    <img src="https://mangablackcat.com/storage/1.webp" alt="${title}" />
    <span class="absolute"> ${count} ตอน </span></figure>
    <h3 class="text-sm"> <span class="bg-info">UP</span> ${title} </h3></a></article>`;

test('BlackCat cards leave out the UP badge and do not pass a chapter count off as a number', () => {
  const [card] = parseBlackcatCardList(blackcatCard('Rogue First Prince', 68), 1).items;
  assert.equal(card.title, 'Rogue First Prince');
  assert.equal(card.chapterLabel, '68 ตอน');
});

test('a merged card is read once the newest chapter any site numbers is read', () => {
  const site = (sourceId, chapterLabel) => ({
    id: sourceId, sourceId, title: 'Rogue First Prince', url: `https://${sourceId}.test`,
    coverUrl: '', type: '', chapterLabel, isChapterLink: false,
  });
  const counted = parseBlackcatCardList(blackcatCard('Rogue First Prince', 68), 1).items;
  const read = highestReadBySeries(new Set(['rogue first prince::67']));
  for (const cards of [[...counted, site('gomanga', 'ตอนที่ 67')], [site('gomanga', 'ตอนที่ 67'), ...counted]]) {
    const [merged] = markReadCards(mergeSeriesCardsAcrossSources(cards), read);
    assert.equal(merged.chapterLabel, 'ตอนที่ 67');
    assert.equal(merged.isRead, true);
  }
});

test('markReadCards uses the chapter count of a title that only BlackCat has', () => {
  const cards = parseBlackcatCardList(blackcatCard('Rogue First Prince', 68), 1).items;
  const readTo = (n) => highestReadBySeries(new Set([`rogue first prince::${n}`]));
  assert.equal(markReadCards(cards, readTo(68))[0].isRead, true);
  assert.equal(Boolean(markReadCards(cards, readTo(67))[0].isRead), false);
});

test('reading under the name another linked site uses counts too', () => {
  const linkedSources = [
    { sourceId: 'gomanga', seriesUrl: 'https://a.test', title: 'The Long Title' },
    { sourceId: 'upmanga', seriesUrl: 'https://b.test', title: 'The Long Title of Everything' },
  ];
  const read = highestReadBySeries(new Set(['the long title of everything::9']));
  const card = { id: 'x', title: 'The Long Title', canonicalKey: 'the long title', chapterLabel: 'ตอนที่ 9', linkedSources };
  assert.equal(markReadCards([card], read)[0].isRead, true);
  const saved = bookmark('The Long Title', { canonicalKey: 'the long title', latestChapter: 'ตอนที่ 9', linkedSources });
  assert.equal(isCaughtUp(saved, read), true);
  assert.equal(hasUnreadChapter(saved, read), false);
});

test('chapterPagesFor lists every linked site once', () => {
  const link = (sourceId, seriesUrl) => ({ sourceId, seriesUrl, title: '' });
  const item = bookmark('a', { linkedSources: [link('gomanga', 'https://go.test/a')] });
  assert.deepEqual(
    chapterPagesFor(item, [link('gomanga', 'https://go.test/a'), link('sodsai', 'https://sod.test/a')]),
    ['https://x.test/a', 'https://go.test/a', 'https://sod.test/a']
  );
});

test('formatDay describes how long ago a chapter came out', () => {
  const now = new Date(2026, 11, 24, 1, 0).getTime();
  assert.equal(formatDay(day(2026, 12, 24), now), 'วันนี้');
  assert.equal(formatDay(day(2026, 12, 23), now), 'เมื่อวาน');
  assert.equal(formatDay(day(2026, 12, 14), now), '10 วันก่อน');
  assert.equal(formatDay(day(2026, 10, 1), now), '2 เดือนก่อน');
  assert.equal(formatDay(day(2024, 10, 1), now), '2 ปีก่อน');
});
