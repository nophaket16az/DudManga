import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { isSameSeries, mergeSeriesCardsAcrossSources } = require('../.tmp-test/seriesMatcher.js');
const { joinLinkedCards } = require('../.tmp-test/linkedCards.js');

// Titles as the sites wrote them on 2026-12-25.
const SAME = [
  ['Infinite Mage จอมเวทไร้ขีดจำกัด', 'The Infinite Mage'],
  ['The Boundless Necromancer นักล่าไร้ลิมิต', 'Boundless Necromancer'],
  ['Surviving as an Illegitimate Princess', 'Surviving as the Illegitimate Princess'],
  ['The Count’s Youngest Son is A Player', 'The Counts Youngest Son is A Player'],
  ["Reincarnation of the Hero Party's Grand Mage", 'Reincarnation Of The Hero Partys Grand Mage'],
  ['There’s No Such Thing as a Bad Hero in the World', 'Theres No Such Thing as a Bad Hero in the World'],
  ['Return of the Frozen Player', 'The Frozen Player Returns'],
  ["The Duke's 99th Bride", 'The 99th Bride of the Duke'],
  ['Necromancer Academy’s Genius Summoner', 'Necromancer Academy and the Genius Summoner'],
  ['God-level Assassin, I Am the Shadow', 'God-level Assassin, I’m the Shadow'],
  [
    'Secretly More Powerful than the Hero แกร่งเกินผู้กล้าแต่ซ่าไม่ได้',
    'I was more overpowered than the hero, so I hid my power! แกร่งเกินผู้กล้า แต่ซ่าไม่ได้',
  ],
];

const DIFFERENT = [
  ['The S-Class Hunter Who Heals Monsters', 'S-Class Hunter Heals with Monsters'],
  ['Return of the Frozen Player', 'Return of the Genius Player'],
  ['Master of the Martial Arts Library', 'Lord of the Martial Arts Library'],
  ['Martial God Asura', 'Heavenly Martial God'],
  ['Sword God', 'Sword of God'],
  ['Solo Leveling', 'Solo Leveling: Ragnarok'],
  ['Max Level Player', 'Level 1 Player'],
  ['The Player', 'Player'],
];

test('titles that differ only in small words, plurals or word order are the same', () => {
  for (const [a, b] of SAME) {
    assert.equal(isSameSeries(a, b), true, `${a} = ${b}`);
    assert.equal(isSameSeries(b, a), true, `${b} = ${a}`);
  }
});

test('titles that only look alike stay apart', () => {
  for (const [a, b] of DIFFERENT) {
    assert.equal(isSameSeries(a, b), false, `${a} is not ${b}`);
    assert.equal(isSameSeries(b, a), false, `${b} is not ${a}`);
  }
});

const card = (sourceId, title) => ({ id: `${sourceId}:${title}`, sourceId, title, url: `https://${sourceId}.test/${title}`, coverUrl: '', type: '', chapterLabel: 'ตอนที่ 1' });

test('a card joins two results that did not look alike until it came', () => {
  // The first two share no words; the third has the English name of one and the Thai name of the other.
  const cards = [
    card('gomanga', 'Secretly Stronger Than Everyone'),
    card('manga168', 'แกร่งเกินผู้กล้าแต่ซ่าไม่ได้'),
    card('blackcat', 'Secretly Stronger Than Everyone แกร่งเกินผู้กล้าแต่ซ่าไม่ได้'),
    card('upmanga', 'Another Story'),
  ];
  const merged = mergeSeriesCardsAcrossSources(cards);
  assert.deepEqual(merged.map((c) => c.linkedSources.map((l) => l.sourceId)), [
    ['gomanga', 'blackcat', 'manga168'],
    ['upmanga'],
  ]);
});

test('a card is compared with every name that its title has on the sites', () => {
  const cards = [
    card('gomanga', 'Secretly Stronger Than Everyone'),
    card('blackcat', 'Secretly Stronger Than Everyone แกร่งเกินผู้กล้าแต่ซ่าไม่ได้'),
    card('manga168', 'แกร่งเกินผู้กล้าแต่ซ่าไม่ได้'),
  ];
  assert.equal(mergeSeriesCardsAcrossSources(cards).length, 1);
});

test('a Thai name counts only when all of it is the same', () => {
  const same = [
    'The Regressor and the Blind Saintess ผู้ย้อนเวลากับนักบุญตาบอด',
    'ผู้ย้อนเวลากับนักบุญตาบอด Another English Name',
  ];
  assert.equal(isSameSeries(...same), true);
  const different = [
    ['Tower of God ทาวเวอร์ออฟก๊อด หอคอยเทพเจ้า', 'Urek Mazino : Tower of God ทาวเวอร์ออฟก๊อด หอคอยเทพเจ้า : อูเร็ค มาซิโน่'],
    ['The Return of the Unrivaled Genius Ranker การกลับมาของแรงเกอร์อัจฉริยะในตำนาน', 'Ranker’s Return การกลับมาของแรงเกอร์'],
    ['ผู้ย้อนเวลากับนักบุญตาบอด', 'ผู้ย้อนเวลากับนักบุญตาบอด Side Story'],
    ['ผู้ย้อนเวลากับนักบุญตาบอด', 'ผู้ย้อนเวลากับนักบุญตาบอด ภาค 2'],
  ];
  for (const [a, b] of different) assert.equal(isSameSeries(a, b), false, `${a} is not ${b}`);
});

const at = (c, chapter, url = c.url) => ({ ...c, url, chapterLabel: `ตอนที่ ${chapter}` });

test('a Thai name that was cut short, or that has more after the same English start, still counts', () => {
  const same = [
    [
      'Dungeon Gourmet อัศวินเปิบพิสดาร เปลี่ยนมังกรให้เป็นเมนูเด็ด',
      'Reincarnated as the Strongest Monster Eater Revenge on the Tyrant Dragon อัศวินเปิบพิสดาร เปลี่ยนมัง',
    ],
    [
      'Hazurewaku no “Joutai Ijou Skill” de Saikyou E rank ผู้ถูกทิ้งเพราะสกิลไร้ค่า',
      'Hazurewaku no “Joutai Ijou Skill” de Saikyou ni Natta Ore ผู้ถูกทิ้งเพราะสกิลไร้ค่าอย่าง [สร้างสถานะผิดปกติ]',
    ],
  ];
  for (const [a, b] of same) {
    assert.equal(isSameSeries(a, b), true);
    assert.equal(isSameSeries(b, a), true);
  }
  assert.equal(
    isSameSeries('Blind Saintess ผู้ย้อนเวลากับนักบุญตาบอด', 'Blind Saintess Side Story ผู้ย้อนเวลากับนักบุญตาบอด ตอนพิเศษ'),
    false
  );
});

test('an English name after the Thai one counts too', () => {
  const plain = 'The Necromancer Who Spares No Expense';
  assert.equal(isSameSeries(`${plain} เนโครแมนเซอร์สายเปย์ จ่ายไม่อั้น`, `เนโครแมนเซอร์สายเปย์ ${plain}`), true);
  assert.equal(isSameSeries(plain, `เนโครแมนเซอร์สายเปย์ ${plain} Side Story`), false);
});

test('two pages of one site with a similar name but other chapters stay apart', () => {
  const cards = [
    at(card('manga168', 'Max Level Doctor Returns'), 4),
    at(card('manga168', 'Return of the Max-Level Doctor'), 39),
  ];
  assert.equal(mergeSeriesCardsAcrossSources(cards).length, 2);
  assert.equal(mergeSeriesCardsAcrossSources([cards[0], { ...cards[1], sourceId: 'gomanga' }]).length, 1);
});

test('when a site has a title twice, the page with more chapters is opened', () => {
  const [merged, ...rest] = mergeSeriesCardsAcrossSources([
    at(card('bullymanga', 'The Heavenly Demon Cant Live a Normal Life'), 209, 'https://b.test/old'),
    at(card('bullymanga', 'The Heavenly Demon Can’t Live a Normal Life'), 219, 'https://b.test/new'),
  ]);
  assert.equal(rest.length, 0);
  assert.equal(merged.url, 'https://b.test/new');
  assert.deepEqual(merged.linkedSources.map((l) => l.seriesUrl), ['https://b.test/new']);
});

test('a name that only begins the same does not join two other results', () => {
  const cards = [
    card('gomanga', 'The Villain Wants to Live One More Day'),
    card('upmanga', 'The Villain Wants to Live in Another World'),
    card('manga168', 'The Villain Wants to Live'),
  ];
  assert.equal(mergeSeriesCardsAcrossSources(cards).length, 2);
});

const linkTo = (c) => ({ sourceId: c.sourceId, seriesUrl: c.url, title: c.title });
const record = (cards, removed = []) => ({
  canonicalKey: cards[0].title,
  displayTitle: cards[0].title,
  links: cards.map(linkTo),
  removedUrls: removed.map((c) => c.url),
  updatedAt: 1,
});
const baby = card('singmanga', 'The Baby Sprout Blooming in the Family');
const little = card('blackcat', 'The Little Sprout Growing Up in a Family');
const other = card('upmanga', 'Another Story');

test('titles that are linked with each other are one search result, whatever their names', () => {
  const results = mergeSeriesCardsAcrossSources([baby, other, little]);
  assert.equal(results.length, 3);
  const joined = joinLinkedCards(results, [record([baby, little])]);
  assert.deepEqual(joined.map((c) => c.linkedSources.map((l) => l.sourceId)), [['singmanga', 'blackcat'], ['upmanga']]);
  assert.equal(joined[1], results[1]);
});

test('a link counts when the address is written a little differently', () => {
  const results = mergeSeriesCardsAcrossSources([baby, little]);
  const saved = record([baby, { ...little, url: `${little.url}/` }]);
  assert.equal(joinLinkedCards(results, [saved]).length, 1);
});

test('a title that was unlinked stays apart, also when the other title still links back', () => {
  const results = mergeSeriesCardsAcrossSources([baby, little]);
  assert.equal(joinLinkedCards(results, [record([baby], [little]), record([little, baby])]).length, 2);
});

test('linked results stay apart when a site has both with different chapters', () => {
  const first = at(card('gomanga', 'Genius Ranker of Another World'), 30);
  const results = mergeSeriesCardsAcrossSources([first, at(card('gomanga', 'Old Ranker'), 171), card('nanomanga', 'Old Ranker')]);
  assert.equal(joinLinkedCards(results, [record([first, card('nanomanga', 'Old Ranker')])]).length, 2);
});

test('results without saved links are left as they are', () => {
  const results = mergeSeriesCardsAcrossSources([baby, little]);
  assert.equal(joinLinkedCards(results, []), results);
});
