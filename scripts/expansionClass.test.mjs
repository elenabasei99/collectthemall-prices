import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyExpansion, kindOfClass, expansionReport } from './expansionClass.mjs';

test('the four kinds of print are told apart, and not treated as equivalent', () => {
  assert.equal(classifyExpansion(['Carrying on his Will Booster']), 'english');
  assert.equal(classifyExpansion(['Carrying on his Will Booster Box (Non-English)', 'Booster Box Case (Asia Region Legal)']), 'non-english');
  assert.equal(classifyExpansion(['Ultimate Deck: The Three Brothers (Japanese)']), 'japanese');
  assert.equal(classifyExpansion(["The Azure Sea's Seven Booster (Asia Region Legal)", 'Booster Box (Asia Region Legal)']), 'asia');
  assert.equal(classifyExpansion(['Booster (pre-errata)', 'x (Non-English)']), 'pre-errata');
  assert.equal(classifyExpansion([]), 'english');
});
test("Cardmarket's own typo in EB-04 (Asia Region Lega) is still an Asia expansion, not an English one", () => {
  assert.equal(classifyExpansion(['Egghead Crisis Booster Box (Asia Region Lega)', 'Egghead Crisis Booster (Asia Region Legal)']), 'asia');
});
test('a mix of Asia and English boxes is not an Asia expansion', () => assert.equal(classifyExpansion(['Booster (Asia Region Legal)', 'Booster Box']), 'english'));
test('legacy kinds: asia is skipped (as before), non-english and japanese are ja', () => {
  assert.deepEqual(['english', 'non-english', 'japanese', 'asia', 'pre-errata'].map(kindOfClass), ['en', 'ja', 'ja', 'skip', 'skip']);
});
test('the report gives each expansion its class, labels, first day and price level against its English twin', () => {
  const single = (idProduct, idExpansion, name, dateAdded) => ({ idProduct, idExpansion, name, dateAdded });
  const eur = { 1: 10, 2: 1, 3: 6, 4: 0.6 };
  const singles = [single(1, 100, 'A (OP20-001)', '2026-01-01 00:00:00'), single(2, 100, 'A (OP20-001)', '2026-01-01 00:00:00'), single(3, 200, 'A (OP20-001)', '2025-12-01 00:00:00'), single(4, 200, 'A (OP20-001)', '2025-12-02 00:00:00')];
  const boxes = [{ idExpansion: 100, name: 'Set Booster' }, { idExpansion: 200, name: 'Set Booster (Asia Region Legal)' }];
  const cls = { 100: 'english', 200: 'asia' };
  const r = expansionReport(singles, boxes, (id) => eur[id], (e) => cls[e], (p) => /\(([A-Z]+\d*-\d+)\)/.exec(p.name)?.[1]);
  assert.deepEqual(r.map((x) => [x.id, x.class, x.first, x.prefix]), [[100, 'english', '2026-01-01', 'OP20'], [200, 'asia', '2025-12-01', 'OP20']]);
  assert.equal(r[1].priceVsEnglish, 0.6);
  assert.equal(r[1].labels.asia, 1);
  assert.equal(r[0].priceVsEnglish, undefined);
});
