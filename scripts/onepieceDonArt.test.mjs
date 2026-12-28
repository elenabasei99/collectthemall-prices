import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkDonArt, donCards, matchDonArt } from './onepieceDonArt.mjs';

let next = 100;
const card = (name, extra = [], imageCount = 1) => ({ productId: next++, name, imageCount, extendedData: ['Rarity', 'CardType', ...extra].map((n) => ({ name: n, value: 'x' })) });
const group = (abbreviation, ...products) => ({ abbreviation, products });
const row = (id, name, exp = 1) => [id, name, 'english', exp, 1, 1, 1, 1, 1, 1];

const ace = card('DON!! Card (Ace)'), aceGold = card('DON!! Card (Ace) (Gold)');
const color = card('DON!! Card (Color) (Special DON!! Card Pack)'), bw = card('DON!! Card (Black & White) (Special DON!! Card Pack)');
const demo = card('DON!! Card');
const cafe = card('DON!! Card (Alternate Art)'), cafeGold = card('DON!! Card (Alternate Art) (Gold)'), cover = card('DON!! Card'), coverGold = card('DON!! Card (Gold)');
const yellow = card('DON!! Card (Yellow)'), yamato = card('DON!! Card (Yamato) (1st Anniversary DON!! Card Pack)');
const groups = [
  group('PRB01', ace, aceGold, card('DON!! Card Pack Vol. 1', [], 1), card('Monkey.D.Luffy (Red Bull Double Don!!)', ['Number']), card('DON!! Card (Kid)', [], 0)),
  group('OP04', color, bw), group('OP-DD', demo), group('EB05', cafe, cafeGold, cover, coverGold), group('OP-PR', yellow, yamato),
];

test('only DON!! cards with a picture: no ordinary card, no sealed pack, no missing picture', () => {
  groups[0].products[2].extendedData = []; // sealed packs carry no card data
  const names = donCards(groups).map((c) => c.name);
  assert.ok(!names.some((n) => n.includes('Red Bull') || n.includes('Card Pack Vol') || n.includes('(Kid)')));
  assert.ok(names.includes('DON!! Card (Ace)'));
});

test('release and subject: normal before gold, the demo deck, DP01 and both EB-05 labels', () => {
  const { products, cards } = matchDonArt([
    row(1, 'DON!! (PRB Ace)'), row(2, "Don!! (Demo Deck)", 6501), row(3, 'Don!! (DP01 Corazon)'), row(4, 'Don!! (DP01 Crocodile)'),
    row(5, 'Don!! (EB05 - Maid Cafe)'), row(6, 'Don!! (EB05 - Heroines Edition Vol.2)'),
  ], groups);
  assert.deepEqual(products[1], [[ace.productId, aceGold.productId], 's']);
  assert.deepEqual(products[2], [[demo.productId], 'r']);
  assert.deepEqual(products[3], [[color.productId], 's']);
  assert.deepEqual(products[4], [[bw.productId], 's']);
  assert.deepEqual(products[5], [[cafe.productId, cafeGold.productId], 's']);
  assert.deepEqual(products[6], [[cover.productId, coverGold.productId], 's']);
  assert.equal(cards[aceGold.productId][2], 1);
});

test('a character name alone never attaches a picture, and a colour called Gold is not a gold version', () => {
  const { products } = matchDonArt([row(1, 'Don!! (Yamato)'), row(2, 'DON!!'), row(3, 'DON!! (PRB Nobody)')], groups);
  assert.deepEqual(products, {});
  assert.equal(donCards([group('OP-PR', card('DON!! Card (Gold)'))])[0].gold, false);
});

test('a broken source does not replace the file', () => {
  assert.throws(() => checkDonArt({ cards: {}, products: {} }), /only 0/);
});

test('prices and order play no part: other prices and shuffled rows and cards give the same pictures', () => {
  const rows = [row(1, 'DON!! (PRB Ace)'), row(3, 'Don!! (DP01 Corazon)'), row(5, 'Don!! (EB05 - Maid Cafe)'), row(6, 'Don!! (EB05 - Heroines Edition Vol.2)')];
  const before = matchDonArt(rows, groups);
  const repriced = [...rows].reverse().map((r, i) => [r[0], r[1], r[2], r[3], 999 - i * 7, i * 100, null, i, 1000 / (i + 1), r[9]]);
  const reordered = [...groups].reverse().map((g) => group(g.abbreviation, ...[...g.products].reverse()));
  assert.deepEqual(matchDonArt(repriced, reordered), before);
});
