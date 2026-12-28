// Builds the small price files CollectThemAll reads, from Cardmarket's free daily price guide and product catalogue.
// Run: node scripts/build.mjs [--from <folder with downloaded files>]
// Writes data/onepiece.json, data/sealed.json, data/meta.json and, once a week, data/history/<date>.csv.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildJapanese, cardFacts, downloadJapanese, keepSets, unprovenTcgdex } from './pokemonJa.mjs';
import { downloadEnglish, matchEnglishImages } from './pokemonImages.mjs';
import { buildReleaseDates, downloadReleaseSources } from './releaseDates.mjs';
import { downloadOnePieceGroups, matchOnePieceImages } from './onepieceImages.mjs';
import { buildEvidence } from './pokemonEvidence.mjs';
import { buildPokemonPrintings, buildProductPrices, checkComplete, compactFile, parseVariants, readablePrevious as readablePokemonPrintings, unpackIds } from './pokemonPrintings.mjs';
import { coherence } from './datasets.mjs';
import { cloneTcgdex, commitDate, priceCards, readDataFolder, tcgplayerVersions, versionsOfCode, withVersions } from './tcgdexPrices.mjs';
import { checkJapanese, matchProducts } from './cardmarketMatch.mjs';
import { expansionLabels, onePieceExtras, pokemonExtras } from './cardmarketExtras.mjs';
import { buildPrintings, catalogue, productCodes, productLookups, readableHistory, readablePrevious } from './printings.mjs';
import { tmpdir } from 'node:os';
import { classifyExpansion, expansionReport, kindOfClass } from './expansionClass.mjs';
import { detectCorrections, nextCorrections } from './corrections.mjs';
import { buildDon, checkDon, checkPins, COLUMNS as DON_COLUMNS } from './onepieceDon.mjs';
import { checkDonArt, matchDonArt, OFF as DON_ART_OFF } from './onepieceDonArt.mjs';

const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
const GAMES = { pokemon: 6, onepiece: 18 };
const OUT = new URL('../data/', import.meta.url).pathname;
const from = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : null;

async function load(path) {
  if (from) return JSON.parse(await readFile(join(from, path.split('/').pop()), 'utf8'));
  for (let attempt = 1; ; attempt++) {
    try {
      // a time limit, so a hanging source can't stall the whole run past the job's limit (and lose the day)
      const res = await fetch(`${CM}/${path}`, { headers: { 'User-Agent': 'collectthemall-prices (personal collection app)' }, signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= 3) throw new Error(`${path}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

const num = (x) => (typeof x === 'number' && x > 0 ? Math.round(x * 100) / 100 : null);
/** [trend, avg30, low, avg7, avg1] — the app uses trend, then the 30-day average; the 7- and 1-day averages show
 * where a price is going (added at the end, so older versions of the app read the rows as before). */
/** The names of these expansions only. */
const labelsFor = (labels, ids) => Object.fromEntries([...new Set(ids)].filter((id) => labels[id]).map((id) => [id, labels[id]]));
const priceRow = (g) => (g ? [num(g.trend), num(g.avg30), num(g.low), num(g.avg7), num(g.avg1)] : [null, null, null, null, null]);

const CODE = /\(([A-Z]{1,4}\d{0,2}-\d{2,3})\)/;

/**
 * One Piece singles: Cardmarket names every version of a card the same ("Shanks (OP01-120)"), in separate expansions
 * for English and for Japanese ("Non-English") prints. For each card code we find the main English and Japanese
 * expansion of its set (the expansion whose cards mostly carry that set's prefix, told apart by the "(Non-English)"
 * boxes in it; Asia-only English expansions are left out) and list the versions in Cardmarket's product order: normal, then parallels.
 */
export function indexOnePiece(singles, nonsingles) {
  const boxNames = new Map();
  for (const p of nonsingles) boxNames.set(p.idExpansion, [...(boxNames.get(p.idExpansion) ?? []), p.name]);
  const classOf = (exp) => classifyExpansion(boxNames.get(exp) ?? []);
  const kindOf = (exp) => kindOfClass(classOf(exp));

  const byExp = new Map();
  for (const p of singles) {
    const m = CODE.exec(p.name);
    if (!m) continue;
    const code = m[1];
    if (!byExp.has(p.idExpansion)) byExp.set(p.idExpansion, new Map());
    const codes = byExp.get(p.idExpansion);
    codes.set(code, [...(codes.get(code) ?? []), p.idProduct]);
  }
  // Main expansions per prefix and language: many products with that prefix, and mostly that prefix (count × share).
  // A promo expansion mixing many sets (Japanese DON!! and participation packs: 20 ST01 cards, all special prints) must
  // not win over the set's own (the Japanese Straw Hat Crew deck: 18 ST01 cards, nothing else).
  const pickMain = (kindFn) => {
    const main = new Map();
    const seen = new Map(); // every expansion that passes the rule, by key: a release can be spread over two (OP14-EB04 and OP15-EB04 both hold EB04 cards)
    for (const [exp, codes] of byExp) {
      const kind = kindFn(exp);
      if (kind === 'skip') continue;
      const prefixes = new Map();
      let total = 0;
      for (const [code, ids] of codes) { prefixes.set(code.split('-')[0], (prefixes.get(code.split('-')[0]) ?? 0) + ids.length); total += ids.length; }
      // A collection mixing many sets, none a quarter of it (Chinese New Year Red Envelope: 44 codes, 43 cards at most),
      // stands for none of them; premium boosters are such mixes by nature (The Best: few cards of their own PRB01 code).
      const mixed = Math.max(0, ...[...prefixes].filter(([p]) => p !== 'P').map(([, n]) => n)) < total / 4; // promo cards (P-…) are no set
      for (const [prefix, n] of prefixes) {
        if (prefix === 'P') continue;
        if (!prefix.startsWith('PRB') && (mixed || (n <= 2 && n / total < 0.05))) continue; // …or holds a stray card or two of it
        const key = `${prefix}|${kind}`, score = (n * n) / total;
        (seen.get(key) ?? seen.set(key, []).get(key)).push({ exp, n, share: n / total });
        const cur = main.get(key);
        if (!cur || score > cur.score) main.set(key, { exp, n, score });
      }
    }
  return { main, seen };
  };
  const { main, seen } = pickMain(kindOf);
  // Other expansions that hold a real share of a prefix's cards (10 or more, a tenth of the expansion): where the main one
  // lacks a code, that expansion's products stand for it (never added to the main's: versions would double)
  const alsoMain = new Map([...seen].map(([key, list]) => [key, list.filter((x) => x.exp !== main.get(key).exp && x.n >= 10 && x.share >= 0.1).sort((a, b) => b.n - a.n || a.exp - b.exp)]).filter(([, l]) => l.length));
  // The Asia Region Legal expansions, for the printings only (the legacy output above does not read them): the same rule, kept apart
  const mainAsia = pickMain((exp) => (classOf(exp) === 'asia' ? 'as' : 'skip')).main;
  return { byExp, main, alsoMain, mainAsia, kindOf, classOf };
}

export function buildOnePiece(singles, nonsingles, guide, index = indexOnePiece(singles, nonsingles)) {
  const price = new Map(guide.map((g) => [g.idProduct, g]));
  const { byExp, main, kindOf } = index;
  const cards = {};
  const add = (code, lang, ids) => {
    const rows = ids.sort((a, b) => a - b).map((id) => [id, ...priceRow(price.get(id))]);
    (cards[code] ??= {})[lang] = rows;
  };
  for (const [key, { exp }] of main) {
    const [, lang] = key.split('|');
    const prefix = key.split('|')[0];
    for (const [code, ids] of byExp.get(exp)) if (code.startsWith(`${prefix}-`)) add(code, lang, [...ids]);
  }
  for (const [key, list] of index.alsoMain ?? []) {
    const [prefix, lang] = key.split('|');
    for (const { exp } of list) for (const [code, ids] of byExp.get(exp)) if (code.startsWith(`${prefix}-`) && !cards[code]?.[lang]) add(code, lang, [...ids]);
  }
  // Promos (P-001…) are spread over many event expansions: every product with the code, in release order, the English
  // and the Japanese prints apart (as the expansions tell them).
  const promos = new Map();
  for (const [exp, codes] of byExp) {
    const kind = kindOf(exp);
    if (kind === 'skip') continue;
    for (const [code, ids] of codes) if (code.startsWith('P-')) promos.set(`${code}|${kind}`, [...(promos.get(`${code}|${kind}`) ?? []), ...ids]);
  }
  for (const [key, ids] of promos) { const [code, lang] = key.split('|'); add(code, lang, ids); }
  return cards;
}

/** A product's price for ranking: its trend, unless far from the 30-day average (it jumps for cards that rarely sell). */
function steadyValue(g) {
  const tr = num(g?.trend), a30 = num(g?.avg30);
  return (tr != null && a30 != null && (tr < a30 / 3 || tr > a30 * 3) ? a30 : tr ?? a30) ?? num(g?.low);
}

/**
 * Which Cardmarket product is which version of a set's own cards. Cardmarket names them all the same, and its product
 * order isn't the version order: alternate arts are often listed before the normal card (OP02: the parallels were added
 * while the set was previewed). OPTCG has a (US) market price for each version: the versions and products are paired
 * in price order, each version with the product closest in price when Cardmarket sells more versions than OPTCG lists
 * (pre-release, promo prints…; those stay after, as before). A card OPTCG lists only once (starter decks) gets the
 * cheapest product. Row i then is version _p{i}, as the app reads it.
 * Without OPTCG for a card, yesterday's order is kept when the products are the same; otherwise Cardmarket's order.
 * Changes `cards` in place; returns how many cards were reordered.
 */
export function orderVersions(cards, optcgSets, previous = {}, byId = {}) {
  const known = new Map();
  // OPTCG sometimes gives two versions the same picture code (OP13-084: the normal card and its Parallel). The cheaper
  // one is the version the code stands for; the other ("twin") gets the closest left-over product, under its own app id
  // in byId (the app tells them apart by id, as it does reprints).
  const twins = new Map();
  for (const [setId, list] of Object.entries(optcgSets)) for (const { id, card: c } of appIds(list ?? [])) {
    if (!setPrefixes(setId).some((p) => c.card_set_id.startsWith(`${p}-`))) continue; // reprints: see buildReprints
    const m = known.get(c.card_set_id) ?? new Map();
    known.set(c.card_set_id, m);
    const entry = { v: versionOf(c.card_image_id), usd: num(c.market_price), setId, id };
    const had = m.get(c.card_image_id);
    if (!had) { m.set(c.card_image_id, entry); continue; }
    const [keep, twin] = entry.usd != null && (had.usd == null || entry.usd < had.usd) ? [entry, had] : [had, entry];
    m.set(c.card_image_id, keep);
    if (twin.usd != null) twins.set(c.card_set_id, [...(twins.get(c.card_set_id) ?? []), twin]);
  }
  // a row's price for pairing: [idProduct, trend, avg30, low, …]
  const eur = (r) => steadyValue({ trend: r[1], avg30: r[2], low: r[3] });
  const gap = (r, usd) => { const e = eur(r); return e == null ? 1 : Math.abs(Math.log(Math.max(e, 0.01)) - Math.log(Math.max(usd, 0.01))); };
  let reordered = 0;
  for (const [code, langs] of Object.entries(cards)) for (const [lang, rows] of Object.entries(langs)) {
    if (rows.length < 2) continue;
    const vs = [...(known.get(code)?.values() ?? [])].sort((a, b) => a.v - b.v);
    let next = null;
    if (vs.length === 1) {
      // only the normal card listed (starter decks): it is the cheapest product; the others are special prints
      const cheapest = [...rows].sort((a, b) => (eur(a) ?? Infinity) - (eur(b) ?? Infinity) || a[0] - b[0])[0];
      next = [cheapest, ...rows.filter((r) => r !== cheapest)];
    } else if (vs.length >= 2 && vs.length <= rows.length && vs.every((x, i) => (i === 0 || x.v > vs[i - 1].v) && x.usd != null)
      && vs[vs.length - 1].v + 1 <= rows.length) {
      // (version numbers may skip one, e.g. _p0, _p1, _p3: the skipped places take the products no version claims)
      const byUsd = [...vs].sort((a, b) => a.usd - b.usd || a.v - b.v);
      const byEur = [...rows].sort((a, b) => (eur(a) ?? Infinity) - (eur(b) ?? Infinity) || a[0] - b[0]);
      // the cheapest-to-dearest pairing that keeps prices closest (one product each; all of them when the counts match)
      const n = byUsd.length, m = byEur.length;
      const cost = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(Infinity));
      for (let j = 0; j <= m; j++) cost[0][j] = 0;
      for (let i = 1; i <= n; i++) for (let j = i; j <= m; j++) cost[i][j] = Math.min(cost[i][j - 1], cost[i - 1][j - 1] + gap(byEur[j - 1], byUsd[i - 1].usd));
      next = new Array(vs[vs.length - 1].v + 1);
      for (let i = n, j = m; i > 0; j--) if (cost[i][j] !== cost[i][j - 1]) { next[byUsd[i - 1].v] = byEur[j - 1]; i--; }
      const used = new Set(next.filter(Boolean));
      const spare = rows.filter((r) => !used.has(r));
      for (let k = 0; k < next.length; k++) if (!next[k]) next[k] = spare.shift();
      next.push(...spare);
    } else if (!vs.length) {
      // no OPTCG today: yesterday's pairing, if it was of the same products
      const before = previous[code]?.[lang]?.map((r) => r[0]);
      const ids = rows.map((r) => r[0]);
      if (before?.length === ids.length && before.every((id) => ids.includes(id))) next = before.map((id) => rows.find((r) => r[0] === id));
    }
    if (next && vs.length) {
      const claimed = new Set(vs.map((x) => next[x.v]));
      const left = next.filter((r) => !claimed.has(r));
      for (const t of (twins.get(code) ?? []).sort((a, b) => a.usd - b.usd)) {
        const best = left.sort((a, b) => gap(a, t.usd) - gap(b, t.usd))[0];
        if (!best) break;
        left.splice(left.indexOf(best), 1);
        (byId[`${t.setId}|${t.id}`] ??= {})[lang] = best;
      }
    }
    if (next && next.some((r, i) => r !== rows[i])) { langs[lang] = next; reordered++; }
  }
  return reordered;
}

/* ------------------------------------------------------------------ reprints (PRB, Extra Boosters, special cards, decks) */

/** The card-code prefixes of an OPTCG set: "OP-05" → OP05, "PRB-01" → PRB01, "OP14-EB04" → OP14 and EB04. */
export function setPrefixes(setId) {
  return /^[A-Z]+-\d+$/.test(setId) ? [setId.replace('-', '')] : setId.split('-');
}

const versionOf = (imageId) => { const m = /_p(\d+)$/i.exec(imageId); return m ? Number(m[1]) : 0; };
function compareNumbers(a, b) {
  const na = parseInt(a, 10), nb = parseInt(b, 10);
  const ia = isNaN(na), ib = isNaN(nb);
  if (ia !== ib) return ia ? 1 : -1;
  if (!ia && na !== nb) return na - nb;
  return a.localeCompare(b, undefined, { numeric: true });
}
function versionSlug(name) {
  const labels = [...name.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]).filter((l) => !/^\d+$/.test(l));
  return labels.join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** The ids the app gives the cards of a set (same order and rules as its sortCards and refsFromOP). */
export function appIds(cards) {
  const sorted = [...cards].sort((a, b) => compareNumbers(a.card_set_id.split('-').pop() ?? '', b.card_set_id.split('-').pop() ?? '')
    || a.card_set_id.localeCompare(b.card_set_id) || versionOf(a.card_image_id) - versionOf(b.card_image_id));
  const count = new Map();
  sorted.forEach((c) => count.set(c.card_image_id, (count.get(c.card_image_id) ?? 0) + 1));
  const used = new Set();
  return sorted.map((c, i) => {
    let id = c.card_image_id;
    // (a version with no name of its own is "base", as in the app: never its place in the list)
    if ((count.get(id) ?? 0) > 1) id = `${c.card_image_id}~${versionSlug(c.card_name) || 'base'}`;
    while (used.has(id)) id = `${id}-${i}`;
    used.add(id);
    return { id, card: c };
  });
}

const isReprint = (c) => /_r\d+$/i.test(c.card_image_id) || /\(Reprint\)/i.test(c.card_name);
const byNumber = (a, b) => (a === b ? 0 : a === Infinity ? 1 : b === Infinity ? -1 : a - b);

/**
 * The sets whose reprints are priced by their own products only. It never loses a set: on a day OPTCG can't be read,
 * a reprint in a dropped set would take the original card's price (most sets have no rows in byId to be kept by).
 */
export const reprintSetsOf = (available, kept, previous) => [...new Set([...Object.keys(available), ...kept, ...(previous ?? [])])].sort();

/**
 * Cards a set reprints from other sets (every PRB card, Extra Booster and deck reprints, special cards in boosters).
 * Cardmarket lists them in the reprinting set's own English and Japanese expansions, every version under the same
 * name; OPTCG tells the versions apart and has a (US) market price for each. Within one card code, versions and
 * Cardmarket products are matched by price rank. The Japanese print usually has no plain "Reprint" version: when a
 * language has fewer products, reprints are left out of the match. Any other difference in count is left unmatched.
 * Returns prices keyed by "<set id>|<the app's card id>".
 */
export function buildReprints(optcgSets, guide, index) {
  const price = new Map(guide.map((g) => [g.idProduct, g]));
  const value = (id) => steadyValue(price.get(id)) ?? Infinity;
  const { byExp, main } = index;
  const byId = {};
  const report = { sets: 0, matched: 0, unmatched: [], noExpansion: [] };
  for (const [setId, list] of Object.entries(optcgSets)) {
    const prefixes = setPrefixes(setId);
    const exps = Object.fromEntries(['en', 'ja'].map((lang) => [lang, prefixes.map((p) => main.get(`${p}|${lang}`)?.exp).filter((e) => e != null)]));
    if (!exps.en.length && !exps.ja.length) { report.noExpansion.push(setId); continue; }
    report.sets++;
    const guests = new Map();
    for (const ref of appIds(list)) {
      const code = ref.card.card_set_id;
      if (prefixes.some((p) => code.startsWith(`${p}-`))) continue;
      guests.set(code, [...(guests.get(code) ?? []), ref]);
    }
    for (const [code, versions] of guests) {
      for (const lang of ['en', 'ja']) {
        const products = [...new Set(exps[lang].flatMap((e) => byExp.get(e)?.get(code) ?? []))];
        if (!products.length) continue;
        let vs = versions;
        if (products.length < vs.length) vs = vs.filter((v) => !isReprint(v.card));
        if (products.length !== vs.length) { report.unmatched.push(`${setId} ${code} ${lang}: ${versions.length} versions, ${products.length} products`); continue; }
        const v = [...vs].sort((a, b) => byNumber(a.card.market_price ?? Infinity, b.card.market_price ?? Infinity) || versionOf(a.card.card_image_id) - versionOf(b.card.card_image_id));
        const p = [...products].sort((a, b) => byNumber(value(a), value(b)) || a - b);
        v.forEach((ref, i) => { (byId[`${setId}|${ref.id}`] ??= {})[lang] = [p[i], ...priceRow(price.get(p[i]))]; report.matched++; });
      }
    }
  }
  return { byId, report };
}

const OPTCG = 'https://optcgapi.com/api';
async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'collectthemall-prices (personal collection app)' }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= 3) throw new Error(`${url}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

/** Every OPTCG booster set and starter deck with its cards; a set that can't be read today is left out (null). */
async function loadOptcgSets() {
  const [sets, decks] = await Promise.all([getJson(`${OPTCG}/allSets/`), getJson(`${OPTCG}/allDecks/`)]);
  const ids = [...sets.map((s) => ['sets', s.set_id]), ...decks.map((d) => ['decks', d.structure_deck_id])];
  const out = {};
  for (const [kind, id] of ids) {
    try { const list = await getJson(`${OPTCG}/${kind}/${encodeURIComponent(id)}/`); out[id] = Array.isArray(list) ? list : null; }
    catch { out[id] = null; }
  }
  // decks with cards that the deck list leaves out (ST-29 Egghead), straight from the starter cards
  try {
    const cards = await getJson(`${OPTCG}/allSTCards/`);
    for (const c of Array.isArray(cards) ? cards : []) if (c?.set_id && !(c.set_id in out)) (out[`~${c.set_id}`] ??= []).push(c);
    for (const key of Object.keys(out).filter((k) => k.startsWith('~'))) { out[key.slice(1)] = out[key]; delete out[key]; }
  } catch { /* the deck list's decks are enough */ }
  return out;
}

/** OPTCG's promo cards (P-001…, and promos that carry a booster's code). Not part of the legacy files. */
async function loadPromos() {
  const list = await getJson(`${OPTCG}/allPromos/`);
  if (!Array.isArray(list) || list.length < 500) throw new Error(`only ${list?.length} promos`);
  return list;
}

const SEALED_SKIP = /lots?$|^PCG Set|Set$|Coins$/i;

export function buildSealed(game, nonsingles, guide) {
  const price = new Map(guide.map((g) => [g.idProduct, g]));
  return nonsingles
    .filter((p) => !SEALED_SKIP.test(p.categoryName))
    .map((p) => [p.idProduct, game, p.name, p.categoryName.replace(/^(Pokémon|One Piece)\s*/, ''), ...priceRow(price.get(p.idProduct))]);
}

async function main() {
  const [pkGuide, pkSealed, pkSingles, opGuide, opSingles, opSealed] = await Promise.all([
    load(`priceGuide/price_guide_${GAMES.pokemon}.json`),
    load(`productList/products_nonsingles_${GAMES.pokemon}.json`),
    load(`productList/products_singles_${GAMES.pokemon}.json`),
    load(`priceGuide/price_guide_${GAMES.onepiece}.json`),
    load(`productList/products_singles_${GAMES.onepiece}.json`),
    load(`productList/products_nonsingles_${GAMES.onepiece}.json`),
  ]);
  const check = (f, key, min) => { if (!Array.isArray(f?.[key]) || f[key].length < min) throw new Error(`unexpected file: ${key} has ${f?.[key]?.length}`); };
  check(pkGuide, 'priceGuides', 10000); check(opGuide, 'priceGuides', 3000);
  check(pkSealed, 'products', 1000); check(pkSingles, 'products', 30000); check(opSingles, 'products', 3000); check(opSealed, 'products', 100);

  const updated = opGuide.createdAt ?? pkGuide.createdAt ?? new Date().toISOString();
  // when this build ran: onepiece.json and the corrections ledger carry it, so an app applies a correction only to prices built at or after it (the Cardmarket file's date is the same for a rerun)
  const BUILT = new Date().toISOString();
  // one id for everything this run writes (files carry it so a mix of two builds can be told); the run's number only on GitHub
  const BUILD_ID = `${BUILT.replace(/[-:.TZ]/g, '')}-${process.env.GITHUB_RUN_ID ?? 'local'}`;
  // when each source's own data is from, published in meta.json: a source that failed is absent or older than the build
  // every source is listed from the start: one that is not read today stays null, so the app can tell "not read" from "not reported"
  const sources = Object.fromEntries(['cardmarketOnePiece', 'cardmarketPokemon', 'tcgplayer', 'tcgdex', 'optcg', 'ecb'].map((k) => [k, null]));
  // What each part of today's build did, published in meta.json (anyone can read it) and, on GitHub, as warnings on
  // the run's page: a part that can't be rebuilt keeps yesterday's files without failing the whole run.
  const parts = {};
  const done = (name, detail) => { parts[name] = { ok: true, ...detail }; };
  const keptPart = (name, err) => {
    parts[name] = { ok: false, kept: 'yesterday', error: String(err?.message ?? err) };
    console.warn(`${name} not updated: ${parts[name].error}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::warning title=${name} kept from yesterday::${parts[name].error.replace(/\r?\n/g, ' ')}`);
  };
  const index = indexOnePiece(opSingles.products, opSealed.products);
  const onepiece = buildOnePiece(opSingles.products, opSealed.products, opGuide.priceGuides, index);

  // Reprints need OPTCG's version list. If OPTCG can't be reached, yesterday's matches are kept (with today's prices
  // where the product is the same).
  let previous = {};
  try { previous = JSON.parse(await readFile(join(OUT, 'onepiece.json'), 'utf8')); } catch { /* first run */ }
  let optcgSets = {};
  let optcgError = null;
  try { optcgSets = await loadOptcgSets(); } catch (err) { optcgError = err; }
  const available = Object.fromEntries(Object.entries(optcgSets).filter(([, list]) => list));
  const { byId, report } = buildReprints(available, opGuide.priceGuides, index);
  const reordered = orderVersions(onepiece, available, previous.cards, byId);
  console.log(`One Piece versions: ${reordered} cards put in version order by price.`);
  const guidePrice = new Map(opGuide.priceGuides.map((g) => [g.idProduct, g]));
  const kept = new Set();
  for (const [key, langs] of Object.entries(previous.byId ?? {})) {
    const setId = key.split('|')[0];
    if (available[setId]) continue;
    kept.add(setId);
    byId[key] = Object.fromEntries(Object.entries(langs).map(([lang, row]) => [lang, [row[0], ...priceRow(guidePrice.get(row[0]))]]));
  }
  const reprintSets = reprintSetsOf(available, kept, previous.reprintSets);
  if (optcgError || kept.size) keptPart('One Piece reprints', optcgError ?? `OPTCG didn't give: ${[...kept].join(', ')}`);
  else done('One Piece reprints', { versions: report.matched, sets: report.sets, unmatchedCodes: report.unmatched.length });
  console.log(`Reprints: ${report.matched} versions matched in ${report.sets} sets; ${report.unmatched.length} codes left unmatched; kept from yesterday: ${[...kept].join(', ') || 'none'}; sets without a Cardmarket expansion: ${report.noExpansion.join(', ') || 'none'}.`);
  // TCGplayer's One Piece catalogue, read once: the pictures below and the DON!! candidate pictures further down.
  const tcgOnePiece = downloadOnePieceGroups();
  tcgOnePiece.catch(() => { /* handled where it is read */ });
  // OPTCG gives Manga / SP / Super Alternate Art versions the normal card's picture: they take TCGplayer's. Without
  // today's OPTCG sets or TCGplayer, yesterday's file stays.
  try {
    if (optcgError || kept.size) throw new Error('OPTCG sets incomplete today');
    const images = matchOnePieceImages(available, await tcgOnePiece);
    await writeFile(join(OUT, 'onepiece-images.json'), JSON.stringify({ updated, base: 'https://tcgplayer-cdn.tcgplayer.com/product/', images }));
    done('One Piece pictures', { fixed: Object.keys(images).length });
    console.log(`One Piece pictures: ${Object.keys(images).length} versions take TCGplayer's picture.`);
  } catch (err) {
    keptPart('One Piece pictures', err);
  }
  const sealed = [
    ...buildSealed('pokemon', pkSealed.products, pkGuide.priceGuides),
    ...buildSealed('onepiece', opSealed.products, opGuide.priceGuides),
  ];
  await mkdir(join(OUT, 'history'), { recursive: true });
  // Versions Cardmarket sells that OPTCG doesn't list (Asian-exclusive promos, special prints…), by code.
  const opCovered = new Set();
  for (const langs of Object.values(onepiece)) for (const rows of Object.values(langs)) for (const r of rows) opCovered.add(r[0]);
  for (const langs of Object.values(byId)) for (const r of Object.values(langs)) opCovered.add(r[0]);
  const opBoxes = new Map();
  for (const x of opSealed.products) opBoxes.set(x.idExpansion, [...(opBoxes.get(x.idExpansion) ?? []), x.name]);
  const opKind = (exp) => (['english', 'pre-errata'].includes(index.classOf(exp)) ? 'en' : 'ja');
  const extras = onePieceExtras(opSingles.products, opGuide.priceGuides, opCovered, opKind, priceRow);
  done('One Piece special versions', { versions: Object.values(extras).reduce((n, l) => n + l.length, 0), codes: Object.keys(extras).length });
  // Rows whose product changed since yesterday are corrections, not market moves: listed so the app can keep them out of gains and losses.
  // Each entry carries `built` (also in onepiece.json): a device that has not read these prices yet can tell the entry does not apply to it.
  try {
    let previousCorrections = null;
    try { previousCorrections = JSON.parse(await readFile(join(OUT, 'onepiece-corrections.json'), 'utf8')); } catch { /* none yet */ }
    const entries = detectCorrections(previous.cards ? { cards: previous.cards, byId: previous.byId ?? {} } : null, { cards: onepiece, byId }, updated.slice(0, 10));
    await writeFile(join(OUT, 'onepiece-corrections.json'), JSON.stringify(nextCorrections(previousCorrections, entries.map((e) => ({ ...e, built: BUILT })), updated.slice(0, 10), updated)));
    done('One Piece corrections', { today: entries.length });
  } catch (err) { keptPart('One Piece corrections', err); }
  await writeFile(join(OUT, 'onepiece.json'), JSON.stringify({ updated, built: BUILT, buildId: BUILD_ID, columns: ['idProduct', 'trend', 'avg30', 'low', 'avg7', 'avg1'], cards: onepiece, reprintSets, byId, extras, extraSets: labelsFor(expansionLabels(opSealed.products), Object.values(extras).flat().map((r) => r[2])) }));
  await writeFile(join(OUT, 'sealed.json'), JSON.stringify({ updated, columns: ['idProduct', 'game', 'name', 'category', 'trend', 'avg30', 'low', 'avg7', 'avg1'], products: sealed }));
  // One Piece DON!! cards (no card code: apart from the card index). A short or odd source keeps yesterday's file untouched.
  try {
    let previousDon = null;
    try { previousDon = JSON.parse(await readFile(join(OUT, 'onepiece-don.json'), 'utf8')); } catch { /* first run */ }
    const { rows, expansions, report } = buildDon(opSingles.products, opSealed.products, opGuide.priceGuides, priceRow, previousDon);
    checkDon(report, previousDon);
    const pins = checkPins(JSON.parse(await readFile(new URL('./donPins.json', import.meta.url), 'utf8')), rows);
    await writeFile(join(OUT, 'onepiece-don.json'), JSON.stringify({
      updated, built: BUILT, buildId: BUILD_ID, columns: DON_COLUMNS,
      // the dates of the Cardmarket files this was read from (`updated` can fall back to another file's date)
      from: { priceGuide: opGuide.createdAt ?? null, products: opSingles.createdAt ?? null },
      products: rows, expansions, pins,
    }));
    done('One Piece DON!!', report);
    console.log(`One Piece DON!!: ${report.listed} listed, ${report.priced} priced, ${report.noGuideRow} with no price row, ${report.carried} kept though no longer listed.`);
  } catch (err) { keptPart('One Piece DON!!', err); }

  // Candidate pictures for those products (display only, never a price): reported apart from `parts`, so that a failed
  // day keeps yesterday's file without marking any price as old or holding back a snapshot.
  let donArt = { ok: true };
  try {
    const { products } = JSON.parse(await readFile(join(OUT, 'onepiece-don.json'), 'utf8'));
    const art = DON_ART_OFF ? { cards: {}, products: {} } : matchDonArt(products, await tcgOnePiece);
    if (!DON_ART_OFF) checkDonArt(art);
    await writeFile(join(OUT, 'onepiece-don-art.json'), JSON.stringify({ updated, built: BUILT, buildId: BUILD_ID, off: DON_ART_OFF, ...art }));
    donArt = { ok: true, products: Object.keys(art.products).length, pictures: Object.keys(art.cards).length };
    console.log(`One Piece DON!! pictures: ${donArt.products} products, ${donArt.pictures} pictures${DON_ART_OFF ? ' (switched off)' : ''}.`);
  } catch (err) {
    donArt = { ok: false, error: String(err.message ?? err) };
    console.log(`One Piece DON!! pictures: kept from yesterday (${donArt.error})`);
  }

  // One Piece printings (additive: a file of its own, the legacy files above are written as before). Links between a
  // printing and its Cardmarket product are frozen in yesterday's file; pins, aliases and reviews are in the repository.
  // If OPTCG can't be read, yesterday's links stay and only their prices are refreshed; with nothing to keep, nothing is written.
  try {
    const read = async (name) => JSON.parse(await readFile(new URL(`./${name}`, import.meta.url), 'utf8'));
    // yesterday's file and the permanent ledger: if either exists and can't be read, nothing is replaced
    const readOld = async (name, usable) => {
      let json = null;
      try { json = JSON.parse(await readFile(join(OUT, name), 'utf8')); } catch (err) { if (err.code !== 'ENOENT') throw new Error(`${name} can't be read: not replaced`); return null; }
      if (!usable(json)) throw new Error(`${name} is in another format: not replaced`);
      return json;
    };
    const previousPrintings = await readOld('onepiece-printings.json', readablePrevious);
    const previousHistory = await readOld('onepiece-printings-history.json', readableHistory);
    let promos = null, promosError = null;
    try { promos = await loadPromos(); } catch (err) { promosError = err; }
    if (optcgError && !previousPrintings) throw optcgError;
    const catalog = catalogue({ sets: optcgError ? {} : available, promos, reviews: await read('printingReviews.json') });
    const expOfProduct = new Map(opSingles.products.map((x) => [x.idProduct, x.idExpansion]));
    const { file, history, report: printingsReport } = buildPrintings({
      catalog, lookups: productLookups(index), products: productCodes(opSingles.products), guide: guidePrice, previous: previousPrintings, history: previousHistory,
      pins: (await read('printingPins.json')).pins, aliases: (await read('printingAliases.json')).aliases, priority: (await read('printingPriority.json')).pids,
      deps: { priceRow, steadyValue, marketOf: (id) => ({ english: 'en', 'non-english': 'ja', japanese: 'ja', asia: 'as' })[index.classOf(expOfProduct.get(id))] ?? null }, today: new Date().toISOString().slice(0, 10), updated,
    });
    const text = JSON.stringify({ ...file, build: BUILT, buildId: BUILD_ID });
    await writeFile(join(OUT, 'onepiece-printings-history.json'), JSON.stringify(history)); // first: a ledger that is ahead of the file is harmless
    await writeFile(join(OUT, 'onepiece-printings.json'), text);
    // how each Cardmarket expansion was classified and why (see expansionClass.mjs), for a person to read
    const expansions = expansionReport(opSingles.products, opSealed.products, (id) => steadyValue(guidePrice.get(id)), index.classOf, (p) => CODE.exec(p.name)?.[1]);
    await writeFile(join(OUT, 'onepiece-printings-report.json'), JSON.stringify({ updated, ...printingsReport, expansions }));
    const unavailable = [optcgError && 'OPTCG sets', promosError && 'OPTCG promos'].filter(Boolean);
    if (unavailable.length) keptPart('One Piece printings', `${unavailable.join(' and ')} not read today: links kept, only prices refreshed (${(optcgError ?? promosError).message})`);
    else done('One Piece printings', { marketMismatch: printingsReport.marketMismatch.length, printings: Object.keys(file.printings).length, coverage: printingsReport.counts, new: printingsReport.new.length, gone: printingsReport.gone.length, contradictions: printingsReport.contradictions.length, restored: printingsReport.restored.length, collisions: printingsReport.collisions.length, bytes: text.length });
    console.log(`One Piece printings: ${Object.keys(file.printings).length}, ${text.length} bytes; coverage ${JSON.stringify(printingsReport.counts)}`);
  } catch (err) {
    keptPart('One Piece printings', err);
  }

  // Japanese Pokémon catalogue (TCGplayer via tcgcsv.com, matched to Cardmarket). If a source can't be read today,
  // yesterday's files stay as they are.
  let jaGroups = null;
  let jaBuilt = null; // today's Japanese catalogue, for the list of unconfirmed prices written after the price files
  // TCGdex's card files, cloned once for this and the steps below
  let tcgdexClone = null;
  const tcgdexDirs = () => (tcgdexClone ??= cloneTcgdex(process.env.TCGDEX_DIR ?? join(tmpdir(), 'tcgdex-cards-database')));
  try {
    const species = JSON.parse(await readFile(new URL('./species.json', import.meta.url), 'utf8')).species;
    const downloaded = await downloadJapanese();
    jaGroups = downloaded.groups;
    sources.tcgplayer = downloaded.tcgcsvAt; sources.ecb = downloaded.ecbDate;
    // TCGdex's card types keep a listing from being linked to another card: without them, yesterday's files stay
    const facts = new Map((await readDataFolder(tcgdexDirs().asia, cardFacts)).map((c) => [c.id, c]));
    if (facts.size < 8000) throw new Error(`only ${facts.size} TCGdex Asian card files`);
    const { pins } = JSON.parse(await readFile(new URL('./japanesePins.json', import.meta.url), 'utf8'));
    const ja = buildJapanese({ ...downloaded, species, facts, pins, cm: { singles: pkSingles.products, nonsingles: pkSealed.products, guide: pkGuide.priceGuides } });
    // Sets tcgcsv didn't give today (up to a tenth may fail): yesterday's cards of those sets, so they don't drop out
    // of the catalogue (price, picture, search) for a day.
    if (downloaded.missing.length) {
      const yesterday = (name) => readFile(join(OUT, 'pokemon', name), 'utf8').then(JSON.parse).catch(() => null); // first run: none
      keepSets(ja, downloaded.missing, await yesterday('ja.json'), (await yesterday('ja-unproven.json'))?.listings ?? []);
    }
    if (ja.cards.length < 20000) throw new Error(`only ${ja.cards.length} Japanese cards`);
    await mkdir(join(OUT, 'pokemon'), { recursive: true });
    await writeFile(join(OUT, 'pokemon', 'ja.json'), JSON.stringify({
      updated, eurPerUsd: Math.round(downloaded.eurPerUsd * 10000) / 10000,
      columns: ['productId', 'setId', 'number', 'name', 'version', 'rarity', 'dex', 'tcgdexId', 'cardmarket [idProduct, trend, avg30, low, avg7, avg1]', 'eurFromUsd', 'eurType: m market, d mid, l low (an asking price); only with eurFromUsd'],
      eurDate: downloaded.ecbDate, buildId: BUILD_ID,
      sets: ja.sets, cards: ja.cards,
    }));
    await writeFile(join(OUT, 'pokemon', 'tcgdex-dex.json'), JSON.stringify({ updated, columns: ['id', 'name', 'image'], ...ja.tcgdexDex }));
    jaBuilt = { ...ja, tcgdexJa: downloaded.tcgdexJa, tcgdexZhTw: downloaded.tcgdexZhTw };
    console.log(`Japanese Pokémon: ${JSON.stringify(ja.report)}`);
    done('Japanese Pokémon catalogue', { unlinked: ja.report.unlinked, unproven: ja.unproven.length, ...(ja.report.badPins ? { badPins: ja.report.badPins } : {}), cards: ja.report.cards, cardmarket: ja.report.cardmarket, tcgplayerOnly: ja.report.tcgplayerOnly, tcgplayerTypes: ja.report.tcgplayerTypes, ...(ja.report.keptFromYesterday ? { keptFromYesterday: ja.report.keptFromYesterday } : {}) });
  } catch (err) {
    keptPart('Japanese Pokémon catalogue', err);
  }

  // Pictures for English (and so Italian) TCGdex cards without one, from TCGplayer. Kept from yesterday on failure.
  const tpUsd = new Map(); // TCGplayer's English prices (USD, not reverse holo): they tell same-name prints apart below
  let tpEnglish = null; // today's TCGplayer English sets and the TCGdex pairing, for the evidence file below
  const tpVersions = new Map(); // TCGdex id → TCGplayer's price lines for that card ("Normal", "Reverse Holofoil"…)
  try {
    const en = await downloadEnglish();
    for (const g of en.groups) for (const p of g.prices ?? []) {
      const v = p.marketPrice ?? p.midPrice;
      if (v > 0 && !/reverse/i.test(p.subTypeName)) tpUsd.set(p.productId, Math.min(tpUsd.get(p.productId) ?? Infinity, v));
    }
    const { images, paired, report } = matchEnglishImages(en.cards, en.groups, en.setNames);
    tpEnglish = { groups: en.groups, paired, unread: en.unread };
    const lines = new Map();
    for (const g of en.groups) for (const p of g.prices ?? []) lines.set(p.productId, [...(lines.get(p.productId) ?? []), p.subTypeName]);
    for (const [id, product] of Object.entries(paired)) if (lines.has(product)) tpVersions.set(id, lines.get(product));
    if (Object.keys(images).length < 500) throw new Error(`only ${Object.keys(images).length} pictures`);
    await mkdir(join(OUT, 'pokemon'), { recursive: true });
    await writeFile(join(OUT, 'pokemon', 'en-images.json'), JSON.stringify({ updated, base: 'https://tcgplayer-cdn.tcgplayer.com/product/', images }));
    console.log(`English pictures: ${report.found} of ${report.missing} missing found; sets not on TCGplayer: ${report.unpaired.join(', ') || 'none'}`);
    done('English pictures', { found: report.found, missing: report.missing });
  } catch (err) {
    keptPart('English pictures', err);
  }

  // Prices of every card TCGdex lists (Cardmarket's guide for the product each card names), one file per language, so
  // the app reads one file instead of asking TCGdex card by card. Kept from yesterday if TCGdex's data can't be read.
  try {
    const dirs = tcgdexDirs();
    const fixes = JSON.parse(await readFile(new URL('./productFixes.json', import.meta.url), 'utf8')).fixes;
    const species = JSON.parse(await readFile(new URL('./species.json', import.meta.url), 'utf8')).species;
    const eur = new Map(pkGuide.priceGuides.map((g) => [g.idProduct, g.avg30 || g.trend]));
    const jaRows = () => readFile(join(OUT, 'pokemon', 'ja.json'), 'utf8').then((t) => JSON.parse(t).cards).catch(() => []);
    const columns = ['idProduct', 'trend', 'avg30', 'avg', 'trendHolo', 'avg30Holo', 'versions (n normal, h holo, r reverse, f 1st edition)', 'avg7', 'avg1', 'avg7Holo'];
    for (const [name, dir] of [['en', dirs.en], ['asia', dirs.asia]]) {
      let list = await readDataFolder(dir);
      // TCGdex's Cardmarket products checked: English cards against Cardmarket's catalogue (name and attacks), Asian
      // ones (Japanese names) against the Japanese catalogue built above; then the products checked by hand.
      const { products, report } = name === 'en'
        ? matchProducts(list, pkSingles.products, { usd: tpUsd, eur })
        : checkJapanese(list, await jaRows(), pkSingles.products, species);
      // Without TCGplayer's prices today (tcgcsv down), look-alike prints can't be told apart: English cards keep
      // yesterday's product (chosen with them); only cards new today take today's match.
      let keptProducts = 0;
      const yesterday = name === 'en' && tpUsd.size === 0
        ? await readFile(join(OUT, 'pokemon', 'tcgdex-en.json'), 'utf8').then((t) => JSON.parse(t).cards).catch(() => ({}))
        : null;
      list = list.map((c) => {
        // versions TCGdex misses, from TCGplayer (without it today: yesterday's, which had them)
        const versions = name !== 'en' ? c.versions
          : withVersions(c.versions, tpVersions.size ? tcgplayerVersions(tpVersions.get(c.id)) : versionsOfCode(yesterday?.[c.id]?.[6]));
        const before = yesterday?.[c.id]?.[0];
        if (before != null && !fixes[c.id]) { keptProducts++; return { ...c, versions, product: before }; }
        const product = fixes[c.id]?.[0] ?? products.get(c.id);
        return { ...c, versions, product, refused: product == null && c.product != null };
      });
      const fixed = { productsAdded: report.added.length, productsChanged: report.changed.length, productsRemoved: report.removed?.length ?? 0, ...(keptProducts ? { keptProducts } : {}) };
      console.log(`TCGdex ${name}: Cardmarket products ${JSON.stringify(fixed)}`);
      const cards = priceCards(list, pkGuide.priceGuides);
      if (Object.keys(cards).length < (name === 'en' ? 15000 : 8000)) throw new Error(`only ${Object.keys(cards).length} ${name} cards`);
      await mkdir(join(OUT, 'pokemon'), { recursive: true });
      await writeFile(join(OUT, 'pokemon', `tcgdex-${name}.json`), JSON.stringify({ updated, buildId: BUILD_ID, columns, cards }));
      console.log(`TCGdex ${name}: ${Object.keys(cards).length} cards priced`);
      done(`Pokémon prices (${name})`, { cards: Object.keys(cards).length, ...fixed });
    }
  } catch (err) {
    keptPart('Pokémon prices', err);
  }

  // Which Japanese prices rest on an unconfirmed Cardmarket pair: the app only says so, no price reads this file. Made
  // for the catalogue and Asian prices now on disk; without today's catalogue, yesterday's list stays beside it.
  try {
    if (!jaBuilt) throw new Error('the Japanese catalogue was not built today');
    const asia = JSON.parse(await readFile(join(OUT, 'pokemon', 'tcgdex-asia.json'), 'utf8')).cards;
    const tcgdex = unprovenTcgdex(jaBuilt, asia, jaBuilt.tcgdexJa, jaBuilt.tcgdexZhTw);
    await writeFile(join(OUT, 'pokemon', 'ja-unproven.json'), JSON.stringify({ updated, listings: jaBuilt.unproven, tcgdex }));
    done('Japanese unconfirmed prices', { listings: jaBuilt.unproven.length, tcgdex: tcgdex.length });
  } catch (err) {
    keptPart('Japanese unconfirmed prices', err);
  }

  // Pokémon printings (additive: a file of its own, the legacy files above are written as before and not read back for
  // anything but their products). What is printed on a card, how it is finished and the Cardmarket product, column and
  // filters for each: TCGdex's own variant objects, no price pairing. Links are frozen in yesterday's file; a reviewed pin
  // changes one and a reviewed alias carries a renamed print's. Nothing reads this file yet.
  try {
    const dirs = tcgdexDirs();
    const read = async (name) => JSON.parse(await readFile(new URL(`./${name}`, import.meta.url), 'utf8'));
    let previous = null;
    try { previous = JSON.parse(await readFile(join(OUT, 'pokemon', 'pokemon-printings.json'), 'utf8')); } catch (err) { if (err.code !== 'ENOENT') throw new Error(`pokemon-printings.json can't be read: not replaced`); }
    if (previous && !readablePokemonPrintings(previous)) throw new Error('pokemon-printings.json is in another format: not replaced');
    const guideOf = new Map(pkGuide.priceGuides.map((g) => [g.idProduct, g]));
    const productOf = new Map(pkSingles.products.map((x) => [x.idProduct, x]));
    const families = {};
    for (const [family, dir, file] of [['en', dirs.en, 'tcgdex-en.json'], ['ja', dirs.asia, 'tcgdex-asia.json']]) {
      const cards = (await readDataFolder(dir, (text) => { const { variants, flags, cmCard } = parseVariants(text); return { variants, flags, cmCard }; }))
        .map(({ id, set, localId, name, variants, flags, cmCard }) => ({ id, set, localId, name, variants, flags, cmCard }));
      families[family] = { cards, legacy: JSON.parse(await readFile(join(OUT, 'pokemon', file), 'utf8')).cards };
    }
    const lookups = {
      product: (id) => productOf.get(id),
      price: (id) => { const g = guideOf.get(id); return g ? { n: g.trend > 0 ? g.trend : null, h: g['trend-holo'] > 0 ? g['trend-holo'] : null } : undefined; },
    };
    const { file, report } = buildPokemonPrintings({
      families, previous, lookups, aliases: (await read('pokemonPrintingAliases.json')).aliases, pins: (await read('pokemonPrintingPins.json')).pins,
      finishes: (await read('pokemonPrintingFinishes.json')).corrections,
      reverses: (await read('pokemonReversePrints.json')).rules, merges: (await read('pokemonPrintingMerges.json')).merges,
      today: new Date().toISOString().slice(0, 10), updated, built: BUILT,
    });
    checkComplete(file, previous);
    if (report.aliasesInvalid?.length || report.aliasesBroken?.length) throw new Error(`print id aliases are broken or loop (${[...(report.aliasesInvalid ?? []), ...(report.aliasesBroken ?? []).map(([f]) => `${f}: no live print`)].join('; ')}): not published`);
    if (report.pidCollisions.length) throw new Error(`${report.pidCollisions.length} printing ids collide (${report.pidCollisions[0].join(' / ')}): not published`);
    if (Object.keys(file.prints).length < 1000) throw new Error(`only ${Object.keys(file.prints).length} cards with printings`);
    const text = JSON.stringify({ ...compactFile(file), buildId: BUILD_ID });
    await mkdir(join(OUT, 'pokemon'), { recursive: true });
    await writeFile(join(OUT, 'pokemon', 'pokemon-printings.json'), text);
    const { flagged, ...summary } = report;
    await writeFile(join(OUT, 'pokemon', 'pokemon-printings-report.json'), JSON.stringify({ updated, ...summary, flagged }));
    console.log(`Pokémon printings: ${Object.keys(file.prints).length} cards listed, ${text.length} bytes; ${JSON.stringify(report.counts)}; flags ${JSON.stringify(report.flags)}`);
    done('Pokémon printings', { listed: Object.keys(file.prints).length, counts: report.counts, flags: report.flags, bytes: text.length });
    // the price rows of the products those printings point at (nothing in the app prices by print yet: read by the Settings review only)
    try {
      const prices = JSON.stringify({ ...buildProductPrices(file, guideOf, updated), buildId: BUILD_ID });
      await writeFile(join(OUT, 'pokemon', 'pokemon-printing-prices.json'), prices);
      console.log(`Pokémon printing prices: ${prices.length} bytes`);
      done('Pokémon printing prices', { products: JSON.parse(prices).count, bytes: prices.length });
    } catch (err) {
      keptPart('Pokémon printing prices', err);
    }
  } catch (err) {
    keptPart('Pokémon printings', err);
  }

  // Evidence for cards with no print data (additive; read by the Settings review only). Kept from yesterday if a source
  // is missing: a file made without TCGplayer or the printings file would read as evidence withdrawn.
  try {
    if (!tpEnglish) throw new Error('TCGplayer not read today');
    const printings = JSON.parse(await readFile(join(OUT, 'pokemon', 'pokemon-printings.json'), 'utf8'));
    const status = new Map();
    for (const [set, lists] of Object.entries(printings.families.en.sets)) for (const k of ['n', 'f']) for (const id of unpackIds(lists[k] ?? [])) status.set(`${set}-${id}`, k);
    const dirs = tcgdexDirs();
    const cards = await readDataFolder(dirs.en, (text) => ({ tp: Number(/\btcgplayer\s*:\s*(\d+)/.exec(text)?.[1]) || null }));
    const { file, report } = buildEvidence({ cards, statusOf: (id) => status.get(id), groups: tpEnglish.groups, paired: tpEnglish.paired, unread: tpEnglish.unread, updated });
    if (file.count < 2000) throw new Error(`only ${file.count} cards with evidence`);
    const text = JSON.stringify({ ...file, buildId: BUILD_ID });
    await writeFile(join(OUT, 'pokemon', 'pokemon-evidence.json'), text);
    console.log(`Pokémon evidence: ${file.count} cards, ${report.withOthers} listed elsewhere too, ${report.disagree.length} left out as disagreeing, ${text.length} bytes`);
    done('Pokémon evidence', { cards: file.count, withOthers: report.withOthers, disagree: report.disagree.length, noProduct: report.noProduct.length, bytes: text.length });
  } catch (err) {
    keptPart('Pokémon evidence', err);
  }

  // Pokémon cards Cardmarket sells that no catalogue covers (searched in the app on request), one file per letter.
  try {
    const covered = new Set();
    const read = async (f) => JSON.parse(await readFile(join(OUT, 'pokemon', f), 'utf8'));
    for (const f of ['tcgdex-en.json', 'tcgdex-asia.json']) for (const r of Object.values((await read(f)).cards)) if (r[0]) covered.add(r[0]);
    for (const r of (await read('ja.json')).cards) if (r[8]) covered.add(r[8][0]);
    // A product listed here stays listed, even once a catalogue covers it: a card saved from the search keeps its price.
    const letters = ['_', '0', ...'abcdefghijklmnopqrstuvwxyz'];
    for (const l of letters) try { for (const r of (await read(`cm/${l}.json`)).cards) covered.delete(r[0]); } catch { /* first run */ }
    const extras = pokemonExtras(pkSingles.products, pkGuide.priceGuides, covered, priceRow);
    await mkdir(join(OUT, 'pokemon', 'cm'), { recursive: true });
    const labels = expansionLabels(pkSealed.products);
    for (const l of letters) {
      const cards = extras[l] ?? [];
      await writeFile(join(OUT, 'pokemon', 'cm', `${l}.json`), JSON.stringify({ updated, columns: ['idProduct', 'name', 'idExpansion', 'trend', 'avg30', 'low', 'avg7', 'avg1'], cards, expansions: labelsFor(labels, cards.map((r) => r[2])) }));
    }
    done('Pokémon cards on Cardmarket only', { cards: Object.values(extras).reduce((n, l) => n + l.length, 0) });
  } catch (err) {
    keptPart('Pokémon cards on Cardmarket only', err);
  }

  // Release days of sets (the app filters cards by year). A part whose source can't be read keeps yesterday's.
  {
    let previous = {};
    try { previous = JSON.parse(await readFile(join(OUT, 'release-dates.json'), 'utf8')); } catch { /* first run */ }
    const src = await downloadReleaseSources();
    const built = buildReleaseDates({ tcgdexSets: src.tcgdexSets ?? [], jaGroups: jaGroups ?? [], opGroups: src.opGroups ?? [] });
    const dates = {
      updated,
      pokemon: src.tcgdexSets ? built.pokemon : previous.pokemon ?? {},
      pokemonJa: jaGroups ? built.pokemonJa : previous.pokemonJa ?? {},
      onepiece: src.opGroups ? built.onepiece : previous.onepiece ?? {},
    };
    await writeFile(join(OUT, 'release-dates.json'), JSON.stringify(dates));
    const missing = [!src.tcgdexSets && 'TCGdex sets', !jaGroups && 'Japanese sets', !src.opGroups && 'One Piece sets'].filter(Boolean);
    if (missing.length) keptPart('Release days', `kept from yesterday: ${missing.join(', ')}`);
    else done('Release days', { pokemon: Object.keys(dates.pokemon).length, japanese: Object.keys(dates.pokemonJa).length, onepiece: Object.keys(dates.onepiece).length });
    console.log(`Release days: ${Object.keys(dates.pokemon).length} Pokémon sets, ${Object.keys(dates.pokemonJa).length} Japanese, ${Object.keys(dates.onepiece).length} One Piece.`);
  }

  // Weekly snapshot of trend prices (One Piece singles and all sealed), for price history.
  const day = updated.slice(0, 10);
  // on the run's own Monday (Cardmarket's file of the day may still be Sunday's when the run starts)
  if (new Date().getUTCDay() === 1 || process.argv.includes('--history')) {
    const lines = ['idProduct,trend'];
    const seen = new Set();
    const addLine = (r) => { if (r[1] != null && !seen.has(r[0])) { seen.add(r[0]); lines.push(`${r[0]},${r[1]}`); } };
    for (const langs of Object.values(onepiece)) for (const rows of Object.values(langs)) rows.forEach(addLine);
    for (const langs of Object.values(byId)) Object.values(langs).forEach(addLine);
    for (const r of sealed) if (r[4] != null) lines.push(`${r[0]},${r[4]}`);
    await writeFile(join(OUT, 'history', `${day}.csv`), lines.join('\n') + '\n');
  }
  // Cardmarket's price guide itself may be old (not published for a day): the prices are then not today's either.
  // (Its newest is often over a day old already, published late: only a guide over 50 hours old counts as missed.)
  for (const [game, guide] of [['One Piece', opGuide], ['Pokémon', pkGuide]]) {
    const at = Date.parse(guide.createdAt ?? '');
    if (Number.isFinite(at) && Date.now() - at > 50 * 3600_000) keptPart(`Cardmarket price guide (${game})`, `the newest is of ${guide.createdAt}`);
    else done(`Cardmarket price guide (${game})`, { of: guide.createdAt ?? null });
  }
  sources.cardmarketOnePiece = opGuide.createdAt ?? null; sources.cardmarketPokemon = pkGuide.createdAt ?? null;
  sources.optcg = optcgError ? null : BUILT; // read during this build
  // TCGdex's repository may be quiet for days: what counts is that it was read today; its newest commit is kept beside, for reference only
  sources.tcgdex = tcgdexClone ? BUILT : null;
  const tcgdexCommit = tcgdexClone ? commitDate(process.env.TCGDEX_DIR ?? join(tmpdir(), 'tcgdex-cards-database')) : null;
  // `built` is when this run started (the id's time), `published` when the files were written; a source's date older than
  // `updated` by days, or null, is a source that did not refresh (its part is then in `parts` as kept from yesterday)
  await writeFile(join(OUT, 'meta.json'), JSON.stringify({
    format: 2, buildId: BUILD_ID, published: new Date().toISOString(), sources, sourceDates: { tcgdexCommit },
    datasets: await coherence(OUT),
    donArt,
    updated, built: BUILT, onepieceCards: Object.keys(onepiece).length, reprintVersions: Object.keys(byId).length,
    sealedProducts: sealed.length, allPartsUpdated: Object.entries(parts).every(([name, x]) => x.ok || name === 'One Piece printings' || name === 'Pokémon printings' || name === 'Pokémon printing prices' || name === 'Pokémon evidence' || name === 'One Piece DON!!'), parts, // printings: nothing reads them yet, so their failure must not raise the app's "prices partly old" notice
  }, null, 2) + '\n');
  console.log(`Prices of ${updated}: ${Object.keys(onepiece).length} One Piece cards, ${sealed.length} sealed products.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
