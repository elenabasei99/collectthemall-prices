import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildJapanese, cardFacts, cardKey, checkDownload, keepSets, unprovenTcgdex, cmKey, dexFinder, matchCards, matchExpansions, moveNames, parseCard } from './pokemonJa.mjs';
import { fitPicks, parsePicks, pinEffects } from './pins.mjs';

const species = JSON.parse(readFileSync(new URL('./species.json', import.meta.url), 'utf8')).species;
const product = (productId, name, ext) => ({ productId, name, extendedData: Object.entries(ext).map(([n, value]) => ({ name: n, value })) });

test('TCGplayer cards: name, version, number, abilities and attacks', () => {
  const c = parseCard(product(1, 'Rowlet - 001/190', {
    Number: '001/190', Rarity: 'None', CardType: 'Grass', HP: '50',
    Description: '<strong>Ability: Sky Circus</strong> If you played …',
    'Attack 1': "[Colorless][Colorless][Colorless] Wind Shard<br> This attack does 60 damage to 1 of your opponent's Benched Pokémon.",
  }));
  assert.deepEqual(c, { productId: 1, name: 'Rowlet', label: '', number: '001', full: '001/190', type: 'Grass', hp: true, rarity: '', kind: 'pokemon', moves: ['Sky Circus', 'Wind Shard'] });
  const mirror = parseCard(product(2, 'Cobalion (Mirror Holofoil)', { Number: '085/171', CardType: 'Metal', HP: '120', 'Attack 1': '[Metal] Quick Guard<br> Prevent …', 'Attack 2': '[Metal][Metal] Revenge Blast (30+)<br> …' }));
  assert.equal(mirror.name, 'Cobalion'); assert.equal(mirror.label, 'Mirror Holofoil'); assert.deepEqual(mirror.moves, ['Quick Guard', 'Revenge Blast']);
  assert.deepEqual(moveNames({ 'Attack 1': '2', 'Attack 2': '[Grass] Bind Down (10)<br> …' }), ['Bind Down']);
  assert.equal(parseCard(product(3, 'Shiny Star V Booster Box', { Description: '…' })), null);
  assert.equal(parseCard(product(4, 'Quick Ball', { Number: '160/190', CardType: 'Trainer - Item' })).kind, 'trainer');
});

test('the same card on Cardmarket has the same key', () => {
  assert.equal(cmKey('Eternatus V [Power Accelerator | Dynamax Cannon]'), cardKey('Eternatus V', ['Dynamax Cannon', 'Power Accelerator']));
  assert.equal(cmKey('Quick Ball'), cardKey('Quick Ball', []));
  assert.equal(cardKey('Pokémon Catcher', []), cardKey('Pok?mon Catcher', []));
});

test('Pokédex numbers from English, Japanese and Chinese names', () => {
  const en = dexFinder(species, 1), ja = dexFinder(species, 2), zh = dexFinder(species, 3);
  assert.deepEqual(en("Team Rocket's Mewtwo ex"), [150]);
  assert.deepEqual(en('Pikachu & Zekrom GX'), [25, 644]);
  assert.deepEqual(en('Mr. Mime'), [122]);
  assert.deepEqual(en("Farfetch'd"), [83]);
  assert.deepEqual(en('Mew ex'), [151]);
  assert.deepEqual(en('Pikachus Party'), []);
  assert.deepEqual(ja('ミュウツーex'), [150]);
  assert.deepEqual(ja('ミュウex'), [151]);
  assert.deepEqual(ja('リザードンVMAX'), [6]);
  assert.deepEqual(zh('皮卡丘V'), [25]);
});

test('versions are paired in card-number order; mirror versions use the reverse holo price', () => {
  const cards = [
    { productId: 10, name: 'Eternatus V', label: '', number: '124', moves: ['Power Accelerator', 'Dynamax Cannon'] },
    { productId: 11, name: 'Eternatus V', label: '', number: '327', moves: ['Power Accelerator', 'Dynamax Cannon'] },
    { productId: 12, name: 'Cobalion', label: '', number: '085', moves: ['Quick Guard'] },
    { productId: 13, name: 'Cobalion', label: 'Mirror Holofoil', number: '085', moves: ['Quick Guard'] },
    { productId: 14, name: 'Exeggcute', label: '', number: '001', moves: ['Filled with Fruit'] }, // translated differently
  ];
  const cm = [
    { idProduct: 520, name: 'Eternatus V [Power Accelerator | Dynamax Cannon]' },
    { idProduct: 535, name: 'Eternatus V [Power Accelerator | Dynamax Cannon]' },
    { idProduct: 600, name: 'Cobalion [Quick Guard]' },
    { idProduct: 700, name: 'Exeggcute [Jam-Packed]' },
  ];
  const m = matchCards(cards, cm, () => null, () => null);
  assert.deepEqual(m.get(10), [520, false]);
  assert.deepEqual(m.get(11), [535, false]);
  assert.deepEqual(m.get(13), [600, true]);
  assert.deepEqual(m.get(14), [700, false]);
});

test('sets find their Cardmarket expansion; small sets also need the set name', () => {
  const card = (name) => ({ name, label: '', moves: [] });
  const many = Array.from({ length: 20 }, (_, i) => `Mon${i}`);
  const groups = [
    { groupId: 1, name: 'S4a: Shiny Star V', cards: many.map(card) },
    { groupId: 2, name: 'DPt Gift Box (Pikachu)', cards: ['Mon1', 'Mon2'].map(card) },
  ];
  const singles = [...many.map((n, i) => ({ idProduct: i, name: n, idExpansion: 3580 })), ...many.map((n, i) => ({ idProduct: 100 + i, name: n, idExpansion: 9999 }))];
  const nonsingles = [{ idExpansion: 3580, name: 'Shiny Star V Booster Box' }, { idExpansion: 9999, name: 'Shining Fates Elite Trainer Box' }];
  const m = matchExpansions(groups, singles, nonsingles);
  assert.equal(m.get(1).exp, 3580);
  assert.equal(m.get(2), undefined);
});

test('catalogue rows: TCGdex twin, Pokédex number, Cardmarket price, else TCGplayer converted to euros', () => {
  const groups = [{
    groupId: 1, name: 'S4a: Shiny Star V', abbreviation: 'S4a', publishedOn: '2020-11-20T00:00:00',
    products: [
      product(10, 'Rowlet - 001/190', { Number: '001/190', CardType: 'Grass', HP: '50', 'Attack 1': '[C] Wind Shard<br>…' }),
      product(11, 'Dartrix - 002/190', { Number: '002/190', CardType: 'Grass', HP: '80', 'Attack 1': '[G] Razor Leaf (40)' }),
    ],
    prices: [{ productId: 10, marketPrice: 1.0, subTypeName: 'Normal' }, { productId: 11, marketPrice: null, midPrice: null, lowPrice: 2.0, subTypeName: 'Normal' }],
  }];
  const out = buildJapanese({
    groups, species, eurPerUsd: 0.9,
    tcgdexJa: [{ id: 'S4a-001', localId: '001', name: 'モクロー', image: 'https://assets.tcgdex.net/ja/S/S4a/001' }],
    tcgdexZhTw: [{ id: 'S4a-001', localId: '001', name: '木木梟' }],
    cm: {
      // Dartrix is on Cardmarket without a price yet: TCGplayer's is used
      singles: [{ idProduct: 5, name: 'Rowlet [Wind Shard]', idExpansion: 3580 }, { idProduct: 6, name: 'Dartrix [Razor Leaf]', idExpansion: 3580 }],
      nonsingles: [{ idExpansion: 3580, name: 'Shiny Star V Booster Box' }],
      guide: [{ idProduct: 5, trend: 0.3, avg30: 0.25, low: 0.1 }],
    },
  });
  assert.deepEqual(out.sets, { 1: ['Shiny Star V', '2020-11-20', 'S4a'] });
  assert.deepEqual(out.cards[0], [10, 1, '001', 'Rowlet', '', '', 722, 'S4a-001', [5, 0.3, 0.25, 0.1, null, null], 0.9, 'm']);
  assert.deepEqual(out.cards[1], [11, 1, '002', 'Dartrix', '', '', 723, '', null, 1.8, 'l']); // only an asking price (the cheapest listing) exists: marked so
  assert.deepEqual(out.tcgdexDex.ja[722], [['S4a-001', 'モクロー', 'https://assets.tcgdex.net/ja/S/S4a/001']]);
  assert.deepEqual(out.tcgdexDex['zh-tw'][722], [['S4a-001', '木木梟', '']]);
});

test('a listing is linked to a TCGdex card only when nothing says it is another card', () => {
  const mon = (id, name, number, type = 'Grass', hp = type.startsWith('Trainer') ? undefined : '60') => product(id, name, { Number: number, CardType: type, ...(hp ? { HP: hp } : {}) });
  const tcgdexJa = [['025', 'ピカチュウ'], ['013', 'モクロー'], ['057', 'ボタン'], ['071', '伝説の海溝'], ['080', '招待'], ['090', 'ダブルエネルギー']].map(([n, name]) => ({ id: `MC-${n}`, localId: n, name }));
  const facts = new Map([['MC-025', { category: 'Pokemon' }], ['MC-013', cardFacts('category: "Pokemon",')], ['MC-057', { category: 'Trainer' }], ['MC-071', { category: 'Trainer' }], ['MC-090', { category: 'Energy' }]]);
  const products = [
    mon(1, 'Pikachu', '025/742'), mon(2, 'Rowlet', '025/023'), // another Pokémon under the number
    mon(3, 'Potion', '013/023', 'Trainer - Item'), mon(4, 'Rowlet', '013/742'), // a trainer where TCGdex has a Pokémon
    mon(5, 'Penny', '057/742', 'Trainer - Supporter'), mon(6, "Taipei's Pikachu", '057/023', 'Lightning'),
    mon(7, 'Trench', '071/742', 'Trainer - Stadium'), mon(8, 'Trench [Set of 2]', '071/742 / 072/742', 'Trainer - Stadium'),
    mon(9, 'First Invitation', '080/742', 'Trainer - Item'), mon(10, 'Second Invitation', '080/742', 'Trainer - Item'), // nothing tells them apart
    mon(11, 'Turbo Energy', '090/742', 'Colorless', null), // a special Energy typed by its colour
    mon(12, 'Landorus - 398/742 (Mirror Holo)', '398/742'),
  ];
  const out = buildJapanese({
    groups: [{ groupId: 1, name: 'MC: Start Deck', abbreviation: 'MC', publishedOn: '', products, prices: [] }], species, eurPerUsd: 0.9,
    tcgdexJa, tcgdexZhTw: [], facts, cm: { singles: [], nonsingles: [], guide: [] },
  });
  assert.deepEqual(Object.fromEntries(out.cards.map((r) => [r[0], r[7]])), { 1: 'MC-025', 2: '', 3: '', 4: 'MC-013', 5: 'MC-057', 6: '', 7: 'MC-071', 8: '', 9: '', 10: '', 11: 'MC-090', 12: '' });
  assert.deepEqual(out.cards.find((r) => r[0] === 12).slice(3, 5), ['Landorus', 'Mirror Holo']);
  assert.deepEqual(out.report.unlinked, { pokemon: 1, cardType: 2, bundle: 1, claimedTwice: 2 });
  // the deck's own numbering is shown with its total, a bundle with both its numbers
  assert.deepEqual([0, 1, 2, 7].map((i) => out.cards[i][2]), ['025', '025/023', '013/023', '071+072']);
});

test('same-named cards are unproven until TCGdex or a hand check says which is which', () => {
  const groups = [{ groupId: 1, name: 'XY-P: Promos', abbreviation: 'XY-P', publishedOn: '', prices: [], products: [
    product(1, 'Mario Pikachu', { Number: '293', CardType: 'Lightning', HP: '60' }), product(2, 'Mario Pikachu', { Number: '294', CardType: 'Lightning', HP: '60' }),
    product(3, 'Lillie', { Number: '010', CardType: 'Trainer - Supporter' }), product(4, 'Lillie (Reverse Holofoil)', { Number: '010', CardType: 'Trainer - Supporter' }),
  ] }];
  const cm = { singles: [{ idProduct: 100, name: 'Mario Pikachu', idExpansion: 7 }, { idProduct: 101, name: 'Mario Pikachu', idExpansion: 7 }, { idProduct: 102, name: 'Lillie', idExpansion: 7 }], nonsingles: [{ idExpansion: 7, name: 'Promos Box' }],
    guide: [100, 101, 102].map((idProduct) => ({ idProduct, trend: idProduct, 'trend-holo': 5 })) };
  const run = (more = {}) => buildJapanese({ groups, species, eurPerUsd: 0.9, tcgdexJa: [{ id: 'XY-P-293', localId: '293', name: 'ピカチュウ' }], tcgdexZhTw: [], cm, ...more });
  const products = (out) => out.cards.map((r) => r[8]?.[0]);
  const plain = run();
  assert.deepEqual([products(plain), plain.unproven], [[100, 101, 102, 102], [1, 2]]);
  // TCGdex's own file names the product of 293: that one is proven, the other is still only what is left
  const named = run({ facts: new Map([['XY-P-293', { category: 'Pokemon', product: 100 }]]) });
  assert.deepEqual(named.unproven, [2]);
  // a hand check pins 294 to what order gave 293: the pair swaps, and the one left is the only one left
  const pinned = run({ pins: { 2: [100, 'picture'] } });
  assert.deepEqual([products(pinned), pinned.unproven], [[101, 100, 102, 102], []]);
  assert.deepEqual(run({ pins: { 2: [null, 'neither'] } }).cards[1][8], null);
  // unknown product, or one product for two cards: left out and reported
  const bad = run({ pins: { 1: [999, 'typo'] } });
  assert.deepEqual([bad.report.badPins, products(bad)], [[1], [100, 101, 102, 102]]);
  assert.deepEqual(run({ pins: { 1: [100, 'a'], 2: [100, 'b'] } }).report.badPins, [1, 2]);
  // the TCGdex cards priced from an unproven pair
  assert.deepEqual(unprovenTcgdex(plain, { 'XY-P-293': [100, 3, null, null] }, [{ id: 'XY-P-293', localId: '293' }], [{ id: 'XY-P-294', localId: '294' }]), ['XY-P-293', 'XY-P-294']);
});

test('what is left of a name after an order pairing is unproven too', () => {
  const unproven = new Set();
  const listings = [{ productId: 1, name: 'Eevee', number: '1', label: '', moves: ['Bite'] }, { productId: 2, name: 'Eevee', number: '2', label: '', moves: ['Bite'] }, { productId: 3, name: 'Eevee', number: '3', label: '', moves: [] }];
  const products = [{ idProduct: 10, name: 'Eevee [Bite]' }, { idProduct: 11, name: 'Eevee [Bite]' }, { idProduct: 12, name: 'Eevee [Scream]' }];
  matchCards(listings, products, () => null, () => null, 'number', { unproven });
  assert.deepEqual([...unproven].sort(), [1, 2, 3]);
});

test('a mirror follows its pinned regular card', () => {
  const listings = [{ productId: 1, name: 'Penny', number: '1', label: '' }, { productId: 2, name: 'Penny', number: '1', label: 'Mirror Foil' }, { productId: 3, name: 'Penny', number: '2', label: '' }];
  for (const l of listings) l.moves = [];
  const out = matchCards(listings, [{ idProduct: 10, name: 'Penny' }, { idProduct: 11, name: 'Penny' }], (id) => id, () => null, 'number', { pins: new Map([[1, 11]]) });
  assert.deepEqual([out.get(1)[0], out.get(2)[0], out.get(3)[0]], [11, 11, 10]);
});

test('hand picks: only a product of the listing group is taken, and every price they move is listed', () => {
  const picks = parsePicks('1 = 10\n2 = null\nnoise\n3 = 99\n4 = 10\n');
  assert.deepEqual(Object.keys(picks), ['1', '2', '3', '4']);
  const group = { set: 'S', name: 'Eevee', products: [{ idProduct: 10 }, { idProduct: 11 }] };
  const { pins, rejected } = fitPicks(picks, new Map([[1, group], [2, group], [3, group]]));
  assert.deepEqual([pins, rejected.length], [{ 1: [10, 'checked by hand'], 2: [null, 'checked by hand'] }, 2]);
  const row = (id, product, value) => [id, 0, '1', 'Eevee', '', '', 0, '', product ? [product, value, value] : null, null];
  const effects = pinEffects(
    { ja: { cards: [row(1, 11, 5), row(2, 10, 7), row(3, 12, 1)] }, asia: { a: [10, 7, 7], b: [12, 1, 1] } },
    { ja: { cards: [row(1, 10, 7), row(2, null), row(3, 12, 1)] }, asia: { a: [11, 5, 5], b: [12, 1, 1] } },
  );
  assert.deepEqual([effects.listings.map((x) => [x.id, x.now]), effects.cards.map((x) => x.id)], [[[1, [10, 7]], [2, [null, null]]], ['a']]);
});

test('an incomplete download is refused or filled from yesterday', () => {
  const groups = Array.from({ length: 20 }, (_, i) => ({ groupId: i, products: [], prices: [] }));
  const lists = { tcgdexJa: Array(13000).fill({}), tcgdexZhTw: Array(7000).fill({}), eurPerUsd: 0.9 };
  groups[3].prices = null; // products read, prices not: the set counts as not read
  assert.deepEqual(checkDownload({ groups, ...lists }).missing, [3]);
  assert.throws(() => checkDownload({ groups, ...lists, tcgdexJa: [] }), /only 0 Japanese/);
  assert.throws(() => checkDownload({ groups, ...lists, tcgdexZhTw: null }), /Traditional Chinese/);
  assert.throws(() => checkDownload({ groups: groups.map((g, i) => (i < 4 ? { ...g, products: null } : g)), ...lists }), /4 sets/);
  const ja = { sets: {}, cards: [[1, 7]], unproven: [1], report: {} };
  keepSets(ja, [3], { sets: { 3: ['S'] }, cards: [[2, 3], [4, 3], [5, 9]] }, [2, 5]);
  assert.deepEqual([ja.cards.map((r) => r[0]), ja.unproven, ja.sets, ja.report.keptFromYesterday], [[1, 2, 4], [1, 2], { 3: ['S'] }, { sets: 1, cards: 2 }]);
});
