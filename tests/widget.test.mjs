import { readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { bookmarkLink, findLinkedBookmark, lastCheckedAt, widgetEntries, widgetLayout } = require(
  '../.tmp-test/bookmarkWidget.js'
);
const { checkBookmarksForUpdates } = require('../.tmp-test/bookmarkUpdates.js');

const NOW = new Date(2026, 11, 24, 15, 0).getTime();
const today = new Date(2026, 11, 24).getTime();
const DAY = 24 * 60 * 60 * 1000;
const bookmark = (title, extra = {}) => ({
  canonicalKey: title,
  seriesUrl: `https://x.test/${title}/?a=1&b=ไทย`,
  title,
  coverUrl: `https://x.test/${title}.jpg`,
  type: 'Manga',
  addedAt: 0,
  ...extra,
});
const count = ({ columns, rows }) => columns * rows;

test('widgetLayout shows more titles as the widget gets bigger', () => {
  assert.equal(count(widgetLayout(170, 190)), 1);
  assert.equal(count(widgetLayout(265, 190)), 2);
  assert.equal(count(widgetLayout(350, 190)), 3);
  assert.equal(count(widgetLayout(350, 400)), 6);
});

test('widgetLayout always fits inside the widget and never shows zero titles', () => {
  for (let width = 80; width <= 900; width += 35) {
    for (let height = 80; height <= 900; height += 35) {
      const l = widgetLayout(width, height);
      assert.ok(l.columns >= 1 && l.rows >= 1, `${width}x${height}`);
      assert.ok(l.coverWidth > 0 && l.coverHeight > 0, `${width}x${height}`);
      assert.ok(l.usedWidth <= width && l.usedHeight <= height, `${width}x${height}`);
    }
  }
});

test('widgetEntries lists the newest chapters first, with day and unread mark', () => {
  const list = [
    bookmark('old', { latestChapter: 'ตอนที่ 5', latestChapterAt: today - DAY }),
    bookmark('fresh', { latestChapter: 'ตอนที่ 77', latestChapterAt: today }),
    bookmark('unknown'),
  ];
  const entries = widgetEntries(list, new Set(['old::5', 'fresh::76']), 6, NOW);
  assert.deepEqual(
    entries.map((e) => [e.title, e.chapter, e.day, e.isNew]),
    [
      ['fresh', 'ตอนที่ 77', 'วันนี้', true],
      ['old', 'ตอนที่ 5', 'เมื่อวาน', false],
      ['unknown', '', '', false],
    ]
  );
  assert.equal(widgetEntries(list, new Set(), 1, NOW).length, 1);
});

test('widgetEntries marks a title as read only when its newest chapter was read', () => {
  const list = [
    bookmark('done', { latestChapter: 'ตอนที่ 5' }),
    bookmark('behind', { latestChapter: 'ตอนที่ 5' }),
    bookmark('no chapter known'),
    bookmark('no number', { latestChapter: 'จบแล้ว' }),
  ];
  const read = new Set(['done::5', 'behind::4', 'no chapter known::3']);
  assert.deepEqual(
    widgetEntries(list, read, 6, NOW).filter((e) => e.isRead).map((e) => e.title),
    ['done']
  );
});

test('a widget link opens only a title that is bookmarked', () => {
  const list = [bookmark('a'), bookmark('b')];
  assert.equal(findLinkedBookmark(bookmarkLink(list[1].seriesUrl), list), list[1]);
  assert.equal(findLinkedBookmark(bookmarkLink('https://evil.test/'), list), undefined);
  assert.equal(findLinkedBookmark('dudmanga://bookmark?url=%E0%A4%A', list), undefined);
  assert.equal(findLinkedBookmark('https://x.test/a', list), undefined);
});

test('lastCheckedAt is the most recent check of any bookmark', () => {
  assert.equal(lastCheckedAt([bookmark('a', { checkedAt: 5 }), bookmark('b', { checkedAt: 9 })]), 9);
  assert.equal(lastCheckedAt([bookmark('a')]), undefined);
});

test('a check with a time limit starts with the longest unchecked and keeps what it learned', async () => {
  const list = [
    bookmark('recent', { checkedAt: NOW - 2 * DAY }),
    bookmark('never'),
    bookmark('stale', { checkedAt: NOW - 9 * DAY }),
    bookmark('middle', { checkedAt: NOW - 5 * DAY }),
  ];
  const asked = [];
  const updates = await checkBookmarksForUpdates(
    list,
    (b) => {
      asked.push(b.title);
      return b.title === 'never'
        ? Promise.resolve([{ number: '3', title: 'ตอนที่ 3', url: 'u', date: '' }])
        : new Promise(() => {}); // a site that never answers
    },
    { now: NOW, stopAfterMs: 50 }
  );
  assert.deepEqual(asked.slice(0, 3), ['never', 'stale', 'middle']);
  assert.deepEqual([...updates.keys()], [list[1].seriesUrl]);
});

test('platform files share an extension with their fallback, or Metro picks the fallback on Android', () => {
  const dir = new URL('../src/widget/', import.meta.url);
  const files = readdirSync(dir);
  const androidFiles = files.filter((name) => name.includes('.android.'));
  assert.ok(androidFiles.length > 0);
  for (const name of androidFiles) {
    assert.ok(files.includes(name.replace('.android.', '.')), `${name} needs a fallback with the same extension`);
  }
});
