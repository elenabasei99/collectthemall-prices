import test from 'node:test';
import assert from 'node:assert/strict';
import { aliasProblems, buildCard, buildPokemonPrintings, buildProductPrices, checkComplete, compactFile, manifestOf, productsOf, lookupPrint, packIds, parsePid, parseVariants, pidOf, slugOf, unpackIds } from './pokemonPrintings.mjs';

// Cardmarket's catalogue and guide for the fixtures: product → name and (normal, holo) prices
const PRODUCTS = { 273699: 'Charizard', 660224: 'Charizard', 273753: 'Pikachu', 660169: 'Pikachu', 660170: 'Pikachu', 275586: 'Pikachu', 362859: 'Pikachu',
  733596: 'Bulbasaur', 720365: 'Bulbasaur', 794908: 'Bulbasaur', 733598: 'Ivysaur', 835903: 'Mew', 836667: 'Mew', 836259: 'Mew', 836269: 'Mew', 274409: 'Mewtwo', 5: 'Other' };
const GUIDE = { 273699: [185.89, 123.63], 660224: [3096.21, 0], 273753: [4.97, 36.37], 660169: [170.95, 0], 660170: [373.93, 0], 275586: [398.2, 0], 362859: [13.78, 0],
  733596: [0.19, 0.42], 720365: [74.69, 0], 794908: [0, 11.21], 733598: [2.3, 0], 835903: [0.06, 0.09], 836667: [0.18, 0], 836259: [1.1, 0.58], 836269: [5, 4.92], 274409: [227.05, 48.89], 5: [1, 0] };
const lookups = { product: (id) => (PRODUCTS[id] ? { name: PRODUCTS[id] } : undefined), price: (id) => (GUIDE[id] ? { n: GUIDE[id][0] || null, h: GUIDE[id][1] || null } : undefined) };
const v = (type, cm, extra = {}) => ({ type, subtype: null, stamps: [], foil: null, size: null, cm, ...extra });
// a published price row: [idProduct, trend, avg30, avg, trendHolo, avg30Holo, versions, avg7, avg1, avg7Holo]
const row = (cm, versions = 'n') => [cm, (GUIDE[cm]?.[0] || null), null, null, (GUIDE[cm]?.[1] || null), null, versions, null, null, null];
const card = (id, name, variants, over = {}) => ({ id, set: id.slice(0, id.lastIndexOf('-')), localId: id.slice(id.lastIndexOf('-') + 1), name, variants, flags: null, ...over });
const build = (cards, legacy, over = {}) => buildPokemonPrintings({ families: { en: { cards, legacy }, ja: { cards: [], legacy: {} } }, lookups, today: '2026-12-15', updated: '2026-12-15', ...over });

// real variant lists (TCGdex, 2026-12-14)
const CHARIZARD = card('base1-4', 'Charizard', [v('holo', 273699, { subtype: 'unlimited' }), v('holo', 660224, { subtype: 'shadowless', stamps: ['1st-edition'] }), v('holo', 660224, { subtype: 'shadowless' }), v('holo', null, { subtype: '1999-2000-copyright' })]);
const PIKACHU = card('base1-58', 'Pikachu', [v('normal', 273753, { subtype: 'unlimited' }), v('normal', 660169, { subtype: 'shadowless', stamps: ['1st-edition'] }), v('normal', 660169, { subtype: 'shadowless' }),
  v('normal', 660170, { subtype: 'shadowless-red-cheek' }), v('normal', 660170, { subtype: 'shadowless-red-cheek', stamps: ['1st-edition'] }), v('normal', null, { subtype: '1999-2000-copyright' }), v('normal', 362859), v('normal', 275586, { subtype: 'unlimited', stamps: ['poketour-99'] })]);
const BULBASAUR = card('sv03.5-001', 'Bulbasaur', [v('normal', 733596), v('reverse', 733596), v('normal', 720365, { stamps: ['set-logo'] }), v('reverse', 794908, { foil: 'cosmos' })]);
const MEW = card('sv10.5b-001', 'Mew', [v('normal', 835903), v('reverse', 835903), v('holo', 836667, { foil: 'tinsel' }), v('reverse', 836259, { foil: 'pokeball' }), v('reverse', 836269, { foil: 'masterball' })]);
const MEWTWO = card('neo1-9', 'Mewtwo', [v('holo', 274409), v('holo', 274409, { stamps: ['1st-edition'] })]);
const legacyRows = { 'base1-4': row(273699, 'hf'), 'base1-58': row(273753, 'nf'), 'sv03.5-001': row(733596, 'nr'), 'sv10.5b-001': row(835903, 'nr'), 'neo1-9': row(274409, 'hf') };

test('TCGdex variant objects keep type, subtype, stamps, foil, size and product; older files only flags', () => {
  const text = `export default { variants: [ { type: 'reverse', foil: 'cosmos', stamp: ['set-logo','staff'], subtype: 'x', size: 'jumbo', thirdParty: { cardmarket: 794908 } }, { type: 'normal' } ] }`;
  assert.deepEqual(parseVariants(text).variants, [
    { type: 'reverse', subtype: 'x', stamps: ['set-logo', 'staff'], foil: 'cosmos', size: 'jumbo', cm: 794908 },
    { type: 'normal', subtype: null, stamps: [], foil: null, size: null, cm: null }]);
  assert.deepEqual(parseVariants(`export default { variants: { normal: true, holo: false, reverse: true } }`), { variants: [], cmCard: null, flags: ['normal', 'reverse'] });
  assert.deepEqual(parseVariants(`export default { name: {} }`), { variants: [], cmCard: null, flags: null });
});

test('print, finish, stamp and language are separate: the print id has no finish and no language, the family is in it', () => {
  assert.equal(slugOf(v('holo', 1, { subtype: 'shadowless', stamps: ['1st-edition'] })), 'shadowless.1st-edition');
  assert.equal(slugOf(v('reverse', 1, { foil: 'cosmos' })), '..cosmos');
  assert.equal(slugOf(v('normal', 1)), '');
  // a subtype and a stamp of the same word are different prints
  assert.notEqual(slugOf(v('normal', 1, { subtype: 'a' })), slugOf(v('normal', 1, { stamps: ['a'] })));
  assert.equal(pidOf('en', 'base1-4', 'shadowless'), 'pk1:en:base1-4:shadowless');
  assert.deepEqual(parsePid('pk1:ja:SV8a-190:..cosmos'), { family: 'ja', id: 'SV8a-190', slug: '..cosmos' });
  // stamps are sorted when read: the order TCGdex lists them in never changes the id
  assert.deepEqual(parseVariants(`variants: [ { type: 'normal', stamp: ['b','a'] } ]`).variants[0].stamps, ['a', 'b']);
});

test('PIDs are unique across families, also ignoring case; a clash inside a family is reported', () => {
  const same = (id) => card(id, 'Mew', [v('holo', 835903, { stamps: ['x'] })]);
  const { report } = buildPokemonPrintings({ families: { en: { cards: [same('A1-001')], legacy: {} }, ja: { cards: [same('A1-001')], legacy: {} } }, lookups, today: '2026-12-15', updated: 'u' });
  assert.deepEqual(report.pidCollisions, []); // the same id in two families (15 such ids exist) stays two PIDs
  const clash = buildPokemonPrintings({ families: { en: { cards: [same('sv1-001'), same('SV1-001')], legacy: {} }, ja: { cards: [], legacy: {} } }, lookups, today: '2026-12-15', updated: 'u' });
  assert.equal(clash.report.pidCollisions.length, 1);
});

test('shadowless Charizard (base1-4): the shadowless 1st edition shares a product with the shadowless print through the 1st edition filter', () => {
  const { file, report } = build([CHARIZARD], legacyRows);
  const e = file.prints['en:base1-4'];
  assert.deepEqual(e.p.map((p) => p.x), ['unlimited', 'shadowless.1st-edition', 'shadowless', '1999-2000-copyright']);
  assert.deepEqual(e.p[0].f.holo, { cm: 273699, col: 'n', flt: [], q: 'confirmed' });
  assert.deepEqual(e.p[2].f.holo, { cm: 660224, col: 'n', flt: [], q: 'confirmed' });
  assert.deepEqual(e.p[1].f.holo, { cm: 660224, col: 'n', flt: ['firstEd'], q: 'confirmed' });
  assert.equal(e.p[3].f.holo.q, 'none'); // TCGdex names no product for it
  assert.equal(e.lg, 'unlimited'); // what the published row prices today
  assert.deepEqual(report.legacyMismatch, []);
});

test('first edition: the legacy "firstEdition" maps to the stamped print with its finish; several stamped prints stay ambiguous; no stamped print is said so', () => {
  const { file, report } = build([CHARIZARD, PIKACHU, MEWTWO, card('neo2-9', 'Mew', [v('normal', 835903), v('normal', 836667, { foil: 'tinsel' })])], { ...legacyRows, 'neo2-9': row(835903, 'nf') });
  assert.deepEqual(file.prints['en:base1-4'].fe, { x: 'shadowless.1st-edition', f: 'holo' });
  assert.deepEqual(file.prints['en:base1-58'].fe, { amb: ['shadowless.1st-edition', 'shadowless-red-cheek.1st-edition'] });
  assert.deepEqual(file.prints['en:neo1-9'].fe, { x: '.1st-edition', f: 'holo' });
  assert.deepEqual(file.prints['en:neo1-9'].p[1].f.holo, { cm: 274409, col: 'n', flt: ['firstEd'], q: 'confirmed' }); // the same product as unlimited, as Cardmarket sells it
  assert.deepEqual(file.prints['en:neo2-9'].fe, { none: 1 }); // the legacy flag has no stamped print behind it (it came from TCGplayer): the card stays in the file, flagged
  assert.deepEqual(report.firstEdition, { mapped: 2, ambiguous: 1, noStamp: 1 });
});

test('stamped prints with their own product (set logo, Poké Tour) are separate prints with their own link; nothing is priced from the standard one', () => {
  const { file } = build([PIKACHU, BULBASAUR], legacyRows);
  const pika = file.prints['en:base1-58'].p;
  assert.deepEqual(pika.find((p) => p.x === 'unlimited.poketour-99').f.normal, { cm: 275586, col: 'n', flt: [], q: 'confirmed' });
  assert.equal(pika.find((p) => p.x === '').f.normal.cm, 362859);
  assert.deepEqual(file.prints['en:sv03.5-001'].p.find((p) => p.x === '.set-logo').f.normal, { cm: 720365, col: 'n', flt: [], q: 'confirmed' });
});

test('ordinary reverse holo: the print needs no entry; the reverse finish is the product\'s holo column with the reverse filter', () => {
  const ordinary = card('sv99-001', 'Bulbasaur', [v('normal', 733596), v('reverse', 733596)]);
  const { file, report } = build([ordinary], { 'sv99-001': row(733596, 'nr') });
  assert.equal(report.counts.en.single, 1);
  assert.equal(file.prints['en:sv99-001'], undefined);
  assert.deepEqual(lookupPrint(file, 'en', ordinary, { finish: 'reverse' }, row(733596, 'nr')), { status: 'single', pid: 'pk1:en:sv99-001', link: { cm: 733596, col: 'h', flt: ['reverse'] } });
  assert.deepEqual(lookupPrint(file, 'en', ordinary, { finish: 'normal' }, row(733596, 'nr')).link, { cm: 733596, col: null, flt: [] });
});

test('reverse prints on a product of their own: the column comes from the evidence (Cosmos: holo only; Poké Ball and Master Ball: both, so estimated with both values)', () => {
  const { file } = build([BULBASAUR, MEW], legacyRows);
  assert.deepEqual(file.prints['en:sv03.5-001'].p.find((p) => p.x === '..cosmos').f.reverse, { cm: 794908, col: 'h', flt: [], q: 'confirmed' });
  const mew = file.prints['en:sv10.5b-001'].p;
  assert.deepEqual(mew.find((p) => p.x === '..pokeball').f.reverse, { cm: 836259, col: null, flt: [], q: 'estimated', v: [1.1, 0.58] });
  assert.deepEqual(mew.find((p) => p.x === '..masterball').f.reverse, { cm: 836269, col: null, flt: [], q: 'estimated', v: [5, 4.92] });
  assert.deepEqual(mew.find((p) => p.x === '..tinsel').f.holo, { cm: 836667, col: 'n', flt: [], q: 'confirmed' });
  // the standard print's normal and reverse share a product: the reverse one is its holo column, filtered
  assert.deepEqual(mew.find((p) => p.x === '').f.reverse, { cm: 835903, col: 'h', flt: ['reverse'], q: 'confirmed' });
});

test('combined filters: a 1st edition reverse on a shared product asks for both filters', () => {
  const c = card('xy1-1', 'Mewtwo', [v('holo', 274409), v('reverse', 274409), v('holo', 274409, { stamps: ['1st-edition'] }), v('reverse', 274409, { stamps: ['1st-edition'] })]);
  const { file } = build([c], { 'xy1-1': row(274409, 'hrf') });
  const fe = file.prints['en:xy1-1'].p.find((p) => p.x === '.1st-edition').f;
  assert.deepEqual(fe.holo.flt, ['firstEd']);
  assert.deepEqual([...fe.reverse.flt].sort(), ['firstEd', 'reverse']);
  assert.equal(fe.reverse.col, 'h');
});

test('absence never means standard: every card has a status, a card in no list is absent', () => {
  const noData = card('sv1-001', 'Bulbasaur', []), flagsOnly = card('sv1-002', 'Ivysaur', [], { flags: ['normal'] }), documented = card('sv1-003', 'Mew', [v('normal', 835903)]);
  const { file, report } = build([noData, flagsOnly, documented], { 'sv1-003': row(835903) });
  assert.deepEqual(report.counts.en, { cards: 3, single: 1, listed: 0, finishes: 1, none: 1 });
  assert.equal(lookupPrint(file, 'en', documented, {}, row(835903)).status, 'single');
  assert.equal(lookupPrint(file, 'en', flagsOnly).status, 'finishes');
  assert.equal(lookupPrint(file, 'en', noData).status, 'none');
  assert.equal(lookupPrint(file, 'en', noData).pid, null);
  assert.equal(lookupPrint(file, 'en', card('sv1-004', 'New', [])).status, 'absent'); // added to TCGdex after the build
  assert.equal(lookupPrint(file, 'en', card('zz9-001', 'Other', [])).status, 'absent'); // a set not in the file
  assert.equal(lookupPrint(file, 'ja', documented).status, 'absent'); // another family
});

test('the print holding the published row\'s product agrees with it: a product the build corrected stands for TCGdex\'s, and is flagged', () => {
  const wrong = card('sv1-009', 'Mew', [v('normal', 5), v('holo', 5, { foil: 'tinsel' })]);
  const { file, report } = build([wrong], { 'sv1-009': row(835903) });
  assert.equal(file.prints['en:sv1-009'].p[0].f.normal.cm, 835903);
  assert.deepEqual(report.flagged['legacy-corrected-product'], ['en:sv1-009']);
  assert.deepEqual(report.legacyMismatch, []);
  // every listed card of the fixtures: the print the row prices holds the row's product
  const all = build([CHARIZARD, PIKACHU, BULBASAUR, MEW, MEWTWO], legacyRows);
  assert.deepEqual(all.report.legacyMismatch, []);
  const removed = build([wrong], { 'sv1-009': row(null) });
  assert.equal(removed.file.prints['en:sv1-009'].p[0].f.normal.cm, null);
  assert.deepEqual(removed.report.flagged['legacy-removed-product'], ['en:sv1-009']);
});

test('conflicting provider evidence is flagged, never resolved: one print and finish with two products; a shared product that differs by more than a filter', () => {
  const two = buildCard('en', card('sv1-010', 'Mew', [v('normal', 835903), v('normal', 836667)]), undefined, undefined, lookups);
  assert.equal(two.entry.p[0].f.normal.q, 'conflict');
  assert.deepEqual(two.entry.p[0].f.normal.alt, [835903, 836667]);
  assert.equal(two.entry.p[0].f.normal.cm, null);
  assert.ok(two.flags.includes('finish-two-products'));
  const same = buildCard('en', card('sv1-011', 'Mew', [v('normal', 835903), v('normal', 835903)]), undefined, undefined, lookups);
  assert.equal(same.status, 'single'); // listed twice with one product: one
  const shared = buildCard('en', card('sv1-012', 'Mew', [v('normal', 835903), v('reverse', 835903, { foil: 'pokeball' })]), undefined, undefined, lookups);
  assert.ok(shared.flags.includes('shared-product'));
  assert.equal(shared.entry.p[1].f.reverse.q, 'conflict');
  assert.equal(shared.entry.p[0].f.normal.q, 'estimated'); // the print the published row prices does not conflict, but the shared product confirms none
  const share = buildCard('en', card('sv1-013', 'Mew', [v('normal', 835903), v('holo', 835903)]), undefined, undefined, lookups);
  assert.equal(share.status, 'single'); // normal and holo of one print on one product: noted, not a conflict
  assert.ok(share.flags.includes('finishes-share-product'));
});

test('a shared product conflicts only for the prints that differ from the one the published row prices (or by more than a filter)', () => {
  const c = card('sv1-030', 'Mew', [v('normal', 835903), v('reverse', 835903, { stamps: ['set-logo'] }), v('normal', 835903, { stamps: ['1st-edition'] }), v('normal', 835903, { subtype: 'x' })]);
  const { entry } = buildCard('en', c, row(835903), undefined, lookups);
  const q = Object.fromEntries(entry.p.map((p) => [p.x, Object.values(p.f).map((l) => l.q).join()]));
  assert.deepEqual(q, { '': 'estimated', '.set-logo': 'conflict', '.1st-edition': 'estimated', x: 'conflict' });
  assert.deepEqual(entry.p.find((p) => p.x === '.1st-edition').f.normal.flt, ['firstEd']);
});

test('plainness and list order are no evidence: on a shared product no print is confirmed (the one TCGdex lists first is estimated, the others conflict), and only a reviewed pin confirms (Fossil Horsea, Legendary Collection Psyduck)', () => {
  PRODUCTS[273910] = 'Horsea'; GUIDE[273910] = [0.05, 0]; PRODUCTS[274853] = 'Psyduck'; GUIDE[274853] = [11.02, 655.6];
  const horsea = card('base3-49', 'Horsea', [v('normal', 273910, { subtype: '1999-2000-copyright' }), v('normal', 273910), v('normal', 273910, { stamps: ['1st-edition'] })]);
  const qOf = (e) => Object.fromEntries(e.p.map((p) => [p.x, Object.values(p.f)[0].q]));
  const first = buildCard('en', horsea, row(273910), undefined, lookups);
  assert.deepEqual(qOf(first.entry), { '1999-2000-copyright': 'estimated', '': 'conflict', '.1st-edition': 'conflict' }); // TCGdex's order decides who conflicts, and confirms nothing
  assert.ok(first.flags.includes('shared-product'));
  assert.equal(first.entry.lg, '1999-2000-copyright'); // advisory: the print TCGdex lists first
  const plainFirst = buildCard('en', card('base3-49', 'Horsea', [...horsea.variants].reverse()), row(273910), undefined, lookups).entry;
  assert.deepEqual(qOf(plainFirst), { '1999-2000-copyright': 'conflict', '': 'estimated', '.1st-edition': 'estimated' }); // the other order, the other anchor: so it is the order, not the print
  const pinned = buildCard('en', horsea, row(273910), undefined, lookups, { 'pk1:en:base3-49': { normal: { cm: 273910 } } }).entry;
  assert.equal(pinned.p.find((p) => p.x === '').f.normal.q, 'confirmed');
  assert.equal(pinned.p.find((p) => p.x === '').f.normal.pin, 1);
  const psyduck = card('lc-88', 'Psyduck', [v('reverse', 274853, { foil: 'firework' }), v('normal', 274853)]);
  const { entry } = buildCard('en', psyduck, row(274853), undefined, lookups);
  assert.equal(entry.p.find((p) => p.x === '').f.normal.q, 'conflict');
  assert.equal(entry.p.find((p) => p.x === '..firework').f.reverse.q, 'estimated');
  assert.equal(entry.lg, '..firework');
});

test('a card with an untyped variant is never "single", and a single card has no link for a finish the published row does not list', () => {
  const untyped = buildCard('en', card('sv1-031', 'Mew', [v(null, 835903)]), row(835903), undefined, lookups);
  assert.equal(untyped.status, 'listed');
  assert.deepEqual(Object.keys(untyped.entry.p[0].f), ['unknown']);
  const holoOnly = card('sv03.5-003', 'Ivysaur', [v('holo', 733598)]);
  const { file } = build([holoOnly], { 'sv03.5-003': row(733598, 'h') });
  assert.deepEqual(lookupPrint(file, 'en', holoOnly, { finish: 'holo' }, row(733598, 'h')).link, { cm: 733598, col: null, flt: [] });
  assert.equal(lookupPrint(file, 'en', holoOnly, { finish: 'reverse' }, row(733598, 'h')).link, null); // no invented reverse
  assert.equal(lookupPrint(file, 'en', holoOnly, { finish: 'normal' }, null).link, null);
});

test('a variant without a type has an unknown finish, never a guessed one; a product Cardmarket does not list or of another name is estimated and flagged', () => {
  const r = buildCard('en', card('sv1-014', 'Mew', [v(null, 835903, { stamps: ['x'] })]), undefined, undefined, lookups);
  assert.deepEqual(Object.keys(r.entry.p[0].f), ['unknown']);
  const gone = buildCard('en', card('sv1-015', 'Mew', [v('normal', 999, { stamps: ['x'] })]), undefined, undefined, lookups);
  assert.ok(gone.flags.includes('product-not-in-catalogue'));
  assert.equal(gone.entry.p[0].f.normal.q, 'estimated');
  const other = buildCard('en', card('sv1-016', 'Mew', [v('normal', 733598, { stamps: ['x'] })]), undefined, undefined, lookups);
  assert.ok(other.flags.includes('product-name-differs'));
  assert.equal(other.entry.p[0].f.normal.q, 'estimated');
});

test('history is kept: yesterday\'s link stays when today\'s evidence differs (reported), a pin changes it, a vanished print is carried', () => {
  const first = build([MEW, CHARIZARD], legacyRows).file;
  const changed = card('sv10.5b-001', 'Mew', [v('normal', 835903), v('reverse', 835903), v('holo', 5, { foil: 'tinsel' }), v('reverse', 836259, { foil: 'pokeball' })]);
  const next = build([changed, CHARIZARD], legacyRows, { previous: first, today: '2026-12-16' });
  const tinsel = next.file.prints['en:sv10.5b-001'].p.find((p) => p.x === '..tinsel').f.holo;
  assert.equal(tinsel.cm, 836667); // not re-paired
  assert.equal(tinsel.today, 5);
  assert.deepEqual(next.report.flagged['history-changed'], ['en:sv10.5b-001']);
  // the master ball print is gone from the catalogue: carried with its date
  const masterball = next.file.prints['en:sv10.5b-001'].p.find((p) => p.x === '..masterball');
  assert.equal(masterball.gone, '2026-12-16');
  assert.deepEqual(next.report.gone, ['pk1:en:sv10.5b-001:..masterball']);
  // …and stays, with the day it was last seen, however long it is gone (a saved card may still point at it)
  const later = build([changed, CHARIZARD], legacyRows, { previous: next.file, today: '2029-07-01' });
  assert.equal(later.file.prints['en:sv10.5b-001'].p.find((p) => p.x === '..masterball').gone, '2026-12-16');
  // a pin wins over history and evidence
  const pinned = build([changed, CHARIZARD], legacyRows, { previous: first, today: '2026-12-16', pins: { 'pk1:en:sv10.5b-001:..tinsel': { holo: { cm: 5 } } } });
  const p = pinned.file.prints['en:sv10.5b-001'].p.find((e) => e.x === '..tinsel').f.holo;
  assert.deepEqual([p.cm, p.pin, p.q], [5, 1, 'confirmed']);
});

test('a renamed print: the build suggests the alias but only a reviewed alias carries the old links', () => {
  const old = build([card('sv5-001', 'Mew', [v('holo', 836667, { stamps: ['old'] })])], {}).file;
  const renamed = card('sv5-001', 'Mew', [v('holo', 835903, { stamps: ['new'] })]);
  const without = build([renamed], {}, { previous: old, today: '2026-12-16' });
  assert.deepEqual(without.report.suggestedAliases, [['pk1:en:sv5-001:.old', 'pk1:en:sv5-001:.new']]);
  assert.deepEqual(without.report.aliasesApplied, []);
  assert.equal(without.file.prints['en:sv5-001'].p.find((p) => p.x === '.new').f.holo.cm, 835903);
  const withAlias = build([renamed], {}, { previous: old, today: '2026-12-16', aliases: { 'pk1:en:sv5-001:.old': 'pk1:en:sv5-001:.new' } });
  assert.equal(withAlias.file.prints['en:sv5-001'].p.find((p) => p.x === '.new').f.holo.cm, 836667); // the frozen link of the old print
  assert.equal(withAlias.report.aliasesApplied.length, 1);
});

test('the legacy price rows are only read: the build never changes them', () => {
  const rows = JSON.parse(JSON.stringify(legacyRows));
  build([CHARIZARD, PIKACHU, BULBASAUR, MEW, MEWTWO], rows);
  assert.deepEqual(rows, legacyRows);
});

test('a card whose variants name no product: the card-level product, or the one the build added, stands for the plain print', () => {
  const cardLevel = buildCard('en', card('sv1-020', 'Mew', [v('normal', null)], { cmCard: 835903 }), row(835903), undefined, lookups);
  assert.equal(cardLevel.status, 'single');
  assert.deepEqual(cardLevel.flags, []);
  const added = buildCard('en', card('sv1-021', 'Mew', [v('normal', null)]), row(835903), undefined, lookups);
  assert.equal(added.status, 'single');
  assert.deepEqual(added.flags, ['legacy-added-product']);
  // a stamped-only card whose published product no variant carries is said so
  const unlinked = buildCard('en', card('sv1-022', 'Mew', [v('normal', null, { stamps: ['x'] })]), row(835903), undefined, lookups);
  assert.equal(unlinked.status, 'listed');
  assert.ok(unlinked.flags.includes('legacy-product-unlinked'));
});

test('the published file leaves out empty defaults, and history read from it gives the same links', () => {
  const full = build([CHARIZARD, MEW], legacyRows).file;
  const small = compactFile(full);
  assert.ok(JSON.stringify(small).length < JSON.stringify(full).length);
  assert.deepEqual(small.prints['en:base1-4'].p[0].f.holo, { col: 'n', cm: 273699, q: 'confirmed' });
  assert.deepEqual(small.prints['en:base1-4'].p[3].f.holo, { q: 'none' });
  assert.deepEqual(lookupPrint(small, 'en', CHARIZARD, { slug: 'shadowless.1st-edition', finish: 'holo' }).link, { cm: 660224, col: 'n', flt: ['firstEd'], q: 'confirmed' });
  assert.deepEqual(lookupPrint(small, 'en', CHARIZARD, { slug: '1999-2000-copyright', finish: 'holo' }).link, { cm: null, col: null, flt: [], q: 'none' });
  // tomorrow's build reads the published (compact) file: nothing is reported as changed
  const again = build([CHARIZARD, MEW], legacyRows, { previous: small, today: '2026-12-16' });
  assert.deepEqual(again.report.flagged['history-changed'], undefined);
  assert.deepEqual(again.file.prints['en:base1-4'], full.prints['en:base1-4']);
});

test('ids of a set pack into ranges and come back as they were', () => {
  const ids = ['001', '002', '003', '004', '010', '011', 'TG01', 'TG02', 'TG03', 'SV1', '100', '101', '102'];
  const packed = packIds(ids);
  assert.ok(packed.length < ids.length);
  assert.deepEqual(unpackIds(packed).sort(), [...ids].sort());
  assert.deepEqual(unpackIds(packIds(['1', '2', '3', '9'])), ['1', '2', '3', '9']);
});

test('the manifest is counted from the file itself, and the file carries its build', () => {
  const { file } = build([CHARIZARD, MEW, MEWTWO], legacyRows, { built: '2026-12-15T05:00:00Z' });
  assert.equal(file.build, '2026-12-15T05:00:00Z');
  assert.deepEqual(file.check.en, { sets: 3, cards: 3, listed: 3, entries: 3 });
  assert.deepEqual(manifestOf(compactFile(file)), file.check); // the published (compact) file adds up the same
  // a file cut off anywhere no longer adds up to its own manifest
  const cut = { ...file, prints: { 'en:base1-4': file.prints['en:base1-4'] } };
  assert.notDeepEqual(manifestOf(cut), file.check);
});

test('a file far below the real one, or far below yesterday\'s, is refused (yesterday\'s file is kept)', () => {
  const small = build([CHARIZARD], legacyRows).file;
  assert.throws(() => checkComplete(small, null), /only 1 cards/);
  const big = (en, ja) => ({ check: { en: { cards: en }, ja: { cards: ja } } });
  assert.doesNotThrow(() => checkComplete(big(24000, 18600), big(24100, 18660)));
  assert.doesNotThrow(() => checkComplete(big(24000, 18600), null));
  assert.throws(() => checkComplete(big(22000, 18600), big(24100, 18660)), /en: 22000 cards, 24100 yesterday/); // above the floor, but 8.7% fewer
});

test('the product price file: one row for every product a link, its second product or today\'s evidence names; a product Cardmarket gives no entry has a row of nulls', () => {
  const { file } = build([BULBASAUR, MEW], legacyRows, { built: 'B1' });
  file.prints['en:sv10.5b-001'].p[0].f.normal.today = 999; // history-changed: today's product
  const products = productsOf(file);
  assert.ok([733596, 720365, 794908, 835903, 836667, 836259, 836269, 999].every((id) => products.has(id)));
  const guide = new Map([[733596, { trend: 0.19, avg30: 0.2, 'trend-holo': 0.42, 'avg30-holo': 0.4, avg7: 0.18, avg1: 0.17, 'avg7-holo': 0.41 }], [720365, { trend: 74.69, avg30: 70 }]]);
  const out = buildProductPrices(file, guide, '2026-12-15');
  assert.equal(out.build, 'B1'); // the printings file's build: a reader pairs the two files by it
  assert.equal(out.count, out.rows.length);
  assert.deepEqual(out.rows.find((r) => r[0] === 733596), [733596, 0.19, 0.2, 0.42, 0.4, 0.18, 0.17, 0.41]);
  assert.deepEqual(out.rows.find((r) => r[0] === 720365), [720365, 74.69, 70, null, null, null, null, null]);
  assert.deepEqual(out.rows.find((r) => r[0] === 999), [999, null, null, null, null, null, null, null]);
  assert.equal(out.rows.length, new Set(out.rows.map((r) => r[0])).size); // distinct
});

test('a reviewed finish correction keeps the print id and the link, needs the card’s own price row, and touches no price', () => {
  const finishes = [{ family: 'en', set: '30th', print: '.30th-anniversary', from: 'normal', to: 'holo' }];
  const stamped = (id) => card(id, 'Other', [v('normal', 5, { stamps: ['30th-anniversary'] })]);
  const cards = [stamped('30th-002')], legacy = { '30th-002': row(5, 'h') };
  const before = build(cards, legacy).file;
  const after = build(cards, legacy, { previous: before, finishes });
  const print = (f, id = '30th-002') => f.prints[`en:${id}`].p[0];
  assert.equal(print(after.file).x, '.30th-anniversary');
  assert.deepEqual(Object.keys(print(after.file).f), ['holo']);
  assert.deepEqual(print(after.file).f.holo, print(before).f.normal); // same product, same column
  assert.deepEqual(after.report.gone, []);
  assert.equal(after.report.flags['finish-corrected'], 1);
  assert.deepEqual(buildProductPrices(after.file, new Map(), 'u').rows, buildProductPrices(before, new Map(), 'u').rows);
  // yesterday’s link is kept even when today’s product differs: frozen, as ever
  const moved = build([card('30th-002', 'Other', [v('normal', 733596, { stamps: ['30th-anniversary'] })])], { '30th-002': row(733596, 'h') }, { previous: before, finishes });
  assert.equal(print(moved.file).f.holo.cm, 5);
  // TCGplayer not read today and the row lost its finishes: the correction stands
  assert.deepEqual(Object.keys(print(build(cards, { '30th-002': row(5, '') }, { previous: after.file, finishes }).file).f), ['holo']);
  // evidence that disagrees, or none at all: as TCGdex has it, and said so
  for (const l of [{ '30th-002': row(5, 'n') }, { '30th-002': row(5, 'nh') }, { '30th-002': row(5, '') }, {}]) {
    const kept = build(cards, l, { finishes });
    assert.deepEqual(Object.keys(print(kept.file).f), ['normal']);
    assert.equal(kept.report.flags['finish-correction-unconfirmed'], 1);
  }
  // no other set is touched
  const other = build([stamped('xy1-001')], { 'xy1-001': row(5, 'h') }, { finishes });
  assert.deepEqual(Object.keys(print(other.file, 'xy1-001').f), ['normal']);
});

/* ------------------------------------------------------------------ Phase 2D-3A: reverse prints and merges */
import { existsSync, readFileSync } from 'node:fs';
const RULES = { reverses: [{ family: 'en', sets: ['ex8', 'ex11'], prints: ['.set-logo'], except: ['ex11-9'] }], merges: [{ family: 'en', card: 'sv06.5-095', keep: '..gold', drop: '' }, { family: 'en', card: 'sv03.5-205', keep: '..gold', drop: '' }] };
const one = (c, legacy, rules = RULES) => buildCard('en', c, legacy, undefined, lookups, {}, {}, [], rules);
const printOf = (e, x) => e.entry.p.find((p) => p.x === x);

test('EX set-stamp print typed Holo is retyped Reverse, on the plain print\'s product and its reverse column; the print id is unchanged', () => {
  const c = card('ex11-1', 'Bulbasaur', [v('holo', 733596), v('holo', null, { stamps: ['set-logo'] })]);
  const r = one(c, row(733596, 'hr'));
  assert.deepEqual(r.entry.p.map((p) => p.x), ['', '.set-logo']);
  assert.deepEqual(printOf(r, '.set-logo').f, { reverse: { cm: 733596, col: 'h', flt: ['reverse'], q: 'confirmed' } });
  assert.deepEqual(printOf(r, '').f.holo, { cm: 733596, col: 'n', flt: [], q: 'confirmed' });
  assert.ok(r.flags.includes('reverse-retyped'));
  const n = one(card('ex11-2', 'Bulbasaur', [v('normal', 733596), v('normal', null, { stamps: ['set-logo'] })]), row(733596, 'nr'));
  assert.equal(printOf(n, '.set-logo').f.reverse.q, 'confirmed');
  assert.equal(printOf(n, '').f.normal.col, 'n');
});

test('one TCGdex already types Reverse gets the reverse column instead of a conflict; outside the rule\'s sets nothing changes', () => {
  const vars = [v('holo', 733596), v('reverse', 733596, { stamps: ['set-logo'] })];
  const covered = one(card('ex8-1', 'Bulbasaur', vars), row(733596, 'hr'));
  assert.deepEqual(printOf(covered, '.set-logo').f.reverse, { cm: 733596, col: 'h', flt: ['reverse'], q: 'confirmed' });
  assert.ok(!covered.flags.includes('reverse-retyped'));
  const other = one(card('sv99-1', 'Bulbasaur', vars), row(733596, 'hr'));
  assert.equal(printOf(other, '.set-logo').f.reverse.q, 'conflict');
  assert.deepEqual(printOf(other, '.set-logo').f.reverse.v, [0.19, 0.42]);
});

test('the rule needs the card\'s own price row to list a reverse, the plain print, the exact print, and no exception', () => {
  const stamped = [v('holo', 733596), v('holo', null, { stamps: ['set-logo'] })];
  const noRow = one(card('ex11-3', 'Bulbasaur', stamped), row(733596, 'h'));
  assert.equal(printOf(noRow, '.set-logo').f.holo.q, 'none'); // left as TCGdex has it
  assert.ok(noRow.flags.includes('reverse-rule-unconfirmed'));
  const other = one(card('ex11-4', 'Bulbasaur', [v('holo', 733596), v('holo', null, { stamps: ['set-logo', 'staff'] })]), row(733596, 'hr'));
  assert.ok(printOf(other, '.set-logo+staff').f.holo && !printOf(other, '.set-logo+staff').f.reverse); // a prerelease or staff stamp is another print
  const except = one(card('ex11-9', 'Bulbasaur', stamped), row(733596, 'hr'));
  assert.ok(printOf(except, '.set-logo').f.holo);
  const noPlain = one(card('ex11-5', 'Bulbasaur', [v('holo', null, { stamps: ['set-logo'] })]), row(733596, 'hr'));
  assert.ok(printOf(noPlain, '.set-logo').f.holo);
});

test('a card TCGdex lists twice, plain and Gold, becomes one print; the kept print takes the confirmed link; metal and jumbo stay', () => {
  const split = one(card('sv06.5-095', 'Bulbasaur', [v('holo', null), v('holo', 733596, { foil: 'gold' })]), row(733596, 'h'));
  assert.deepEqual(split.entry.p.map((p) => p.x), ['..gold']);
  assert.equal(split.entry.lg, '..gold');
  assert.equal(split.entry.p[0].f.holo.q, 'confirmed');
  assert.ok(split.flags.includes('merged'));
  const mew = card('sv03.5-205', 'Bulbasaur', [v('holo', 733596), v('holo', 733596, { foil: 'gold' }), v('metal', 733596, { foil: 'gold' }), v('holo', 720365, { foil: 'gold', size: 'jumbo' })]);
  const r = one(mew, row(733596, 'h'));
  assert.deepEqual(r.entry.p.map((p) => p.x), ['..gold', '..gold.jumbo']);
  assert.equal(printOf(r, '..gold').f.holo.q, 'confirmed'); // was a conflict beside the plain print
  assert.equal(printOf(r, '..gold').f.metal.q, 'conflict'); // a metal card is not priced at the holo's product
  assert.ok(printOf(r, '..gold.jumbo').f.holo);
});

test('a merge is refused (both prints stay) when the kept print lacks a finish or names another product; consolidated upstream is no error', () => {
  const lacks = one(card('sv06.5-095', 'Bulbasaur', [v('normal', null), v('holo', 733596, { foil: 'gold' })]), row(733596, 'h'));
  assert.deepEqual(lacks.entry.p.map((p) => p.x).sort(), ['', '..gold']);
  assert.ok(lacks.flags.includes('merge-refused'));
  const differs = one(card('sv06.5-095', 'Bulbasaur', [v('holo', 720365), v('holo', 733596, { foil: 'gold' })]), row(720365, 'h')); // the row prices the plain print's own product
  assert.deepEqual(differs.entry.p.map((p) => p.x).sort(), ['', '..gold']);
  const done = one(card('sv06.5-095', 'Bulbasaur', [v('holo', 733596, { foil: 'gold' })]), row(733596, 'h'));
  assert.deepEqual(done.entry.p.map((p) => p.x), ['..gold']);
  assert.ok(!done.flags.includes('merge-refused') && !done.flags.includes('merged'));
});

test('aliases are written into the file for good; the dropped print is carried as gone; a target that is not a live print is reported', () => {
  const cards = [card('sv06.5-095', 'Bulbasaur', [v('holo', null), v('holo', 733596, { foil: 'gold' })])];
  const aliases = { 'pk1:en:sv06.5-095': 'pk1:en:sv06.5-095:..gold', 'pk1:en:sv06.5-096': 'pk1:en:sv06.5-096:..gold' };
  const first = build(cards, { 'sv06.5-095': row(733596, 'h') }, { aliases, merges: RULES.merges });
  assert.deepEqual(first.file.aliases, aliases);
  assert.deepEqual(first.report.aliasesBroken.map(([from]) => from), ['pk1:en:sv06.5-096']);
  const prev = build([card('sv06.5-095', 'Bulbasaur', [v('holo', null), v('holo', 733596, { foil: 'gold' })])], { 'sv06.5-095': row(733596, 'h') }).file;
  const next = build(cards, { 'sv06.5-095': row(733596, 'h') }, { aliases, merges: RULES.merges, previous: prev, today: '2026-12-16', updated: '2026-12-16' });
  const e = next.file.prints['en:sv06.5-095'];
  assert.deepEqual(e.p.map((p) => [p.x, !!p.gone]), [['..gold', false], ['', true]]);
  assert.deepEqual(next.file.aliases, aliases);
  assert.deepEqual(build(cards, { 'sv06.5-095': row(733596, 'h') }, { aliases, merges: RULES.merges, previous: next.file, today: '2026-12-17', updated: '2026-12-17' }).file.prints['en:sv06.5-095'].p.map((p) => p.x), ['..gold', '']); // stable the day after
});

test('the reviewed rule files agree: every merge has its alias, every alias leads to its kept print, every rule names its sources', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'));
  const { merges } = read('pokemonPrintingMerges.json'), { aliases } = read('pokemonPrintingAliases.json'), { rules } = read('pokemonReversePrints.json');
  assert.equal(merges.length, 10);
  assert.deepEqual(Object.fromEntries(merges.map((m) => [pidOf(m.family, m.card, m.drop), pidOf(m.family, m.card, m.keep)])), aliases);
  for (const x of [...merges, ...rules]) assert.ok(x.sources?.length && x.checked, 'sourced and dated');
  assert.deepEqual(rules.flatMap((r) => r.sets).sort(), ['ex10', 'ex11', 'ex12', 'ex13', 'ex14', 'ex15', 'ex16', 'ex5', 'ex6', 'ex7', 'ex8', 'ex9']);
  // the app ships a copy of the aliases (src/data/fixtures/pokemonPidAliases.json): this is the one to copy from
});

test('alias problems: not a print id, itself and loops are found; chains and the shipped list are fine', () => {
  assert.deepEqual(aliasProblems({ 'pk1:en:a-1': 'pk1:en:a-1' }).length, 1);
  assert.equal(aliasProblems({ 'pk1:en:a-1': 'pk1:en:a-1:.x', 'pk1:en:a-1:.x': 'pk1:en:a-1' }).length, 2);
  assert.equal(aliasProblems({ 'op1:x:y': 'pk1:en:a-1' }).length, 1);
  assert.deepEqual(aliasProblems({ 'pk1:en:a-1': 'pk1:en:a-1:.x', 'pk1:en:a-1:.x': 'pk1:en:a-1:.y' }), []);
  const { aliases } = JSON.parse(readFileSync(new URL('./pokemonPrintingAliases.json', import.meta.url), 'utf8'));
  assert.deepEqual(aliasProblems(aliases), []);
  // a loop in the list is reported by the build, which then refuses to publish
  const loop = { 'pk1:en:sv06.5-095': 'pk1:en:sv06.5-095:..gold', 'pk1:en:sv06.5-095:..gold': 'pk1:en:sv06.5-095' };
  const { report } = build([card('sv06.5-095', 'Bulbasaur', [v('holo', 733596, { foil: 'gold' })])], { 'sv06.5-095': row(733596, 'h') }, { aliases: loop });
  assert.equal(report.aliasesInvalid.length, 2);
});

test('the app ships the same list of retired print ids (compared when the app repo sits beside this one)', (t) => {
  const app = new URL('../../CollectThemAll/src/data/fixtures/pokemonPidAliases.json', import.meta.url);
  if (!existsSync(app)) return t.skip('app repo not beside this one');
  const ours = JSON.parse(readFileSync(new URL('./pokemonPrintingAliases.json', import.meta.url), 'utf8')).aliases;
  assert.deepEqual(JSON.parse(readFileSync(app, 'utf8')).aliases, ours);
});
