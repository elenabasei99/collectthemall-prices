import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectCorrections, nextCorrections } from './corrections.mjs';

const row = (id, trend, avg30) => [id, trend, avg30, null, null, null];
test('only a changed product is a correction, not a price that moved', () => {
  const prev = { 'A-001': { en: [row(1, 1, 1), row(2, 9, 9)] }, 'A-002': { en: [row(3, 5, 5)] } };
  const today = { 'A-001': { en: [row(1, 1.4, 1.2), row(7, 20, 18)] }, 'A-002': { en: [row(3, 5.5, 5)] }, 'A-003': { en: [row(8, 2, 2)] } };
  const e = detectCorrections(prev, today, '2026-12-16');
  assert.deepEqual(e.map((x) => [x.code, x.lang, x.v, x.from?.[0] ?? null, x.to?.[0] ?? null]), [['A-001', 'en', 1, 2, 7], ['A-003', 'en', 0, null, 8]]);
  assert.deepEqual(e[0].from, [2, 9, 9]);
});
test('a card that vanishes is a correction too; a first build has none', () => {
  assert.deepEqual(detectCorrections({ 'A-001': { ja: [row(1, 1, 1)] } }, {}, 'd').map((x) => [x.from[0], x.to]), [[1, null]]);
  assert.deepEqual(detectCorrections(null, { 'A-001': { en: [row(1, 1, 1)] } }, 'd'), []);
});
test('the ledger keeps earlier days, adds today once, and forgets after 120 days', () => {
  const e1 = [{ day: '2026-12-16', code: 'A-001', lang: 'en', v: 0, from: [1, 1, 1], to: [2, 2, 2] }];
  const l1 = nextCorrections(null, e1, '2026-12-16', 'u');
  const l2 = nextCorrections(l1, e1, '2026-12-16', 'u');
  assert.equal(l2.entries.length, 1);
  const l3 = nextCorrections(l2, [], '2027-04-30', 'u');
  assert.equal(l3.entries.length, 0);
  assert.equal(nextCorrections({ version: 9, entries: [1] }, [], '2026-12-17', 'u').entries.length, 0);
});
