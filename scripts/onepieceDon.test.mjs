// Phase 3H-2 tests: the DON!! price data (scripts/onepieceDon.mjs, its wiring in build.mjs and the publish gate in datasets.mjs).
// Existing tests: build.test.mjs (card index), snapshots.test.mjs (gate and rollback). Instruction: "Use stable Cardmarket
// product IDs, include Asia-region products with unverified language, preserve unpriced entries, and keep artwork pins empty."
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildOnePiece, indexOnePiece } from './build.mjs';
import { GROUPS, verifyDir } from './datasets.mjs';
import { buildDon, checkDon, checkPins, FLOOR } from './onepieceDon.mjs';

const num = (x) => (typeof x === 'number' && x > 0 ? Math.round(x * 100) / 100 : null);
const priceRow = (g) => (g ? [num(g.trend), num(g.avg30), num(g.low), num(g.avg7), num(g.avg1)] : [null, null, null, null, null]);

const singles = [
  { idProduct: 10, name: 'DON!! (OP01)', idExpansion: 1 },
  { idProduct: 11, name: 'Don!! (Luffy)', idExpansion: 1 }, // the other spelling
  { idProduct: 12, name: 'Don!! (Luffy)', idExpansion: 1 }, // same name, another product: never merged
  { idProduct: 13, name: 'DON!! (Gear 5)', idExpansion: 2 }, // non-English expansion
  { idProduct: 14, name: 'DON!! (OP08)', idExpansion: 3 }, // Asia-region expansion
  { idProduct: 15, name: 'DON!! (OP09)', idExpansion: 4 }, // an expansion with no boxes at all
  { idProduct: 16, name: 'DON!! (OP10)', idExpansion: 1 }, // no price row
  { idProduct: 17, name: 'DON!! (OP11)', idExpansion: 1 }, // a row but no price
  { idProduct: 20, name: 'Don Krieg (OP01-008)', idExpansion: 1 }, // not a DON!! card
  { idProduct: 21, name: 'Monkey.D.Luffy (OP01-003)', idExpansion: 1 },
];
const nonsingles = [
  { idProduct: 100, name: 'Romance Dawn Booster Box', idExpansion: 1, categoryName: 'One Piece Display' },
  { idProduct: 101, name: 'Romance Dawn Booster Box (Non-English)', idExpansion: 2, categoryName: 'One Piece Display' },
  { idProduct: 102, name: 'Two Legends Booster Box (Asia Region Legal)', idExpansion: 3, categoryName: 'One Piece Display' },
];
const guide = [{ idProduct: 10, trend: 0.5, avg30: 0.4 }, { idProduct: 11, avg30: 0.3 }, { idProduct: 12, trend: 0.2 }, { idProduct: 13, trend: 1.2 }, { idProduct: 14, trend: 0.9 }, { idProduct: 15, trend: 0.7 }, { idProduct: 17, trend: 0, avg30: 0 }];

test('both spellings, singles only, one row per product, identical names kept apart', () => {
  const { rows } = buildDon(singles, nonsingles, guide, priceRow);
  assert.deepEqual(rows.map((r) => r[0]), [10, 11, 12, 13, 14, 15, 16, 17]);
  assert.deepEqual(rows.filter((r) => r[1] === 'Don!! (Luffy)').map((r) => r[0]), [11, 12]);
  assert.equal(buildDon([...singles, singles[0]], nonsingles, guide, priceRow).rows.length, 8); // a repeated listing is one product
});

test('the language is the expansion class as it is: Asia-region and non-English stay unproven, no boxes is unknown', () => {
  const { rows, expansions, report } = buildDon(singles, nonsingles, guide, priceRow);
  const cls = Object.fromEntries(rows.map((r) => [r[0], r[2]]));
  assert.deepEqual(cls, { 10: 'english', 11: 'english', 12: 'english', 13: 'non-english', 14: 'asia', 15: 'unknown', 16: 'english', 17: 'english' });
  assert.equal(expansions[4].c, 'unknown');
  assert.equal(report.unknownClass, 1);
});

test('unpriced products keep their row, and no price row is told from a row with no price', () => {
  const { rows, report } = buildDon(singles, nonsingles, guide, priceRow);
  assert.deepEqual(rows.find((r) => r[0] === 16), [16, 'DON!! (OP10)', 'english', 1, null, null, null, null, null, 1]);
  assert.deepEqual(rows.find((r) => r[0] === 17).slice(4, 9), [null, null, null, null, null]);
  assert.equal(report.listed, 8); assert.equal(report.priced, 6);
  assert.equal(report.noGuideRow, 1); assert.equal(report.noUsablePrice, 1);
});

test('a product Cardmarket stops listing keeps its identity with no price (never yesterday\'s price)', () => {
  const previous = { products: [[10, 'DON!! (OP01)', 'english', 1, 9, 9, 9, 9, 9, 1], [99, 'DON!! (OP99)', 'asia', 3, 5, 5, 5, 5, 5, 1]] };
  const { rows, report } = buildDon(singles, nonsingles, guide, priceRow, previous);
  assert.deepEqual(rows.find((r) => r[0] === 99), [99, 'DON!! (OP99)', 'asia', 3, null, null, null, null, null, 0]);
  assert.equal(rows.find((r) => r[0] === 10)[4], 0.5); // today's price wins
  assert.equal(report.carried, 1); assert.equal(report.listed, 8);
  // and it stays on the next day, still not listed
  const next = buildDon(singles, nonsingles, guide, priceRow, { products: rows });
  assert.equal(next.rows.find((r) => r[0] === 99)[9], 0);
});

test('a delisted product keeps its expansion label and class when the expansion is gone from today\'s boxes', () => {
  const previous = { products: [[99, 'DON!! (OP99)', 'asia', 77, 5, 5, 5, 5, 5, 1]], expansions: { 77: { l: 'Old Legends', c: 'asia' } } };
  const { rows, expansions } = buildDon(singles, nonsingles, guide, priceRow, previous);
  assert.equal(rows.find((r) => r[0] === 99)[2], 'asia');
  assert.deepEqual(expansions[77], { l: 'Old Legends', c: 'asia' });
  assert.equal(buildDon(singles, nonsingles, guide, priceRow).expansions[4].l, null); // no label anywhere: none, not invented
});

const many = (n, priced) => ({ listed: n, priced, carried: 0, products: n });
test('a short or shrunken source is refused, a normal day is not', () => {
  assert.throws(() => checkDon(many(FLOOR.listed - 1, 500)), /listed/);
  assert.throws(() => checkDon(many(600, FLOOR.priced - 1)), /priced/);
  const previous = { products: Array.from({ length: 610 }, (_, i) => [i, 'DON!!', 'english', 1, i < 589 ? 1 : null, null, null, null, null, 1]) };
  assert.throws(() => checkDon(many(500, 480), previous), /yesterday/); // 610 -> 500
  assert.throws(() => checkDon(many(610, 400), previous), /yesterday/); // prices vanished
  checkDon(many(612, 590), previous);
  checkDon(many(600, 580), previous); // a few delisted or unpriced
});

test('artwork pins are empty and only a listed product can be pinned', () => {
  const { rows } = buildDon(singles, nonsingles, guide, priceRow);
  assert.deepEqual(checkPins({}, rows), {});
  assert.throws(() => checkPins({ 999: { by: 'owner' } }, rows), /not a DON!! product/);
  assert.throws(() => checkPins({ 10: 'don_1' }, rows), /not an object/);
  assert.deepEqual(JSON.parse(readFileSync(new URL('./donPins.json', import.meta.url), 'utf8')), {}); // the committed file stays empty
});

test('the card index is the same with and without DON!! products (no existing identity or price moves)', () => {
  const card = [{ idProduct: 20, name: 'Don Krieg (OP01-008)', idExpansion: 1 }, { idProduct: 21, name: 'Monkey.D.Luffy (OP01-003)', idExpansion: 1 }, { idProduct: 22, name: 'Monkey.D.Luffy (OP01-003)', idExpansion: 1 }];
  const don = singles.filter((p) => /^don!!/i.test(p.name));
  const g = [{ idProduct: 20, trend: 1 }, { idProduct: 21, trend: 2 }, { idProduct: 22, trend: 3 }, ...guide];
  const without = buildOnePiece(card, nonsingles, g, indexOnePiece(card, nonsingles));
  const mixed = [...don.slice(0, 4), ...card, ...don.slice(4)];
  const withDon = buildOnePiece(mixed, nonsingles, g, indexOnePiece(mixed, nonsingles));
  assert.deepEqual(withDon, without);
});

/** A data/ folder the way the build writes it, with the groups stamped by the build's id. */
function folder({ parts, don }) {
  const dir = mkdtempSync(join(tmpdir(), 'don-'));
  mkdirSync(join(dir, 'pokemon'), { recursive: true });
  for (const f of Object.values(GROUPS).flat()) writeFileSync(join(dir, f), JSON.stringify({ buildId: 'B' }));
  if (don) writeFileSync(join(dir, 'onepiece-don.json'), JSON.stringify(don));
  const datasets = Object.fromEntries(Object.entries(GROUPS).map(([k, files]) => [k, { coherent: true, ids: Object.fromEntries(files.map((f) => [f, 'B'])) }]));
  writeFileSync(join(dir, 'meta.json'), JSON.stringify({ format: 2, buildId: 'B', updated: '2026-12-27T02:00:00+0100', published: '2026-12-27T09:00:00Z', allPartsUpdated: true, parts, datasets }));
  return dir;
}
const donFile = (buildId, n = FLOOR.listed) => ({ buildId, products: Array.from({ length: n }, (_, i) => [i, 'DON!!', 'english', 1, 1, null, null, null, null, 1]) });

test('publish gate: a build from before DON!! (an old snapshot) still verifies; a build that wrote it must have written it whole', async () => {
  const ok = { a: { ok: true } };
  assert.deepEqual(await verifyDir(folder({ parts: ok }), { minimums: false }), []); // no DON!! part, no file: old snapshots and rollback
  const withPart = { ...ok, 'One Piece DON!!': { ok: true } };
  assert.deepEqual(await verifyDir(folder({ parts: withPart, don: donFile('B') }), { minimums: false }), []);
  assert.match((await verifyDir(folder({ parts: withPart }), { minimums: false }))[0], /missing/);
  assert.match((await verifyDir(folder({ parts: withPart, don: donFile('yesterday') }), { minimums: false }))[0], /not of this build/);
  assert.ok((await verifyDir(folder({ parts: withPart, don: donFile('B', 10) }), { minimums: true })).some((p) => /listed products/.test(p)));
  // a part that failed leaves yesterday's file as it was: nothing to check there, and the build says so
  const failed = { 'One Piece DON!!': { ok: false, kept: 'yesterday', error: 'x' } };
  assert.deepEqual((await verifyDir(folder({ parts: failed, don: donFile('yesterday') }), { minimums: false })).filter((p) => /DON/.test(p)), []);
});
