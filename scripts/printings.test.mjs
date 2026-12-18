import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexOnePiece } from './build.mjs';
import { buildPrintings, catalogue, contradictions, pidOf, productCodes, productLookups, readableHistory, readablePrevious, labelsOf, slugOf, KEEP_GONE_DAYS } from './printings.mjs';

// ---- fixtures
const deps = { priceRow: (g) => (g ? [g.trend ?? null, g.avg30 ?? null, g.low ?? null, null, null] : [null, null, null, null, null]), steadyValue: (g) => g?.trend ?? null };
const opt = (set_id, card_set_id, card_image_id, card_name, market_price, extra = {}) => ({ set_id, card_set_id, card_image_id, card_name, market_price, ...extra });
const single = (idProduct, code, idExpansion) => ({ idProduct, name: `Card (${code})`, idExpansion });
const NON = [
  { idExpansion: 1, name: 'Romance Dawn Booster' }, { idExpansion: 2, name: 'Romance Dawn Booster (Non-English)' },
  { idExpansion: 6, name: 'Premium Booster -The Best-' }, { idExpansion: 7, name: 'Premium Booster -The Best- (Non-English)' },
  { idExpansion: 9, name: 'Promo Pack (Non-English)' },
];

function run({ singles, guide, sets, promos = [], previous = null, history = null, pins = {}, aliases = {}, reviews = {}, today = '2026-12-14', priority = [], nonsingles = NON }) {
  const index = indexOnePiece(singles, nonsingles);
  const catalog = catalogue({ sets, promos, reviews });
  return buildPrintings({ catalog, lookups: productLookups(index), products: productCodes(singles), guide: new Map(guide.map((g) => [g.idProduct, g])), previous, history, pins, aliases, priority, deps, today, updated: today });
}
const g = (idProduct, trend) => ({ idProduct, trend });

// OP01-001 (1 printing, 1 en + 1 ja product), OP01-120 (3 printings, 3 en + 3 ja products), P-001 (3 promos, 2 en + 1 ja products)
const BASE = () => ({
  singles: [single(10, 'OP01-001', 1), single(11, 'OP01-001', 2),
    single(20, 'OP01-120', 1), single(21, 'OP01-120', 1), single(22, 'OP01-120', 1), single(23, 'OP01-120', 2), single(24, 'OP01-120', 2), single(25, 'OP01-120', 2),
    single(40, 'P-001', 4), single(41, 'P-001', 4), single(42, 'P-001', 9)],
  guide: [g(10, 1.5), g(11, 1.8), g(20, 4.5), g(21, 70), g(22, 1500), g(23, 3), g(24, 60), g(25, 1400), g(40, 3.6), g(41, 50), g(42, 8)],
  sets: { 'OP-01': [opt('OP-01', 'OP01-001', 'OP01-001', 'Roronoa Zoro (001)', 1.5), opt('OP-01', 'OP01-120', 'OP01-120', 'Shanks', 4.56), opt('OP-01', 'OP01-120', 'OP01-120_p1', 'Shanks (Parallel)', 70.43), opt('OP-01', 'OP01-120', 'OP01-120_p2', 'Shanks (Parallel) (Manga) (Alternate Art)', 1532.8)] },
  promos: [opt('P', 'P-001', 'P-001_pr1', 'Luffy (Store Trophy)', 1525), opt('P', 'P-001', 'P-001_pr2', 'Luffy (Gift 2023)', 53), opt('P', 'P-001', 'P-001', 'Luffy [Winner]', 0)],
});
const PARALLEL = 'op1:OP-01:OP01-120_p1:parallel';
const MANGA = 'op1:OP-01:OP01-120_p2:parallel-manga-alternate-art';
const TROPHY = 'op1:PROMO:P-001_pr1:store-trophy';
const GIFT = 'op1:PROMO:P-001_pr2:gift-2023';
const P = (file, pid) => file.printings[pid];
const clone = (x) => JSON.parse(JSON.stringify(x));
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; }
const shuffled = (a, r) => { const x = [...a]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

// ---- identity
test('a printing id comes from its own record, whatever list or order it is in', () => {
  const rec = opt('PRB-02', 'OP05-091', 'OP05-091_p1', 'Rebecca (SP)', 100);
  assert.equal(pidOf(rec), 'op1:PRB-02:OP05-091_p1:sp');
  assert.equal(pidOf(opt('OP-05', 'OP05-091', 'OP05-091_p1', 'Rebecca (Alternate Art)', 8)), 'op1:OP-05:OP05-091_p1:alternate-art');
  assert.equal(pidOf(opt('OP-01', 'OP01-001', 'OP01-001', 'Roronoa Zoro (001)', 1)), 'op1:OP-01:OP01-001'); // a number is not a version word
  assert.equal(pidOf(opt('P', 'P-001', 'P-001_pr4', 'Luffy (001) (Offline Regional 2024) [Winner]', 0), true), 'op1:PROMO:P-001_pr4:offline-regional-2024-winner');
  assert.equal(pidOf(opt('OP09', 'OP09-077', 'OP09-077', 'Gum-Gum (Premium Card Collection)', 21), true), 'op1:PROMO:OP09-077:premium-card-collection'); // promo set ids are code prefixes
  assert.deepEqual(labelsOf('Baby 5 (OP04-032) (Jolly Roger Foil)', 'OP04-032'), ['Jolly Roger Foil']);
  assert.equal(slugOf(['Zala', 'Full Art']), 'zala-full-art');
  const a = catalogue({ sets: { 'PRB-02': [rec, opt('PRB-02', 'OP05-091', 'OP05-091_r1', 'Rebecca (Reprint)', 0.5)] } });
  const b = catalogue({ sets: { 'PRB-02': [opt('PRB-02', 'OP05-091', 'OP05-091_r1', 'Rebecca (Reprint)', 0.5), opt('PRB-02', 'OP01-001', 'OP01-001', 'Zoro', 1), rec] } });
  assert.ok(a.printings.has('op1:PRB-02:OP05-091_p1:sp') && b.printings.has('op1:PRB-02:OP05-091_p1:sp'));
  assert.equal(a.printings.get('op1:PRB-02:OP05-091_p1:sp').category, 'reprint');
});

test('duplicate OPTCG listings are merged only when reviewed and the count still matches', () => {
  const rec = opt('ST-25', 'ST25-001', 'ST25-001', 'Alvida', 6.42);
  const dup = [rec, { ...rec }];
  const review = { duplicates: { 'op1:ST-25:ST25-001': { decision: 'same-printing', records: 2 } } };
  const c0 = catalogue({ sets: { 'ST-25': dup } });
  assert.equal(c0.printings.get('op1:ST-25:ST25-001').collision, true);
  assert.deepEqual(c0.problems.collisions, ['op1:ST-25:ST25-001 x2']);
  const c1 = catalogue({ sets: { 'ST-25': dup }, reviews: review });
  assert.equal(c1.printings.get('op1:ST-25:ST25-001').dups, 2);
  assert.equal(c1.printings.get('op1:ST-25:ST25-001').collision, undefined);
  const c2 = catalogue({ sets: { 'ST-25': [...dup, { ...rec }] }, reviews: review }); // a third record appeared: look again
  assert.equal(c2.printings.get('op1:ST-25:ST25-001').collision, true);
  // an unreviewed duplicate never gets a link, even with a single product for it
  const w = { singles: [single(50, 'ST25-001', 1)], guide: [g(50, 5)], sets: { 'ST-25': dup } };
  const { file, report } = run(w);
  assert.equal(P(file, 'op1:ST-25:ST25-001').en, undefined);
  assert.deepEqual(report.collisions, ['op1:ST-25:ST25-001 x2']);
  assert.equal(report.counts.both.standard.collision, 1);
  assert.equal(P(run({ ...w, reviews: review }).file, 'op1:ST-25:ST25-001').en.p, 50);
});

// ---- confidence, categories and languages
test('confirmed, estimated and unmatched are told apart, per language and category', () => {
  const { file, report } = run(BASE());
  const zoro = P(file, 'op1:OP-01:OP01-001');
  assert.deepEqual([zoro.en.p, zoro.en.q, zoro.en.m], [10, 'confirmed', 'sole']); // one printing, one product
  assert.deepEqual([zoro.ja.p, zoro.ja.q, zoro.ja.m], [11, 'estimated', 'sole']); // Japanese rests on an English catalogue
  const ranked = ['op1:OP-01:OP01-120', PARALLEL, MANGA].map((pid) => P(file, pid).en);
  assert.deepEqual(ranked.map((m) => m.p), [20, 21, 22]);
  assert.ok(ranked.every((m) => m.q === 'estimated' && m.m === 'rank'));
  // standard and alternate printings of a set's own code may be rank-paired in the Japanese market too, only as estimates that name their evidence
  const jaRanked = ['op1:OP-01:OP01-120', PARALLEL, MANGA].map((pid) => P(file, pid).ja);
  assert.deepEqual(jaRanked.map((m) => [m.p, m.q, m.m, m.ev]), [[23, 'estimated', 'rank', 'usd'], [24, 'estimated', 'rank', 'usd'], [25, 'estimated', 'rank', 'usd']]);
  assert.equal(report.counts.en.standard.confirmed, 1);
  assert.equal(report.counts.en.standard.estimated, 1);
  assert.equal(report.counts.en.alternate.estimated, 2);
  assert.equal(report.counts.ja.alternate.estimated, 2);
});

test('promos and reprints that are not one-to-one stay unlinked; OPTCG USD is only a reference', () => {
  const { file, report } = run(BASE());
  const promos = Object.entries(file.printings).filter(([pid]) => pid.startsWith('op1:PROMO'));
  assert.equal(promos.length, 3);
  for (const [, p] of promos) { assert.equal(p.en, undefined); assert.equal(p.ja, undefined); }
  assert.equal(P(file, TROPHY).usd, 1525);
  assert.equal(P(file, 'op1:PROMO:P-001:winner').usd, null); // OPTCG's 0 is no price
  assert.ok(report.unmatched.filter((u) => u.cat === 'promo').every((u) => /not one-to-one/.test(u.why)));
  assert.ok(report.unmatched.some((u) => u.cat === 'promo' && u.lang === 'ja' && /no rank pairing for promos and reprints/.test(u.why)));
  // a promo that is the only one of its code with one extra product: an estimate, never a confirmation
  const b = BASE();
  const w = { ...b, singles: [...b.singles, single(60, 'OP09-077', 1), single(61, 'OP09-077', 4), ...[1, 2, 3, 4, 5].map((n) => single(80 + n, `OP09-00${n}`, 1))], guide: [...b.guide, g(60, 0.2), g(61, 21)],
    sets: { ...b.sets, 'OP-09': [opt('OP-09', 'OP09-077', 'OP09-077', 'Gum-Gum', 0.16)] }, promos: [...b.promos, opt('OP09', 'OP09-077', 'OP09-077', 'Gum-Gum (Premium Card Collection)', 21)] };
  const r = run(w).file;
  assert.deepEqual([P(r, 'op1:OP-09:OP09-077').en.p, P(r, 'op1:OP-09:OP09-077').en.q], [60, 'confirmed']);
  const promo = P(r, 'op1:PROMO:OP09-077:premium-card-collection').en;
  assert.deepEqual([promo.p, promo.q], [61, 'estimated']); // the regular card's product is never the promo's
  // reprint: one printing, one product → confirmed; two printings, two products → unlinked (no rank for reprints)
  const rp = { singles: [single(70, 'OP01-120', 6), single(71, 'OP01-120', 6), single(72, 'OP01-001', 6), single(74, 'PRB01-001', 6)], guide: [g(70, 2), g(71, 1250), g(72, 1), g(74, 1)],
    sets: { 'PRB-01': [opt('PRB-01', 'PRB01-001', 'PRB01-001', 'Sanji', 1), opt('PRB-01', 'OP01-001', 'OP01-001_r1', 'Zoro (Reprint)', 1), opt('PRB-01', 'OP01-120', 'OP01-120_p7', 'Shanks (Reprint)', 2.4), opt('PRB-01', 'OP01-120', 'OP01-120_r2', 'Shanks (Manga)', 1250)] } };
  const rr = run(rp);
  const zoro = P(rr.file, 'op1:PRB-01:OP01-001_r1:reprint').en;
  assert.deepEqual([zoro.p, zoro.q], [72, 'confirmed']);
  assert.equal(P(rr.file, 'op1:PRB-01:OP01-120_r2:manga').en, undefined);
  assert.ok(rr.report.unmatched.some((u) => u.cat === 'reprint' && /not one-to-one/.test(u.why)));
});

test('P-001 shaped promo group (more prints than products) is entirely unlinked', () => {
  const promos = Array.from({ length: 13 }, (_, i) => opt('P', 'P-001', `P-001_pr${i}`, `Luffy (Event ${i})`, i * 10 + 5));
  const singles = Array.from({ length: 12 }, (_, i) => single(100 + i, 'P-001', 4));
  const { file } = run({ singles, guide: singles.map((s, i) => g(s.idProduct, i + 1)), sets: {}, promos });
  assert.equal(Object.values(file.printings).filter((p) => p.en || p.ja).length, 0);
});

// ---- stability
test('a link is frozen: price moves, even ones that would flip the ranking, change nothing but the rows', () => {
  const day1 = run(BASE());
  const w = BASE();
  w.guide = w.guide.map((x) => (x.idProduct === 20 ? g(20, 5000) : x.idProduct === 22 ? g(22, 2) : x)); // would re-rank 20 and 22
  const day2 = run({ ...w, previous: clone(day1.file), today: '2026-12-15' });
  for (const [pid, p] of Object.entries(day1.file.printings)) for (const l of ['en', 'ja']) {
    assert.deepEqual(day2.file.printings[pid][l] && { ...day2.file.printings[pid][l], r: 0 }, p[l] && { ...p[l], r: 0 });
  }
  assert.equal(P(day2.file, 'op1:OP-01:OP01-120').en.p, 20);
  assert.equal(P(day2.file, 'op1:OP-01:OP01-120').en.since, '2026-12-14');
  assert.equal(P(day2.file, 'op1:OP-01:OP01-120').en.r[0], 5000); // the price itself is today's
  assert.equal(day2.report.new.length, 0);
  assert.equal(P(day2.file, 'op1:OP-01:OP01-120').first, '2026-12-14');
});

test('the file does not depend on the order of any input, nor on key order of the memory', () => {
  const day1 = run(BASE());
  const ref = JSON.stringify(run({ ...BASE(), previous: clone(day1.file), today: '2026-12-15' }).file);
  for (let seed = 1; seed <= 20; seed++) {
    const r = rng(seed), w = BASE();
    const sets = Object.fromEntries(shuffled(Object.entries(w.sets), r).map(([k, v]) => [k, shuffled(v, r)]));
    const prev = clone(day1.file); prev.printings = Object.fromEntries(shuffled(Object.entries(prev.printings), r));
    const out = run({ singles: shuffled(w.singles, r), guide: shuffled(w.guide, r), sets, promos: shuffled(w.promos, r), previous: prev, today: '2026-12-15' });
    assert.equal(JSON.stringify(out.file), ref, `seed ${seed}`);
    // and a first build from scratch is order-independent too
    assert.equal(JSON.stringify(run({ singles: shuffled(w.singles, r), guide: shuffled(w.guide, r), sets, promos: shuffled(w.promos, r) }).file), JSON.stringify(day1.file), `fresh ${seed}`);
  }
});

test('nothing it is given is changed (the legacy tables are built from the same data)', () => {
  const deepFreeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); } return o; };
  const w = deepFreeze(BASE());
  const index = deepFreeze(indexOnePiece(w.singles, NON));
  const catalog = catalogue({ sets: w.sets, promos: w.promos });
  assert.doesNotThrow(() => buildPrintings({ catalog, lookups: productLookups(index), products: productCodes(w.singles), guide: new Map(w.guide.map((x) => [x.idProduct, x])), deps, today: '2026-12-14', updated: 'x' }));
});

test('a renamed version label is not guessed; a reviewed alias carries the frozen links over', () => {
  const day1 = run(BASE());
  const renamed = BASE();
  renamed.sets['OP-01'][2] = opt('OP-01', 'OP01-120', 'OP01-120_p1', 'Shanks (Alternate Art)', 70.43);
  const newPid = 'op1:OP-01:OP01-120_p1:alternate-art';
  const noAlias = run({ ...renamed, previous: clone(day1.file), today: '2026-12-15' });
  assert.equal(P(noAlias.file, PARALLEL).gone, '2026-12-15');
  assert.equal(P(noAlias.file, PARALLEL).en.p, 21); // the app that holds the old pid still prices it
  assert.equal(P(noAlias.file, newPid).en, undefined); // nothing inferred across the rename
  assert.deepEqual(noAlias.report.renameCandidates, [{ was: PARALLEL, maybe: [newPid] }]);
  const withAlias = run({ ...renamed, previous: clone(day1.file), aliases: { [PARALLEL]: newPid }, today: '2026-12-15' });
  assert.equal(P(withAlias.file, PARALLEL), undefined);
  const inherited = P(withAlias.file, newPid);
  assert.deepEqual([inherited.en.p, inherited.en.m, inherited.en.since, inherited.first], [21, 'rank', '2026-12-14', '2026-12-14']);
  assert.deepEqual(withAlias.file.aliases, { [PARALLEL]: newPid });
  // a dead target, a cycle, and a chain
  const bad = run({ ...BASE(), aliases: { 'op1:x:a': 'op1:x:b', 'op1:x:b': 'op1:x:a', [PARALLEL]: 'op1:OP-01:nope' }, previous: clone(day1.file) });
  assert.equal(bad.report.orphanAliases.length, 3);
  const chain = run({ ...renamed, previous: clone(day1.file), aliases: { 'op1:OP-01:OLD': PARALLEL, [PARALLEL]: newPid }, today: '2026-12-15' });
  assert.equal(chain.file.aliases['op1:OP-01:OLD'], newPid);
});

test('a renumbered promo is flagged for review, never merged', () => {
  const day1 = run(BASE());
  const w = BASE();
  w.promos[0] = opt('P', 'P-001', 'P-001_pr9', 'Luffy (Store Trophy)', 1525);
  const day2 = run({ ...w, previous: clone(day1.file), today: '2026-12-15' });
  assert.deepEqual(day2.report.renameCandidates.map((c) => c.was), [TROPHY]);
  assert.ok(P(day2.file, TROPHY).gone);
  assert.ok(P(day2.file, 'op1:PROMO:P-001_pr9:store-trophy'));
});

test('a product missing for a while keeps its link; after the grace period it is freed', () => {
  const day1 = run(BASE());
  const without = (w, id) => ({ ...w, singles: w.singles.filter((s) => s.idProduct !== id), guide: w.guide.filter((x) => x.idProduct !== id) });
  const d2 = run({ ...without(BASE(), 21), previous: clone(day1.file), today: '2026-12-15' });
  const link = P(d2.file, PARALLEL).en;
  assert.deepEqual([link.p, link.lost, link.r], [21, '2026-12-15', [null, null, null, null, null]]);
  assert.equal(d2.report.lost.length, 1);
  // back again: the mark goes, the link and its day stay
  const d3 = run({ ...BASE(), previous: clone(d2.file), today: '2026-12-16' });
  const back = P(d3.file, PARALLEL).en;
  assert.deepEqual([back.p, back.lost, back.since, back.r[0]], [21, undefined, '2026-12-14', 70]);
  // gone for good
  const late = run({ ...without(BASE(), 21), previous: clone(d2.file), today: '2027-02-01' });
  assert.equal(late.report.expired.length, 1);
  assert.equal(P(late.file, PARALLEL).en, undefined); // freed; the others are not re-paired by elimination
  // a product that changed its card code is not the same product
  const moved = { ...BASE(), singles: BASE().singles.map((s) => (s.idProduct === 21 ? { ...s, name: 'Card (OP02-005)' } : s)) };
  assert.equal(run({ ...moved, previous: clone(day1.file), today: '2026-12-15' }).report.lost.length, 1);
});

test('a printing OPTCG stops listing is carried; aged only when its source was read; dropped after the retention', () => {
  const day1 = run(BASE());
  const w = BASE();
  w.sets['OP-01'] = w.sets['OP-01'].slice(0, 3); // the Manga record vanished
  const d2 = run({ ...w, previous: clone(day1.file), today: '2026-12-15' });
  assert.equal(P(d2.file, MANGA).gone, '2026-12-15');
  assert.equal(P(d2.file, MANGA).en.p, 22);
  assert.ok(!d2.report.unmatched.some((u) => u.pid === MANGA)); // gone printings are not "unmatched"
  // the set could not be read at all today: nothing ages, nothing is lost
  const d3 = run({ ...w, sets: { 'OP-01': null }, previous: clone(day1.file), today: '2026-12-15' });
  assert.equal(P(d3.file, MANGA).gone, undefined);
  assert.equal(P(d3.file, 'op1:OP-01:OP01-001').en.p, 10);
  assert.equal(d3.report.gone.length, 0);
  // the production shape: a set that failed to load is simply left out of `sets` (null entries are dropped by the build); other sets are still aged
  const d4 = run({ ...w, sets: { 'OP-09': [opt('OP-09', 'OP09-077', 'OP09-077', 'Gum-Gum', 1)] }, previous: clone(day1.file), today: '2026-12-15' });
  assert.equal(P(d4.file, MANGA).gone, undefined);
  assert.equal(d4.report.gone.length, 0);
  assert.equal(P(d4.file, 'op1:OP-01:OP01-001').en.p, 10);
  // the list is keyed by something other than the records' set_id (a deck listed under its own id): the records still say what was read
  const keyed = run({ ...w, sets: { 'deck-key': w.sets['OP-01'] }, previous: clone(day1.file), today: '2026-12-15' });
  assert.equal(P(keyed.file, MANGA).gone, '2026-12-15');
  // long gone
  const old = clone(d2.file); old.printings[MANGA].gone = '2026-01-01';
  const d5 = run({ ...w, previous: old, today: '2026-12-15' });
  assert.ok(KEEP_GONE_DAYS < 345);
  assert.deepEqual(d5.report.dropped, [MANGA]);
  assert.equal(P(d5.file, MANGA), undefined);
});

test('a failed build day: OPTCG not read at all keeps every link and refreshes prices only', () => {
  const day1 = run(BASE());
  const w = BASE();
  w.guide = w.guide.map((x) => ({ ...x, trend: x.trend * 2 }));
  const d2 = run({ ...w, sets: {}, promos: null, previous: clone(day1.file), today: '2026-12-15' });
  assert.deepEqual(Object.keys(d2.file.printings), Object.keys(day1.file.printings));
  for (const [pid, p] of Object.entries(d2.file.printings)) {
    assert.equal(p.gone, undefined, pid);
    for (const l of ['en', 'ja']) if (p[l]) { assert.equal(p[l].p, day1.file.printings[pid][l].p); assert.equal(p[l].r[0], day1.file.printings[pid][l].r[0] * 2); }
  }
  assert.equal(d2.report.new.length, 0);
});

test('a previous file in another format is not used', () => {
  assert.equal(readablePrevious({ version: 99, printings: {} }), null);
  assert.equal(readablePrevious(null), null);
  assert.equal(readablePrevious({ version: 1 }), null);
  assert.ok(readablePrevious({ version: 1, printings: {} }));
});

// ---- pins and priorities
test('a pin beats frozen estimates; conflicting or dangling pins are refused; removing a pin keeps the link but not the confirmation', () => {
  const day1 = run(BASE());
  const pinned = run({ ...BASE(), previous: clone(day1.file), pins: { [TROPHY]: { en: 41, note: 'checked' } }, today: '2026-12-15' });
  assert.deepEqual([P(pinned.file, TROPHY).en.p, P(pinned.file, TROPHY).en.q, P(pinned.file, TROPHY).en.m], [41, 'confirmed', 'pin']);
  // a pin takes the product from another printing's frozen estimate
  const holder = Object.keys(day1.file.printings).find((k) => day1.file.printings[k].en?.p === 20);
  const over = run({ ...BASE(), previous: clone(day1.file), pins: { [PARALLEL]: { en: 20 } }, today: '2026-12-15' });
  assert.equal(P(over.file, PARALLEL).en.p, 20);
  assert.equal(P(over.file, holder).en, undefined);
  assert.ok(over.report.conflicts.some((c) => new RegExp(`product 20 is pinned to ${PARALLEL}`).test(c)));
  // the same product pinned twice: neither
  const both = run({ ...BASE(), pins: { [TROPHY]: { en: 41 }, [GIFT]: { en: 41 } } });
  assert.equal(P(both.file, TROPHY).en, undefined);
  assert.equal(both.report.conflicts.length, 1);
  // a product that does not exist, a pid that does not exist
  const dangling = run({ ...BASE(), pins: { [TROPHY]: { en: 999999 }, 'op1:PROMO:nothing': { en: 41 } } });
  assert.equal(dangling.report.orphanPins.length, 2);
  // the pin goes away: the link stays frozen, honestly downgraded
  const unpinned = run({ ...BASE(), previous: clone(pinned.file), today: '2026-12-16' });
  assert.deepEqual([P(unpinned.file, TROPHY).en.p, P(unpinned.file, TROPHY).en.q, P(unpinned.file, TROPHY).en.m], [41, 'estimated', 'unpinned']);
  // a pin follows a reviewed alias
  const aliased = run({ ...BASE(), pins: { 'op1:PROMO:P-001_old': { en: 41 } }, aliases: { 'op1:PROMO:P-001_old': TROPHY } });
  assert.equal(P(aliased.file, TROPHY).en.p, 41);
  // an unreviewed duplicate listing takes no pin
  const dup = run({ singles: [single(50, 'ST25-001', 1), single(51, 'ST25-001', 1)], guide: [g(50, 1), g(51, 2)], sets: { 'ST-25': [opt('ST-25', 'ST25-001', 'ST25-001', 'A', 1), opt('ST-25', 'ST25-001', 'ST25-001', 'A', 1)] }, pins: { 'op1:ST-25:ST25-001': { en: 50 } } });
  assert.equal(P(dup.file, 'op1:ST-25:ST25-001').en, undefined);
});

test('the unmatched list puts prioritised printings first, then the dearest by OPTCG USD', () => {
  const { report } = run({ ...BASE(), priority: [GIFT] });
  const promos = report.unmatched.filter((u) => u.lang === 'en' && u.cat === 'promo');
  assert.equal(promos[0].pid, GIFT);
  assert.equal(promos[0].priority, true);
  assert.equal(promos[1].pid, TROPHY);
});

test('the file keeps the OPTCG record, links with their evidence, and stays small', () => {
  const { file } = run(BASE());
  assert.equal(file.version, 1);
  const p = P(file, PARALLEL);
  assert.deepEqual(Object.keys(p).sort(), ['cat', 'en', 'first', 'img', 'ja', 'name', 'seen', 'usd']);
  assert.deepEqual(Object.keys(p.en).sort(), ['m', 'p', 'q', 'r', 'since']);
  assert.deepEqual(Object.keys(p.ja).sort(), ['ev', 'm', 'p', 'q', 'r', 'since']);
  assert.ok(JSON.stringify(file).length < 4000);
});

// ---- permanent history, restoration, contradictions
test('the ledger keeps every link and alias, whatever the active file forgets', () => {
  const day1 = run(BASE());
  assert.equal(readableHistory(day1.history).version, 1);
  const ledger = (h, pid, l = 'en') => h.links[pid][l];
  assert.deepEqual(ledger(day1.history, PARALLEL).map((e) => [e.p, e.q, e.m, e.since, e.end]), [[21, 'estimated', 'rank', '2026-12-14', undefined]]);
  // a product freed after the grace period: the link leaves the active file, not the ledger
  const without = { ...BASE(), singles: BASE().singles.filter((x) => x.idProduct !== 21), guide: BASE().guide.filter((x) => x.idProduct !== 21) };
  const d2 = run({ ...without, previous: clone(day1.file), history: clone(day1.history), today: '2026-12-15' });
  const late = run({ ...without, previous: clone(d2.file), history: clone(d2.history), today: '2027-02-01' });
  assert.equal(P(late.file, PARALLEL).en, undefined);
  assert.deepEqual(ledger(late.history, PARALLEL).map((e) => [e.p, e.end, e.why]), [[21, '2027-02-01', 'link freed']]);
  // a printing dropped after the retention: kept in `retired`, its links stay closed in the ledger
  const w = BASE(); w.sets['OP-01'] = w.sets['OP-01'].slice(0, 3);
  const g1 = run({ ...w, previous: clone(day1.file), history: clone(day1.history), today: '2026-12-15' });
  const old = clone(g1.file); old.printings[MANGA].gone = '2026-01-01';
  const dropped = run({ ...w, previous: old, history: clone(g1.history), today: '2026-12-16' });
  assert.equal(P(dropped.file, MANGA), undefined);
  assert.deepEqual([dropped.history.retired[MANGA].img, dropped.history.retired[MANGA].retired], ['OP01-120_p2', '2026-12-16']);
  assert.deepEqual(ledger(dropped.history, MANGA).map((e) => [e.p, e.end, e.why]), [[22, '2026-12-16', 'printing left the catalogue']]);
  // an alias written once stays, even when the reviewed file no longer lists it
  const renamed = BASE(); renamed.sets['OP-01'][2] = opt('OP-01', 'OP01-120', 'OP01-120_p1', 'Shanks (Alternate Art)', 70.43);
  const newPid = 'op1:OP-01:OP01-120_p1:alternate-art';
  const a1 = run({ ...renamed, previous: clone(day1.file), history: clone(day1.history), aliases: { [PARALLEL]: newPid }, today: '2026-12-15' });
  assert.equal(ledger(a1.history, PARALLEL)[0].why, 'renamed');
  const a2 = run({ ...renamed, previous: clone(a1.file), history: clone(a1.history), aliases: {}, today: '2026-12-16' });
  assert.deepEqual(a2.file.aliases, { [PARALLEL]: newPid });
  assert.equal(P(a2.file, newPid).en.p, 21);
  // nothing changes in the ledger when nothing changes in the world
  const again = run({ ...BASE(), previous: clone(day1.file), history: clone(day1.history), today: '2026-12-15' });
  assert.deepEqual({ ...again.history, updated: 0 }, { ...day1.history, updated: 0 });
  assert.equal(readableHistory({ version: 9, links: {} }), null);
  assert.equal(readableHistory(null), null);
});

test('a printing that comes back takes its old product again, never one that is taken', () => {
  const day1 = run(BASE());
  const w = BASE(); w.sets['OP-01'] = w.sets['OP-01'].slice(0, 3);
  const old = clone(run({ ...w, previous: clone(day1.file), history: clone(day1.history), today: '2026-12-15' }).file);
  old.printings[MANGA].gone = '2026-01-01';
  const gone = run({ ...w, previous: old, history: clone(day1.history), today: '2026-12-16' });
  assert.equal(P(gone.file, MANGA), undefined);
  // back in OPTCG, with a new file that has lost the old link (the ledger remembers)
  const back = run({ ...BASE(), previous: clone(gone.file), history: clone(gone.history), today: '2026-12-17' });
  assert.deepEqual([P(back.file, MANGA).en.p, P(back.file, MANGA).en.m, P(back.file, MANGA).en.q], [22, 'restored', 'estimated']);
  assert.deepEqual(back.report.restored.filter((x) => x.includes(MANGA)).map((x) => x.split(' ')[1]), ['en', 'ja']);
  // the product is taken by another printing's pin: not restored
  const taken = run({ ...BASE(), previous: clone(gone.file), history: clone(gone.history), pins: { [PARALLEL]: { en: 22 } }, today: '2026-12-17' });
  assert.equal(P(taken.file, MANGA).en, undefined);
  assert.equal(P(taken.file, PARALLEL).en.p, 22);
});

test('contradicting estimated links are flagged, and not one of them is changed', () => {
  const day1 = run(BASE());
  assert.deepEqual(day1.report.contradictions, []);
  // today the products' prices cross: version 1 (USD 70) is now cheaper than the normal card (USD 4.56), and the manga ratio is far off
  const w = BASE();
  w.guide = w.guide.map((x) => (x.idProduct === 20 ? g(20, 90) : x.idProduct === 21 ? g(21, 4) : x.idProduct === 22 ? g(22, 20) : x));
  const day2 = run({ ...w, previous: clone(day1.file), history: clone(day1.history), today: '2026-12-15' });
  for (const pid of Object.keys(day1.file.printings)) for (const l of ['en', 'ja']) assert.equal(day2.file.printings[pid][l]?.p, day1.file.printings[pid][l]?.p);
  const kinds = day2.report.contradictions.map((c) => c.kind);
  assert.ok(kinds.includes('order'), 'order');
  assert.ok(kinds.includes('ratio'), 'ratio');
  assert.ok(day2.report.contradictions.every((c) => c.lang === 'en'));
  // confirmed links are never flagged, and cheap cards are too noisy to flag
  assert.deepEqual(contradictions({ a: { img: 'X-001', cat: 'standard', usd: 0.2, en: { p: 1, q: 'estimated' } }, b: { img: 'X-001_p1', cat: 'alternate', usd: 0.4, en: { p: 2, q: 'estimated' } } }, (id) => ({ 1: 0.4, 2: 0.2 })[id]), []);
});

test('the ids are the ones the app makes (shared golden list, also checked by the app repository)', () => {
  const { records } = JSON.parse(readFileSync(new URL('./fixtures/printingIds.json', import.meta.url), 'utf8'));
  assert.ok(records.length >= 30);
  for (const r of records) assert.equal(pidOf(r, !r.set_id.includes('-')), r.pid, r.card_name);
  // and the app's rule for a promo (a set id with no hyphen) is the same as the list it came from
  assert.ok(records.some((r) => r.pid.startsWith('op1:PROMO:')) && records.some((r) => !r.pid.startsWith('op1:PROMO:')));
});

// ---- Japanese and Asia markets (Phase 2A-4)
import { rankPairMarket } from './printings.mjs';
const NON_ASIA = [...NON, { idExpansion: 20, name: 'New Set Booster' }, { idExpansion: 21, name: 'New Set Booster (Asia Region Legal)' }, { idExpansion: 22, name: 'Other Booster (Asia Region Lega)' }, { idExpansion: 23, name: 'Other Booster' }];
const asiaWorld = (extra = {}) => ({
  singles: [single(300, 'OP20-001', 20), single(301, 'OP20-001', 20), single(302, 'OP20-001', 21), single(303, 'OP20-001', 21),
    single(310, 'OP21-001', 23), single(311, 'OP21-001', 22)],
  guide: [g(300, 2), g(301, 40), g(302, 1), g(303, 18), g(310, 5), g(311, 3)],
  sets: { 'OP-20': [opt('OP-20', 'OP20-001', 'OP20-001', 'Hero', 3), opt('OP-20', 'OP20-001', 'OP20-001_p1', 'Hero (Parallel)', 45)], 'OP-21': [opt('OP-21', 'OP21-001', 'OP21-001', 'Other', 6)] },
  nonsingles: NON_ASIA, ...extra,
});

test('Asia Region Legal products go to their own slot, flagged apart from the Non-English (ja) market', () => {
  const { file, report } = run(asiaWorld());
  const hero = P(file, 'op1:OP-20:OP20-001'), par = P(file, 'op1:OP-20:OP20-001_p1:parallel');
  assert.deepEqual([hero.en.p, par.en.p], [300, 301]);
  assert.equal(hero.ja, undefined); // no Non-English expansion for this set: Asia is not quietly called Japanese
  assert.deepEqual([hero.as.p, par.as.p, hero.as.q, hero.as.m, hero.as.ev], [302, 303, 'estimated', 'rank', 'usd']);
  // Cardmarket's spelling mistake ("Lega") does not turn an Asia expansion into an English one
  assert.deepEqual([P(file, 'op1:OP-21:OP21-001').en.p, P(file, 'op1:OP-21:OP21-001').as.p], [310, 311]);
  // no Asia expansion at all is not reported as a gap
  const none = run(BASE());
  assert.equal(none.report.counts.as, undefined);
  assert.ok(none.report.unmatched.every((u) => u.lang !== 'as'));
  assert.equal(report.counts.as.standard.estimated, 2);
});

test('a link that exists is never replaced by a new rank pairing, and a pin still wins', () => {
  const day1 = run(asiaWorld());
  // the Asia products' prices cross today: a fresh pairing would swap them, the frozen links stay
  const crossed = asiaWorld(); crossed.guide = crossed.guide.map((x) => (x.idProduct === 302 ? g(302, 20) : x.idProduct === 303 ? g(303, 1) : x));
  const d2 = run({ ...crossed, previous: clone(day1.file), history: clone(day1.history), today: '2026-12-15' });
  assert.deepEqual([P(d2.file, 'op1:OP-20:OP20-001').as.p, P(d2.file, 'op1:OP-20:OP20-001_p1:parallel').as.p], [302, 303]);
  const pinned = run({ ...asiaWorld(), pins: { 'op1:OP-20:OP20-001': { as: 303 } } });
  assert.deepEqual([P(pinned.file, 'op1:OP-20:OP20-001').as.p, P(pinned.file, 'op1:OP-20:OP20-001').as.q], [303, 'confirmed']);
});

test('no rank pairing in the Japanese market for promos or reprints, even when the counts are equal', () => {
  const w = { singles: [single(400, 'OP01-050', 1), single(401, 'OP01-050', 2), single(402, 'OP01-050', 2)], guide: [g(400, 3), g(401, 2), g(402, 20)],
    sets: { 'OP-01': [opt('OP-01', 'OP01-050', 'OP01-050', 'Card', 3)], 'PRB-01': [opt('PRB-01', 'OP01-050', 'OP01-050_p1', 'Card (Reprint)', 9), opt('PRB-01', 'OP01-050', 'OP01-050_p2', 'Card (Reprint) (SP)', 90)] } };
  const { file } = run(w);
  assert.equal(P(file, 'op1:PRB-01:OP01-050_p1:reprint').ja, undefined);
  assert.equal(P(file, 'op1:PRB-01:OP01-050_p2:reprint-sp').ja, undefined);
});

test('rankPairMarket: USD evidence, cross-market evidence, and the English order as a veto', () => {
  const pr = (pid, usd) => ({ pid, usd });
  const eur = (x) => (id) => x[id];
  const a = pr('a', 4), b = pr('b', 60), c = pr('c', 1000);
  // within 4x of USD: accepted on USD alone
  assert.equal(rankPairMarket([a, b, c], [1, 2, 3], eur({ 1: 3, 2: 50, 3: 900 })).ev, 'usd');
  // a market at about a tenth of USD: far from USD, consistent with itself, and the English products order the same way
  const cheap = eur({ 1: 0.4, 2: 6, 3: 100 });
  assert.equal(rankPairMarket([a, b, c], [1, 2, 3], cheap).why, 'prices far from OPTCG and no English products to check the order');
  const r = rankPairMarket([a, b, c], [1, 2, 3], cheap, (pid) => ({ a: 3, b: 50, c: 900 })[pid]);
  assert.equal(r.ev, 'cross-market');
  assert.deepEqual(r.pairs.map(([p, id]) => [p.pid, id]), [['a', 1], ['b', 2], ['c', 3]]);
  // the English products order the printings the other way: vetoed, even when the USD gate would pass
  assert.match(rankPairMarket([a, b, c], [1, 2, 3], eur({ 1: 3, 2: 50, 3: 900 }), (pid) => ({ a: 50, b: 3, c: 900 })[pid]).why, /English products order/);
  // prices too close on either side
  assert.match(rankPairMarket([a, pr('b', 4.5)], [1, 2], eur({ 1: 3, 2: 50 })).why, /too close/);
  assert.match(rankPairMarket([a, b], [1], eur({ 1: 3 })).why, /counts/);
  // a market whose spread is not its own level (one pair far off the rest): refused
  assert.match(rankPairMarket([a, b, c], [1, 2, 3], eur({ 1: 0.4, 2: 6, 3: 3000 }), (pid) => ({ a: 3, b: 50, c: 900 })[pid]).why, /too far apart/);
});

test('a link whose product is sold in another market than its slot is freed and matched again, unless pinned (then reported)', () => {
  const w = asiaWorld();
  const first = run(w);
  // yesterday's English link of the parallel points at an Asia product (as an old classification could have left it)
  const prev = clone(first.file); prev.printings['op1:OP-20:OP20-001_p1:parallel'].en = { ...prev.printings['op1:OP-20:OP20-001_p1:parallel'].en, p: 303 };
  const marketOf = (id) => (id >= 302 && id <= 303 ? 'as' : id >= 300 && id <= 301 ? 'en' : null);
  const { file, report } = buildPrintings({ catalog: catalogue({ sets: w.sets, promos: [] }), lookups: productLookups(indexOnePiece(w.singles, w.nonsingles)), products: productCodes(w.singles), guide: new Map(w.guide.map((x) => [x.idProduct, x])), previous: prev, history: null, pins: {}, aliases: {}, priority: [], deps: { ...deps, marketOf }, today: '2026-12-15', updated: '2026-12-15' });
  // not pinned: the link is freed, reported, and matched again with the English products
  assert.notEqual(P(file, 'op1:OP-20:OP20-001_p1:parallel').en?.p, 303);
  assert.deepEqual(report.wrongMarket, ['op1:OP-20:OP20-001_p1:parallel en 303 (as)']);
  // a pin is how a person decides: kept, and reported with the right candidates
  const pinned = buildPrintings({ catalog: catalogue({ sets: w.sets, promos: [] }), lookups: productLookups(indexOnePiece(w.singles, w.nonsingles)), products: productCodes(w.singles), guide: new Map(w.guide.map((x) => [x.idProduct, x])), previous: prev, history: null, pins: { 'op1:OP-20:OP20-001_p1:parallel': { en: 303 } }, aliases: {}, priority: [], deps: { ...deps, marketOf }, today: '2026-12-15', updated: '2026-12-15' });
  assert.equal(P(pinned.file, 'op1:OP-20:OP20-001_p1:parallel').en.p, 303);
  assert.deepEqual(pinned.report.marketMismatch.map((x) => [x.pid, x.slot, x.product, x.sold]), [['op1:OP-20:OP20-001_p1:parallel', 'en', 303, 'as']]);
  // kept for review, but a structurally contradicted pin is not a confirmation: estimated, flagged, and listed as a structural contradiction
  assert.deepEqual([P(pinned.file, 'op1:OP-20:OP20-001_p1:parallel').en.q, P(pinned.file, 'op1:OP-20:OP20-001_p1:parallel').en.x, P(pinned.file, 'op1:OP-20:OP20-001_p1:parallel').en.m], ['estimated', 'market', 'pin']);
  assert.deepEqual(pinned.report.pinChecks.structural.map((x) => [x.kind, x.refused]).sort(), [['expansion', false], ['market', false]]); // a product of another market is also outside the expansions that sell this scope
});

test('the language of a Non-English or Asia link is uncertain unless a pin says someone verified it', () => {
  const plain = run(BASE()).file;
  assert.equal(P(plain, 'op1:OP-01:OP01-001').ja.lv, undefined);
  const pinned = run({ ...BASE(), pins: { 'op1:OP-01:OP01-001': { ja: 11, langVerified: ['ja'] } } }).file;
  assert.deepEqual([P(pinned, 'op1:OP-01:OP01-001').ja.q, P(pinned, 'op1:OP-01:OP01-001').ja.lv], ['confirmed', 1]);
  assert.equal(P(pinned, 'op1:OP-01:OP01-001').en.lv, undefined); // English needs no such mark
});

test('own products fall back to another expansion of the same release when the main one lacks the code', () => {
  const singles = [
    ...Array.from({ length: 40 }, (_, i) => ({ idProduct: 100 + i, name: `C (EB04-${String(i + 1).padStart(3, '0')})`, idExpansion: 2 })),
    ...Array.from({ length: 20 }, (_, i) => ({ idProduct: 200 + i, name: `C (EB04-${String(i + 41).padStart(3, '0')})`, idExpansion: 1 })),
    ...Array.from({ length: 100 }, (_, i) => ({ idProduct: 900 + i, name: `F (OP14-${String(i + 1).padStart(3, '0')})`, idExpansion: 1 })),
  ];
  const nonsingles = [{ idExpansion: 1, name: 'B2' }, { idExpansion: 2, name: 'B1' }];
  const L = productLookups(indexOnePiece(singles, nonsingles));
  assert.deepEqual(L.own('EB04-001', 'en'), [100]);
  assert.deepEqual(L.own('EB04-045', 'en'), [204]);
  assert.deepEqual(L.own('EB04-099', 'en'), []);
});

test('a pin keeps who checked it and how, on the link and in the permanent ledger; pinned links are checked against today\'s prices too (reported, never changed)', () => {
  const pin = { en: 41, by: 'owner', method: 'artwork', verified: '2026-12-18', note: 'x' };
  const day1 = run({ ...BASE(), pins: { [TROPHY]: pin } });
  assert.deepEqual(P(day1.file, TROPHY).en.pv, { by: 'owner', method: 'artwork', on: '2026-12-18' });
  assert.deepEqual(day1.history.links[TROPHY].en[0].pv, { by: 'owner', method: 'artwork', on: '2026-12-18' });
  // a pin without provenance fields has no pv
  assert.equal(P(run({ ...BASE(), pins: { [TROPHY]: { en: 41, note: 'checked' } } }).file, TROPHY).en.pv, undefined);
  // two printings of one code and set, USD clearly ordered one way and the pinned products' EUR the other: reported with pinned: true, links unchanged
  const links = { a: { img: 'X-001', cat: 'standard', usd: 2, en: { p: 1, q: 'confirmed', m: 'pin' } }, b: { img: 'X-001_p1', cat: 'alternate', usd: 4, en: { p: 2, q: 'confirmed', m: 'pin' } } };
  const found = contradictions(links, (id) => ({ 1: 4, 2: 2 })[id]);
  assert.deepEqual(found.map((c) => [c.kind, c.pinned]), [['order', true]]);
  // two structure-confirmed (sole) links are still not second-guessed
  assert.deepEqual(contradictions({ a: { ...links.a, en: { p: 1, q: 'confirmed', m: 'sole' } }, b: { ...links.b, en: { p: 2, q: 'confirmed', m: 'sole' } } }, (id) => ({ 1: 4, 2: 2 })[id]), []);
});

test('pin validation: a wrong card code is refused, a duplicate claim is refused, an expansion or market mismatch is reported and kept, price order is only a warning', () => {
  const b = BASE();
  // product 21 belongs to another card code than the trophy printing
  const wrong = run({ ...b, pins: { [TROPHY]: { en: 21 } } });
  assert.deepEqual(wrong.report.pinChecks.structural.map((x) => [x.kind, x.pid, x.refused]), [['code', TROPHY, true]]);
  assert.equal(P(wrong.file, TROPHY).en?.m === 'pin', false);
  // the same product pinned to two printings
  const dup = run({ ...b, pins: { [TROPHY]: { en: 41 }, [GIFT]: { en: 41 } } });
  assert.ok(dup.report.pinChecks.structural.some((x) => x.kind === 'duplicate-claim' && x.refused && x.product === 41));
  // a clean pin raises nothing
  const ok = run({ ...b, pins: { [TROPHY]: { en: 41 } } });
  assert.deepEqual(ok.report.pinChecks.structural, []);
  // the trophy's USD is far from the product's EUR: that is a warning about prices, in its own list
  assert.deepEqual(ok.report.pinChecks.warnings.map((x) => [x.kind, x.pinned]), [['ratio', true]]);
});

