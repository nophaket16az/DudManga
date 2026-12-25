import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { SOURCES, homeSourceFor, readMergedSources, readSyncAll, syncSourcesFrom, visibleSourcesFrom } = require('../.tmp-test/sources.js');
const { visibleLinks } = require('../.tmp-test/seriesMatcher.js');
const { chapterPagesFor } = require('../.tmp-test/bookmarkUpdates.js');
const { getCategoryById, sourcesForCategory } = require('../.tmp-test/categories.js');
const { fetchCategoryCatalog, findLinkedSourcesForSeries, searchAllSources } = require('../.tmp-test/gomanga.js');

const all = SOURCES.map((s) => s.id);
const link = (sourceId, slug = 'a') => ({ sourceId, seriesUrl: `https://${sourceId}.test/${slug}`, title: 'A' });

/** Runs `action` without the internet and returns the hosts it tried to reach. */
async function hostsContacted(action) {
  const realFetch = globalThis.fetch;
  const hosts = new Set();
  globalThis.fetch = async (url) => {
    hosts.add(new URL(String(url)).host);
    throw new Error('offline');
  };
  try {
    await action().catch(() => {});
  } finally {
    globalThis.fetch = realFetch;
  }
  return [...hosts].sort();
}

test('every site is shown until some are hidden, and a site added later is shown too', () => {
  assert.deepEqual(visibleSourcesFrom(null), all);
  assert.deepEqual(visibleSourcesFrom('broken'), all);
  assert.deepEqual(visibleSourcesFrom(['gomanga', 'closed-site']), all.slice(1));
});

test('hiding every site shows them all again instead of an empty app', () => {
  assert.deepEqual(visibleSourcesFrom(all), all);
});

test('the combined list never contains a hidden site', () => {
  const visible = ['gomanga', 'upmanga', 'sodsai'];
  assert.deepEqual(readMergedSources(['gomanga', 'darkmanga', 'sodsai'], visible), ['gomanga', 'sodsai']);
  assert.deepEqual(readMergedSources(['gomanga', 'darkmanga'], visible), visible);
  assert.deepEqual(readMergedSources(null, visible), visible);
});

test('the home page leaves a site that has been hidden', () => {
  assert.equal(homeSourceFor('darkmanga', all), 'darkmanga');
  assert.equal(homeSourceFor('darkmanga', ['upmanga', 'sodsai']), 'upmanga');
  assert.equal(homeSourceFor('all', ['upmanga', 'sodsai']), 'all');
  assert.equal(homeSourceFor('all', ['upmanga']), 'upmanga');
  assert.equal(homeSourceFor('', all), all[0]);
});

test('a title keeps its own site even when that site is hidden', () => {
  const links = [link('gomanga'), link('darkmanga'), link('sodsai')];
  assert.deepEqual(visibleLinks(links, ['sodsai'], 'gomanga').map((l) => l.sourceId), ['gomanga', 'sodsai']);
  assert.deepEqual(visibleLinks(links, all, 'gomanga'), links);
});

test('bookmark checks skip hidden sites but always look at the page that was bookmarked', () => {
  const bookmark = { title: 'A', seriesUrl: link('gomanga').seriesUrl, coverUrl: '', addedAt: 1, linkedSources: [link('gomanga'), link('darkmanga')] };
  assert.deepEqual(chapterPagesFor(bookmark, [link('sodsai')], [], ['sodsai']), [
    link('gomanga').seriesUrl,
    link('sodsai').seriesUrl,
  ]);
});

test('a title takes chapters from every site, or only from the chosen ones when syncing is off', () => {
  const visible = ['gomanga', 'sodsai'];
  assert.deepEqual(syncSourcesFrom(visible, true, ['sodsai']), all);
  assert.deepEqual(syncSourcesFrom(visible, false, ['sodsai']), ['sodsai']);
});

test('without syncing, a title opened where no site was chosen uses the visible sites', () => {
  assert.deepEqual(syncSourcesFrom(['gomanga', 'sodsai'], false), ['gomanga', 'sodsai']);
});

test('syncing with every site is on until it is switched off', () => {
  assert.equal(readSyncAll(null), true);
  assert.equal(readSyncAll('broken'), true);
  assert.equal(readSyncAll(false), false);
});

test('categories only offer visible sites', () => {
  assert.deepEqual(sourcesForCategory(getCategoryById('system'), ['darkmanga', 'upmanga']), ['upmanga']);
});

test('searching, linking and browsing contact only the given sites', async () => {
  const two = ['darkmanga', 'upmanga'];
  const hosts = ['www.dark-manga.com', 'www.up-manga.com'];
  assert.deepEqual(await hostsContacted(() => searchAllSources('naruto', two, false)), hosts);
  assert.deepEqual(
    await hostsContacted(() => findLinkedSourcesForSeries('Naruto', 'gomanga', link('gomanga').seriesUrl, undefined, two)),
    hosts
  );
  assert.deepEqual(
    await hostsContacted(() => fetchCategoryCatalog({ category: getCategoryById('fantasy'), sources: two, page: 1 })),
    hosts
  );
});

test('a category that no visible site has is empty, not an error', async () => {
  const result = await fetchCategoryCatalog({ category: getCategoryById('system'), sources: ['darkmanga', 'manga168'], page: 1 });
  assert.deepEqual(result.items, []);
});
