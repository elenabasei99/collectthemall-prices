// Pokémon printings (Phase 2B-1): what is printed on a card (print), how it is finished (finish), and the Cardmarket
// product (with price column and filters) that sells each combination. Additive: a file of its own, nothing in the legacy
// price files changes and nothing in the app reads it yet.
//
//  - A PRINT is what differs on the card: subtype (shadowless…), stamps (1st edition, set logo…), foil pattern (Poké Ball…),
//    size. A FINISH is normal / holo / reverse / lenticular / metal. A language is the catalogue family's (en: English and
//    Italian; ja: Japanese and Traditional Chinese, not proven for the latter). All four are kept apart.
//  - Identity is TCGdex's own: its variant objects say which product sells each combination. No price rank is ever used.
//  - Absence means nothing: every card of the catalogue has a status (`single`, `listed`, `finishes`, `none`); a card that
//    is in no list is "not in this file", never "a standard print".
//  - A link is frozen once made (yesterday's file); today's evidence that disagrees is reported, never applied. Only a
//    reviewed pin changes a link; a reviewed alias carries the links of a renamed print.
import { norm, productKey } from './cardmarketMatch.mjs';

export const PRINTINGS_VERSION = 1;
export const PID_PREFIX = 'pk1';
/** family → languages whose cards use this family's ids. ja: Traditional Chinese reuses the Japanese ids and prices. */
export const FAMILIES = { en: ['en', 'it'], ja: ['ja', 'zh-tw'] };

const FINISHES = ['normal', 'holo', 'reverse', 'lenticular', 'metal'];
const STATUS_KEY = { single: 's', listed: 'l', finishes: 'f', none: 'n' };

/* ------------------------------------------------------------------ reading TCGdex's variant objects */

function arrayObjects(text, from) {
  const out = [];
  let depth = 0, start = -1;
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') { if (depth === 0) start = i; depth++; }
    else if (ch === '}') { depth--; if (depth === 0) out.push(text.slice(start, i + 1)); }
    else if (ch === ']' && depth === 0) break;
  }
  return out;
}
const word = (s, key) => new RegExp(`\\b${key}\\s*:\\s*['"]([\\w-]+)['"]`).exec(s)?.[1] ?? null;

/**
 * A card file's variants with everything TCGdex says about them: [{ type, subtype, stamps, foil, size, cm }], or, in older
 * files, the legacy flags (`flags`: the finishes marked true; no print information). A file with neither has no variant data.
 */
export function parseVariants(text) {
  const at = text.search(/\bvariants\s*:/);
  // the card-level product, which older files (and cards listing no product per variant) carry
  const cmCard = Number(/\bcardmarket\s*:\s*(\d+)/.exec(text)?.[1]) || null;
  if (at < 0) return { variants: [], flags: null, cmCard };
  const open = text.slice(at).search(/[[{]/) + at;
  if (text[open] === '[') {
    return { flags: null, cmCard, variants: arrayObjects(text, open).map((v) => ({
      type: word(v, 'type'), subtype: word(v, 'subtype'), stamps: [...(/\bstamp\s*:\s*\[([^\]]*)\]/.exec(v)?.[1] ?? '').matchAll(/['"]([\w-]+)['"]/g)].map((m) => m[1]).sort(),
      foil: word(v, 'foil'), size: word(v, 'size'), cm: Number(/\bcardmarket\s*:\s*(\d+)/.exec(v)?.[1]) || null })) };
  }
  const obj = text.slice(open, text.indexOf('}', open) + 1);
  return { variants: [], cmCard, flags: [...obj.matchAll(/\b(normal|holo|reverse|firstEdition)\s*:\s*true/g)].map((m) => m[1]) };
}

/* ------------------------------------------------------------------ identity */

/** The print's own name: subtype, stamps, foil, size in fixed positions ("shadowless.1st-edition", "..cosmos"); "" is a card with none of them. */
export const slugOf = (v) => [v.subtype ?? '', (v.stamps ?? []).join('+'), v.foil ?? '', v.size ?? ''].join('.').replace(/\.+$/, '');
export const cardKey = (family, id) => `${family}:${id}`;
export const pidOf = (family, id, slug) => `${PID_PREFIX}:${cardKey(family, id)}${slug ? `:${slug}` : ''}`;
/** What is wrong with a map of retired print ids (the same rule as the app's `aliasProblems`): not a print id, itself, or a loop. */
export function aliasProblems(map) {
  const bad = [], isPid = (p) => typeof p === 'string' && /^pk1:[^:]+:[^:]+(:[^:]*)?$/.test(p);
  for (const [from, to] of Object.entries(map)) {
    if (!isPid(from) || !isPid(to)) { bad.push(`${from}: not a print id`); continue; }
    if (from === to) { bad.push(`${from}: leads to itself`); continue; }
    let p = to, steps = 0;
    while (map[p] !== undefined && p !== from && steps++ <= Object.keys(map).length) p = map[p];
    if (p === from) bad.push(`${from}: loops back to itself`);
  }
  return bad;
}
export const parsePid = (pid) => { const [, family, id, slug = ''] = pid.split(':'); return { family, id, slug }; };
export const finishOf = (type) => (FINISHES.includes(type) ? type : 'unknown');
const hasFirstEd = (v) => v.stamps.includes('1st-edition');
/** What two combinations must share to differ only by a Cardmarket filter: everything but the 1st edition stamp (and the finish: reverse is a filter, the others are not told apart by Cardmarket). */
// a print that is the reverse of another (pokemonReversePrints.json) has that print's core: the two differ by a filter, not by a print
const coreOf = (v) => (v.reverseOf !== undefined ? v.reverseOf : slugOf({ ...v, stamps: v.stamps.filter((s) => s !== '1st-edition') }));
/** Notes that do not make a card need an entry. */
const INFO = ['no-reverse-price', 'finishes-share-product', 'legacy-corrected-product', 'legacy-removed-product', 'legacy-added-product', 'finish-corrected'];

/** Ids of a set packed as ranges: runs of three or more consecutive numbers of one width become "001-120". */
export function packIds(ids) {
  const sorted = [...ids].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const next = (a, b) => /^\d+$/.test(a) && /^\d+$/.test(b) && a.length === b.length && Number(b) === Number(a) + 1;
  const out = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && next(sorted[j], sorted[j + 1])) j++;
    if (j - i >= 2) { out.push(`${sorted[i]}-${sorted[j]}`); i = j + 1; } else { out.push(sorted[i]); i++; }
  }
  return out;
}
export function unpackIds(packed) {
  return packed.flatMap((p) => {
    const m = /^(\d+)-(\d+)$/.exec(p);
    if (!m) return [p];
    return Array.from({ length: Number(m[2]) - Number(m[1]) + 1 }, (_, k) => String(Number(m[1]) + k).padStart(m[1].length, '0'));
  });
}

/* ------------------------------------------------------------------ one card */

/**
 * card: { id, name, variants, flags }, legacy: the card's published price row (or undefined), previous: yesterday's entry,
 * lookups: { product(id) → { name } | undefined, price(id) → { n, h } | undefined }. Returns { status, entry?, flags }.
 */
export function buildCard(family, card, legacy, previous, lookups, pins = {}, aliasPrev = {}, fixes = [], rules = {}) {
  const { reverses = [], merges = [] } = rules;
  if (!card.variants.length) return { status: card.flags?.length ? 'finishes' : 'none', flags: [] };
  const flags = [];
  // reviewed finish corrections (pokemonPrintingFinishes.json), each confirmed by this card's own price row
  for (const fix of fixes.filter((x) => x.family === family && x.set === card.set)) {
    const is = (finish) => (v) => slugOf(v) === fix.print && finishOf(v.type) === finish;
    const was = previous?.p?.find((e) => e.x === fix.print)?.f ?? {}, row = legacy?.[6] ?? '';
    if (card.variants.some(is(fix.from))) {
      // yesterday's correction stands when today's row says nothing, never against a row that says the old finish
      if (!row.includes(FINISH_CODE[fix.from]) && (row.includes(FINISH_CODE[fix.to]) || (was[fix.to] && !was[fix.from]))) {
        card = { ...card, variants: card.variants.map((v) => (is(fix.from)(v) ? { ...v, type: fix.to } : v)) };
        flags.push('finish-corrected');
      } else flags.push('finish-correction-unconfirmed');
    }
    // the frozen link moves with the finish (also when TCGdex corrects itself): same product, same price column
    if (was[fix.from] && !was[fix.to] && card.variants.some(is(fix.to)) && !card.variants.some(is(fix.from))) aliasPrev = { ...aliasPrev, [`${fix.print}|${fix.to}`]: was[fix.from] };
  }
  // reviewed reverse prints (pokemonReversePrints.json): in these sets the set-stamp (or Energy) print IS the reverse holo of the plain print.
  // One TCGdex types Reverse already is only linked to the plain print's product; one it types Normal or Holo is retyped, and only when the
  // card's own price row lists a reverse and the plain print exists (never from the rule alone). The print id (its slug) never changes.
  const rule = reverses.find((r) => r.family === family && r.sets.includes(card.set) && !r.except?.includes(card.id));
  if (rule) {
    const hasPlain = card.variants.some((v) => slugOf(v) === ''), row = legacy?.[6] ?? '';
    const plainCm = card.variants.find((v) => !v.stamps.length && v.cm)?.cm ?? card.cmCard ?? null;
    card = { ...card, variants: card.variants.map((v) => {
      if (!rule.prints.includes(slugOf(v)) || !hasPlain) return v;
      if (finishOf(v.type) === 'reverse') return { ...v, reverseOf: '' };
      if (row.includes('r') && (v.type === 'normal' || v.type === 'holo')) { flags.push('reverse-retyped'); return { ...v, type: 'reverse', cm: v.cm ?? plainCm, reverseOf: '' }; }
      flags.push('reverse-rule-unconfirmed');
      return v;
    }) };
  }
  // combinations of print and finish, as TCGdex lists them (one listed twice with the same product is one)
  const combos = new Map();
  for (const v of card.variants) {
    const k = `${slugOf(v)}|${finishOf(v.type)}`;
    const have = combos.get(k) ?? combos.set(k, { ...v, finish: finishOf(v.type), slug: slugOf(v), cms: new Set() }).get(k);
    if (v.cm) have.cms.add(v.cm);
  }
  const list = [...combos.values()];
  // the first unstamped variant that names a product (as parseCardFile chooses): TCGdex's list order, which is where `lg` and the anchor of a shared product come from; neither says which print Cardmarket prices
  const first = card.variants.find((v) => !v.stamps.length && v.cm);
  // with no product on any variant the published row used the card-level one: it stands for the plain print
  const rawFirst = first?.cm ?? card.cmCard ?? null;
  const legacyProduct = legacy ? legacy[0] : null;
  const standing = first ? null : card.cmCard ?? legacyProduct; // a product the build added (TCGdex names none) stands for the plain print too
  if (standing) for (const c of list) if (!c.cms.size && !c.stamps.length && c.slug === '') c.cms.add(standing);
  if (legacy && rawFirst !== legacyProduct) flags.push(legacyProduct == null ? 'legacy-removed-product' : rawFirst == null ? 'legacy-added-product' : 'legacy-corrected-product');
  if (legacyProduct != null && !list.some((c) => [...c.cms].includes(rawFirst) || c.cms.has(legacyProduct))) flags.push('legacy-product-unlinked');
  for (const c of list) {
    if (c.cms.size > 1) { flags.push('finish-two-products'); c.conflict = true; c.cm = null; c.alt = [...c.cms].sort((a, b) => a - b); }
    else c.cm = [...c.cms][0] ?? null;
    // the product the published row uses stands for the TCGdex product it corrected, so the two always agree
    if (legacy && rawFirst != null && c.cm === rawFirst) c.cm = legacyProduct;
  }
  // combinations sharing a product are told apart only by a filter (1st edition, reverse); any other difference is a conflict
  const byProduct = new Map();
  for (const c of list) if (c.cm != null) byProduct.set(c.cm, [...(byProduct.get(c.cm) ?? []), c]);
  for (const group of byProduct.values()) {
    if (group.length > 1 && new Set(group.map(coreOf)).size > 1) {
      flags.push('shared-product');
      // Cardmarket has one product here and does not say which print it prices; TCGdex's list order is no evidence either (the first-listed print used
      // to be the one that stood, and a plain print first was tried and withdrawn). So every print that claims the product gets the SAME standing:
      // `estimated` (the product is the card's, the print is not shown to be its own), never confirmed, never privileged. Only a reviewed pin
      // (below) confirms, and a filter (1st edition, reverse) still tells prints apart on one product. A reviewed merge (one card TCGdex lists
      // twice) is not a shared product, for the finish the two prints have in common.
      const twin = (c) => merges.some((m) => m.family === family && m.card === card.id && (m.drop === c.slug || m.keep === c.slug)
        && list.some((o) => o !== c && o.slug === (c.slug === m.drop ? m.keep : m.drop) && o.finish === c.finish)); // the same finish of the print it is merged with
      for (const c of group) c.shared = !twin(c);
    }
    else if (group.some((c, i) => group.some((o, j) => j > i && o.slug === c.slug && o.finish !== c.finish && c.finish !== 'reverse' && o.finish !== 'reverse'))) flags.push('finishes-share-product');
  }
  const prints = new Map();
  for (const c of list) {
    const link = { cm: c.cm, col: null, flt: [], q: 'none' };
    if (c.alt) link.alt = c.alt;
    if (c.cm != null) {
      const group = byProduct.get(c.cm), prod = lookups.product(c.cm), price = lookups.price(c.cm) ?? {};
      // a reverse finish on its print's own product is that product's holo column; on a product of its own the evidence decides
      if (c.finish === 'reverse' && group.some((o) => o.slug === (c.reverseOf ?? c.slug) && o.finish !== 'reverse')) { link.col = 'h'; link.flt.push('reverse'); if (!price.h) flags.push('no-reverse-price'); }
      else if (price.n && !price.h) link.col = 'n';
      else if (price.h && !price.n) link.col = 'h';
      else if (price.n && price.h) { if (c.finish === 'reverse') link.v = [price.n, price.h]; else link.col = 'n'; }
      if (hasFirstEd(c) && group.some((o) => o !== c && !hasFirstEd(o) && coreOf(o) === coreOf(c))) link.flt.push('firstEd');
      const pk = prod ? productKey(prod.name).name : '', mine = norm(card.name);
      const nameOk = !prod || pk === mine || pk.includes(mine) || mine.includes(pk);
      if (!prod) flags.push('product-not-in-catalogue'); else if (!nameOk) flags.push('product-name-differs');
      // a product shared by prints Cardmarket does not tell apart supports the card, not any one print: only a reviewed pin (below) confirms it
      link.q = c.conflict ? 'conflict' : prod && nameOk && link.col && price[link.col] && !c.shared ? 'confirmed' : 'estimated';
    }
    if (c.conflict) link.q = 'conflict';
    const pid = pidOf(family, card.id, c.slug);
    // frozen: yesterday's link stays unless a reviewed pin says otherwise; a product that disagrees is reported
    const stored = previous?.p?.find((e) => e.x === c.slug)?.f?.[c.finish] ?? aliasPrev[`${c.slug}|${c.finish}`];
    const was = stored && fullLink(stored);
    const pin = pins[pid]?.[c.finish];
    let out = link;
    if (pin) out = { ...link, cm: pin.cm, ...(pin.col !== undefined ? { col: pin.col } : {}), q: 'confirmed', pin: 1 };
    else if (was?.cm != null && was.cm !== link.cm) { flags.push('history-changed'); out = { ...was, ...(link.cm != null ? { today: link.cm } : {}) }; }
    const e = prints.get(c.slug) ?? { x: c.slug, ...(c.subtype ? { sub: c.subtype } : {}), ...(c.stamps.length ? { st: c.stamps } : {}), ...(c.foil ? { fo: c.foil } : {}), ...(c.size ? { sz: c.size } : {}), f: {} };
    e.f[c.finish] = out;
    prints.set(c.slug, e);
  }
  // reviewed merges (pokemonPrintingMerges.json): one card TCGdex lists twice (a plain print and a Gold one). The dropped print goes only if
  // the kept one offers each of its finishes and names its products; the kept print then takes over its confirmed link. Nothing else on the card changes.
  const kept = new Map();
  for (const m of merges.filter((x) => x.family === family && x.card === card.id)) {
    const drop = prints.get(m.drop), keep = prints.get(m.keep);
    if (!drop) continue; // already consolidated upstream
    const same = (l) => l.cm == null || Object.values(keep?.f ?? {}).some((k) => k.cm === l.cm);
    if (!keep || !Object.keys(drop.f).every((fin) => keep.f[fin]) || !Object.values(drop.f).every(same)) { flags.push('merge-refused'); continue; }
    for (const [fin, l] of Object.entries(drop.f)) {
      const k = keep.f[fin];
      if (k.cm == null || (k.q === 'conflict' && k.cm === l.cm)) keep.f[fin] = { ...l };
    }
    prints.delete(m.drop); kept.set(m.drop, m.keep);
    flags.push('merged');
  }
  const p = [...prints.values()];
  // no entry needed: one print without subtype, stamp, foil or size, every finish on one product (or none), nothing to report
  const products = new Set(list.map((c) => c.cm).filter((x) => x != null));
  // an untyped variant (finish unknown) is never `single`: its finish is not documented, so it is listed as unknown
  if (p.length === 1 && p[0].x === '' && products.size <= 1 && list.every((c) => c.finish !== 'unknown') && !flags.some((f) => !INFO.includes(f))) return { status: 'single', flags };
  const entry = { p };
  if (first) entry.lg = kept.get(slugOf(first)) ?? slugOf(first);
  // legacy "firstEdition": the print carrying the 1st edition stamp, with its finish, or ambiguous; the stamp stays on the print
  const fe = p.filter((e) => e.st?.includes('1st-edition'));
  if (fe.length === 1) { const finishes = Object.keys(fe[0].f); entry.fe = { x: fe[0].x, f: finishes.length === 1 ? finishes[0] : null }; }
  else if (fe.length > 1) entry.fe = { amb: fe.map((e) => e.x) };
  else if (legacy && String(legacy[6] ?? '').includes('f')) entry.fe = { none: 1 }; // the flag comes from TCGplayer: no stamped print documented
  return { status: 'listed', entry, flags };
}

/* ------------------------------------------------------------------ the file */

/**
 * families: { en: { cards: [{ id, set, localId, name, variants, flags }], legacy: { id: row } }, ja: {…} }
 * previous: yesterday's file (or null); aliases: { oldPid: newPid } (reviewed); pins: { pid: { finish: { cm, col? } } };
 * lookups as in buildCard; today / updated: dates. Returns { file, report }; `report.pidCollisions` must be empty.
 */
export function buildPokemonPrintings({ families, previous = null, aliases = {}, pins = {}, finishes = [], reverses = [], merges = [], lookups, today, updated, built = updated }) {
  // `build` ties the file to the product price file published with it; `check` is its own manifest (see `manifestOf`), filled in at the end
  const file = { version: PRINTINGS_VERSION, updated, build: built, families: {}, prints: {} };
  const report = { counts: {}, flags: {}, flagged: {}, pidCollisions: [], aliasesApplied: [], suggestedAliases: [], gone: [], legacyMismatch: [], firstEdition: { mapped: 0, ambiguous: 0, noStamp: 0 } };
  const seen = new Map(); // lower-cased pid → pid
  for (const [family, { cards, legacy }] of Object.entries(families)) {
    const sets = {};
    const counts = { cards: cards.length, single: 0, listed: 0, finishes: 0, none: 0 };
    for (const card of cards) {
      const key = cardKey(family, card.id);
      // a renamed print takes over the links of the print it replaces (only by a reviewed alias)
      const aliasPrev = {};
      for (const [oldPid, newPid] of Object.entries(aliases)) {
        const o = parsePid(oldPid), n = parsePid(newPid);
        if (cardKey(n.family, n.id) !== key) continue;
        const old = previous?.prints?.[cardKey(o.family, o.id)]?.p.find((e) => e.x === o.slug);
        if (!old) continue;
        for (const [fin, l] of Object.entries(old.f)) aliasPrev[`${n.slug}|${fin}`] = l;
        report.aliasesApplied.push([oldPid, newPid]);
      }
      const row = legacy[card.id];
      const { status, entry, flags } = buildCard(family, card, row, previous?.prints?.[key], lookups, pins, aliasPrev, finishes, { reverses, merges });
      counts[status]++;
      (sets[card.set] ??= { s: [], l: [], f: [], n: [] })[STATUS_KEY[status]].push(card.localId);
      for (const f of new Set(flags)) { report.flags[f] = (report.flags[f] ?? 0) + 1; (report.flagged[f] ??= []).push(key); }
      if (!entry) continue;
      file.prints[key] = entry;
      for (const e of entry.p) {
        const pid = pidOf(family, card.id, e.x), low = pid.toLowerCase();
        if (seen.has(low)) report.pidCollisions.push([seen.get(low), pid]); else seen.set(low, pid);
      }
      if (entry.fe?.x != null) report.firstEdition.mapped++; else if (entry.fe?.amb) report.firstEdition.ambiguous++; else if (entry.fe?.none) report.firstEdition.noStamp++;
      // the print the published row prices must hold the row's product
      if (row?.[0] != null && entry.lg != null && !Object.values(entry.p.find((e) => e.x === entry.lg)?.f ?? {}).some((l) => l.cm === row[0])) report.legacyMismatch.push(key);
    }
    file.families[family] = { langs: FAMILIES[family], sets: Object.fromEntries(Object.entries(sets).map(([id, s]) => [id, Object.fromEntries(Object.entries(s).filter(([, l]) => l.length).map(([k, l]) => [k, packIds(l)]))])) };
    report.counts[family] = counts;
  }
  // links of prints the catalogue no longer lists are carried indefinitely (with the day they were last seen): a saved card may still
  // point at them, so a provider's mapping is never forgotten. shortcut: the file only grows, prune by hand if it ever gets large
  for (const [key, old] of Object.entries(previous?.prints ?? {})) {
    for (const e of old.p) {
      if (file.prints[key]?.p.some((x) => x.x === e.x)) continue;
      (file.prints[key] ??= { p: [], ...(old.lg != null ? { lg: old.lg } : {}) }).p.push({ ...e, gone: e.gone ?? today });
      const { family, id } = parsePid(`${PID_PREFIX}:${key}`);
      report.gone.push(pidOf(family, id, e.x));
      // a print that appeared on the same card may be its rename: suggested for review, never applied
      for (const n of file.prints[key].p) if (!n.gone && !old.p.some((o) => o.x === n.x)) report.suggestedAliases.push([pidOf(family, id, e.x), pidOf(family, id, n.x)]);
    }
  }
  // retired print ids stay in the file for good (the app also ships them): a saved card keeps the id it was given. Each must lead to a live print.
  if (Object.keys(aliases).length) {
    file.aliases = { ...aliases };
    report.aliasesInvalid = aliasProblems(aliases);
    report.aliasesBroken = Object.entries(aliases).filter(([, to]) => { const { family, id, slug } = parsePid(to); return !file.prints[cardKey(family, id)]?.p.some((e) => e.x === slug && !e.gone); });
  }
  file.check = manifestOf(file);
  return { file, report };
}

/**
 * What a whole file holds, counted from the file itself: per catalogue family its sets, its cards (every id of every status list),
 * the cards with their own entry (`listed`) and the entries stored. The build writes it into the file and a reader recounts: a file
 * cut off anywhere, or one from another build than its price file, no longer adds up.
 */
export function manifestOf(file) {
  const out = {};
  for (const [family, { sets }] of Object.entries(file.families)) {
    const n = (k) => Object.values(sets).reduce((t, lists) => t + unpackIds(lists[k] ?? []).length, 0);
    out[family] = { sets: Object.keys(sets).length, cards: n('s') + n('l') + n('f') + n('n'), listed: n('l'), entries: Object.keys(file.prints).filter((k) => k.startsWith(`${family}:`)).length };
  }
  return out;
}

/** The smallest a real file can be, per family, taken from the first real build (en 24,021 cards, ja 18,660): a small, self-consistent file must not pass. */
export const MIN_CARDS = { en: 20000, ja: 15000 };
/** A family may not lose more than this share of its cards from one build to the next. */
export const MAX_DROP = 0.05;

/** Refuses a file that is far smaller than the real one, or than yesterday's (throws: the caller keeps yesterday's file). */
export function checkComplete(file, previous) {
  for (const [family, min] of Object.entries(MIN_CARDS)) {
    const now = file.check?.[family]?.cards ?? 0;
    if (now < min) throw new Error(`${family}: only ${now} cards in the printings (at least ${min} expected)`);
    const before = previous?.check?.[family]?.cards;
    if (before && now < before * (1 - MAX_DROP)) throw new Error(`${family}: ${now} cards, ${before} yesterday (more than ${MAX_DROP * 100}% fewer)`);
  }
}

export const PRODUCT_PRICES_VERSION = 1;
const price = (x) => (typeof x === 'number' && x > 0 ? Math.round(x * 100) / 100 : null);
/** Every Cardmarket product the printings point at: a link's product, its second product (`alt`) and the one today's evidence names (`today`). */
export function productsOf(file) {
  const out = new Set();
  for (const e of Object.values(file.prints)) for (const p of e.p) for (const l of Object.values(p.f)) for (const x of [l.cm, ...(l.alt ?? []), l.today]) if (x != null) out.add(x);
  return out;
}
/**
 * The price rows of those products, from Cardmarket's guide: [idProduct, trend, avg30, trendHolo, avg30Holo, avg7, avg1, avg7Holo].
 * A product the guide has no entry for still gets a row, of nulls: "Cardmarket gives it no price" is then told apart from "not published".
 * `build` is the printings file's, so a reader can tell that two cached files belong together; `count` lets it see a cut-off one.
 */
export function buildProductPrices(file, guideOf, updated) {
  const rows = [...productsOf(file)].sort((a, b) => a - b).map((id) => {
    const g = guideOf.get(id);
    return [id, price(g?.trend), price(g?.avg30), price(g?.['trend-holo']), price(g?.['avg30-holo']), price(g?.avg7), price(g?.avg1), price(g?.['avg7-holo'])];
  });
  return { version: PRODUCT_PRICES_VERSION, updated, build: file.build, columns: ['idProduct', 'trend', 'avg30', 'trendHolo', 'avg30Holo', 'avg7', 'avg1', 'avg7Holo'], count: rows.length, rows };
}

/** A link as stored: defaults (no product, no column, no filter) left out. `fullLink` puts them back. */
const compactLink = (l) => Object.fromEntries(Object.entries(l).filter(([k, x]) => !((k === 'cm' || k === 'col') && x == null) && !(k === 'flt' && !x.length)));
export const fullLink = (l) => ({ cm: null, col: null, flt: [], ...l });
/** The file as published: links without their defaults (about a quarter smaller). Everything reads links through `fullLink`/`lookupPrint`. */
export function compactFile(file) {
  return { ...file, prints: Object.fromEntries(Object.entries(file.prints).map(([k, e]) => [k, { ...e, p: e.p.map((pr) => ({ ...pr, f: Object.fromEntries(Object.entries(pr.f).map(([fin, l]) => [fin, compactLink(l)])) })) }])) };
}

/** Yesterday's file is usable only in its own format. */
export function readablePrevious(json) {
  return json && json.version === PRINTINGS_VERSION && json.prints && typeof json.prints === 'object' && json.families ? json : null;
}

const FINISH_CODE = { normal: 'n', holo: 'h', reverse: 'r' };
/**
 * What the file says about a card's print and finish (for a consumer and the tests): { status, pid, link }, `link` being
 * { cm, col, flt } for the finish asked. A card in no list is `absent`: never a standard print. A `single` card has no entry:
 * its one print is the published row's product, a reverse finish being that product's holo column; a finish the published row
 * does not list (its version code) has no link, never an invented one. `legacyRow` is the card's published price row.
 */
export function lookupPrint(file, family, card, { slug = '', finish = 'normal' } = {}, legacyRow = null) {
  const lists = file.families[family]?.sets?.[card.set];
  const found = lists && Object.entries(STATUS_KEY).find(([, k]) => unpackIds(lists[k] ?? []).includes(card.localId))?.[0];
  const pid = pidOf(family, card.id, slug);
  if (found === 'single') {
    const known = !!legacyRow && String(legacyRow[6] ?? '').includes(FINISH_CODE[finish] ?? '?');
    return { status: found, pid: known ? pid : null, link: known ? { cm: legacyRow[0], col: finish === 'reverse' ? 'h' : null, flt: finish === 'reverse' ? ['reverse'] : [] } : null };
  }
  if (found !== 'listed') return { status: found ?? 'absent', pid: null, link: null };
  const stored = file.prints[cardKey(family, card.id)]?.p.find((e) => e.x === slug)?.f?.[finish];
  return { status: found, pid: stored ? pid : null, link: stored ? fullLink(stored) : null };
}
