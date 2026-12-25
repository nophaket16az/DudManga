import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { CATEGORIES, buildCatalogUrl, sourcesForCategory } = require('../.tmp-test/categories.js');
const { fetchCategoryCatalog } = require('../.tmp-test/gomanga.js');
const { SOURCES } = require('../.tmp-test/sources.js');

const byId = (id) => CATEGORIES.find((c) => c.id === id);

test('catalogue URLs combine genre, type and page', () => {
  assert.equal(
    buildCatalogUrl('singmanga', { category: byId('fantasy'), type: 'manhwa', page: 2 }),
    'https://www.sing-manga.com/manga/?genre%5B%5D=fantasy&type=manhwa&order=update&page=2'
  );
  assert.equal(
    buildCatalogUrl('upmanga', { type: 'manga', page: 1 }),
    'https://www.up-manga.com/manga/?type=manga&order=update'
  );
  assert.equal(
    buildCatalogUrl('manga168', { category: byId('school'), type: 'manhwa', page: 2 }),
    'https://manga168x.com/api/manga/catalog?view=titles&sort=latest&page=2&type=manhwa&genre=school-life'
  );
  assert.equal(
    buildCatalogUrl('blackcat', { category: byId('fantasy'), type: 'manhwa', page: 1 }),
    null
  );
  assert.equal(
    buildCatalogUrl('blackcat', { category: byId('fantasy'), page: 2 }),
    'https://mangablackcat.com/genre/fantasy?page=2'
  );
  assert.equal(
    buildCatalogUrl('bullymanga', { category: byId('fantasy'), page: 2 }),
    'https://bully-manga.com/genres/Fantasy/2'
  );
  assert.equal(
    buildCatalogUrl('nanomanga', { category: byId('fantasy'), type: 'manhwa', page: 2 }),
    'https://nano-manga.com/page/2/?s=&post_type=wp-manga&genre%5B%5D=fantasy&genre%5B%5D=manhwa&op=1&m_orderby=latest'
  );
  assert.equal(
    buildCatalogUrl('mgeko', { category: byId('fantasy'), type: 'manhwa', page: 2 }),
    'https://www.mgeko.cc/browse-comics/?sort=latest&page=2&type=Manhwa&include_genres=Fantasy'
  );
});

test('a source without the genre has no URL, instead of showing its whole catalogue', () => {
  assert.equal(buildCatalogUrl('darkmanga', { category: byId('system'), page: 1 }), null);
  // Manga168 answers an unknown genre with its whole catalogue.
  assert.equal(buildCatalogUrl('manga168', { category: byId('system'), page: 1 }), null);
  assert.deepEqual(sourcesForCategory(byId('system')), [
    'gomanga',
    'upmanga',
    'slowmanga',
    'bullymanga',
    'nanomanga',
  ]);
  assert.equal(sourcesForCategory(undefined).length, SOURCES.length);
});

test('category ids and labels are unique', () => {
  assert.equal(new Set(CATEGORIES.map((c) => c.id)).size, CATEGORIES.length);
  assert.equal(new Set(CATEGORIES.map((c) => c.label)).size, CATEGORIES.length);
});

test('live: a category returns merged series, filtered by type and source', async () => {
  const [all, korean, none] = await Promise.all([
    fetchCategoryCatalog({ category: byId('fantasy'), source: 'all', page: 1 }),
    fetchCategoryCatalog({ category: byId('fantasy'), type: 'manhwa', source: 'upmanga', page: 1 }),
    fetchCategoryCatalog({ category: byId('system'), source: 'darkmanga', page: 1 }),
  ]);
  assert.ok(all.items.length > 20, `only ${all.items.length} series`);
  assert.ok(new Set(all.items.map((i) => i.sourceId)).size >= 3);
  assert.ok(korean.items.length > 0);
  assert.ok(korean.items.every((i) => i.sourceId === 'upmanga' && /manhwa/i.test(i.type)));
  assert.deepEqual(none.items, []);
});

test('live: categories and types work on Sodsai and Manga168', async () => {
  const [sodsai, m168, m168Next, none] = await Promise.all([
    fetchCategoryCatalog({ category: byId('fantasy'), type: 'manhwa', source: 'sodsai', page: 1 }),
    fetchCategoryCatalog({ category: byId('romance'), type: 'manhua', source: 'manga168', page: 1 }),
    fetchCategoryCatalog({ category: byId('romance'), type: 'manhua', source: 'manga168', page: 2 }),
    fetchCategoryCatalog({ category: byId('system'), source: 'manga168', page: 1 }),
  ]);
  assert.ok(sodsai.items.length > 0);
  assert.ok(sodsai.items.every((i) => i.sourceId === 'sodsai' && /manhwa/i.test(i.type)));
  assert.ok(m168.items.length > 0 && m168Next.items.length > 0);
  assert.ok(m168.items.every((i) => i.sourceId === 'manga168' && i.type === 'Manhua'));
  assert.ok(!m168Next.items.some((i) => m168.items.some((j) => j.url === i.url)));
  assert.deepEqual(none.items, []);
});

test('live: categories and types work on BlackCat, BullyManga, and NanoManga', async () => {
  const [cat, bully, nano] = await Promise.all([
    fetchCategoryCatalog({ category: byId('fantasy'), source: 'blackcat', page: 1 }),
    fetchCategoryCatalog({ category: byId('fantasy'), type: 'manga', source: 'bullymanga', page: 1 }),
    fetchCategoryCatalog({ category: byId('fantasy'), type: 'manhwa', source: 'nanomanga', page: 1 }),
  ]);
  assert.ok(cat.items.length > 0 && cat.items.every((i) => i.sourceId === 'blackcat'));
  assert.ok(bully.items.length > 0 && bully.items.every((i) => i.sourceId === 'bullymanga' && i.type === 'Manga'));
  assert.ok(nano.items.length > 0 && nano.items.every((i) => i.sourceId === 'nanomanga' && i.type === 'Manhwa'));
});

test('live: categories and types work on Mgeko', async () => {
  const mgeko = await fetchCategoryCatalog({
    category: byId('fantasy'),
    type: 'manga',
    source: 'mgeko',
    page: 1,
  });
  assert.ok(mgeko.items.length > 0 && mgeko.items.every((i) => i.sourceId === 'mgeko'));
});
