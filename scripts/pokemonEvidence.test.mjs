import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEvidence, printedKey } from './pokemonEvidence.mjs';

const prod = (productId, name, number) => ({ productId, name, extendedData: number ? [{ name: 'Number', value: number }] : [] });
const groups = [
  { name: 'SM Base Set', products: [prod(1, 'Decidueye GX', '012/149'), prod(2, 'Rowlet', '009/149'), prod(3, 'Dartrix', '010/149'), prod(4, 'Pikachu', '28')],
    prices: [{ productId: 1, subTypeName: 'Holofoil' }, { productId: 2, subTypeName: 'Normal' }, { productId: 2, subTypeName: 'Reverse Holofoil' }, { productId: 4, subTypeName: 'Normal' }] },
  { name: 'World Championship Decks', products: [prod(9, 'Decidueye GX - 2017 (Kabu Fukase)', '12/149'), prod(10, 'Rowlet', '9/150')], prices: [] },
];
const card = (id, tp) => ({ id, set: 'sm1', tp });
const run = (over = {}) => buildEvidence({
  cards: [card('sm1-12', 1), card('sm1-9', 2), card('sm1-10', 3), card('sm1-28', 4), card('sm1-99', 77), card('sm1-50', 2), card('sm1-7', 1), { id: 'bw1-1', set: 'bw1', tp: 2 }],
  statusOf: (id) => (id === 'sm1-7' ? 'l' : 'n'), groups, paired: { 'sm1-12': 1, 'sm1-50': 1 }, updated: 'x', ...over,
});

test('finishes come from the product\'s price lines; the same printed number elsewhere is reported, a different total is not', () => {
  const { file } = run();
  assert.deepEqual(file.cards['sm1-12'], [1, 'h', [0]]);
  assert.deepEqual(file.groups, ['World Championship Decks']);
  assert.deepEqual(file.cards['sm1-9'], [2, 'nr', []]); // 9/150 is another card
  assert.equal(file.count, Object.keys(file.cards).length);
});

test('left out, never guessed: no price lines, no product, no set total, two ids that disagree, a card the printings file covers, another set', () => {
  const { file, report } = run();
  assert.deepEqual(Object.keys(file.cards).sort(), ['sm1-12', 'sm1-9']);
  assert.deepEqual(report.noFinish, ['sm1-10']);
  assert.deepEqual(report.noNumber, ['sm1-28']);
  assert.deepEqual(report.noProduct, ['sm1-99']);
  assert.deepEqual(report.disagree, ['sm1-50']);
});

test('the key: leading zeros, labels and the name\'s suffix do not matter', () => {
  assert.equal(printedKey('012/149', 'Decidueye GX - 2017 (Kabu Fukase)'), printedKey('12/149', 'Decidueye GX'));
  assert.equal(printedKey('28', 'Pikachu'), null);
});

test('makes no file from a TCGplayer download with a set missing', () => {
  assert.throws(() => buildEvidence({ cards: [], statusOf: () => 'n', groups: [], paired: {}, updated: 'x', unread: 1 }), /not fully read/);
});
