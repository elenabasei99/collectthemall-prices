// Japanese Pokémon cards: TCGdex's Japanese catalogue misses many sets and cards, TCGplayer's (published daily by
// tcgcsv.com) has them, with English names, numbers and pictures. This module builds the catalogue the app adds to
// TCGdex: every TCGplayer card with its Pokédex number, the TCGdex card it is (when TCGdex has it), and its price —
// Cardmarket's (matched to Cardmarket's product of the same Japanese set), else TCGplayer's converted to euros.
// Also Pokédex lists of the TCGdex Japanese and Traditional Chinese cards, many of which have no Pokédex number.

/* ------------------------------------------------------------------ text */

/** Lowercase letters and digits only, accents removed; "Pokémon" in any spelling (Pok?mon, Pokmon) counts as one. */
export const squash = (s) => String(s ?? '').replace(/pok[^a-z\s]?mon/gi, 'pokemon').normalize('NFD')
  .replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Versions TCGplayer lists apart but Cardmarket prices as the "reverse holo" of the same product. */
export const REVERSE = /mirror|reverse|ball pattern|energy symbol pattern|cosmos/i;

/* ------------------------------------------------------------------ TCGplayer cards */

const ext = (p) => Object.fromEntries((p.extendedData ?? []).map((e) => [e.name, e.value]));

/** Ability and attack names, as Cardmarket writes them after a card's name ("Rowlet [Sky Circus | Wind Shard]"). */
export function moveNames(e) {
  const out = [];
  const desc = e.Description ?? '';
  for (const m of desc.matchAll(/<strong>\s*([^<:]*?)\s*:\s*([^<]+?)\s*<\/strong>/g)) {
    if (/abilit|body|power|trait|held item/i.test(m[1])) out.push(m[2]);
  }
  for (const k of ['Attack 1', 'Attack 2', 'Attack 3', 'Attack 4']) {
    if (!e[k]) continue;
    const name = e[k].replace(/^(\s*\[[^\]]*\])*\s*/, '').split(/<br\s*\/?>|\s\(\d+[x+×\-]?\)|\s\d+[x+×\-]?$/)[0].trim();
    if (name && !/^\d+$/.test(name)) out.push(name); // some cards have a bare number as "Attack 1"
  }
  return out;
}

/** One TCGplayer product as a card, or null for sealed products and code cards. */
export function parseCard(p) {
  const e = ext(p);
  if (!e.Number) return null;
  const type = e.CardType ?? '';
  const raw = p.name.replace(/\s+-\s+[A-Za-z0-9-]*\d+\/[A-Za-z0-9-]+\s*$/, '').trim();
  const label = [...raw.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]).join(' ');
  const name = raw.replace(/\s*\([^)]*\)/g, '').trim();
  const number = String(e.Number).split('/')[0].trim();
  const kind = /^trainer/i.test(type) ? 'trainer' : /energy/i.test(type) && !e.HP ? 'energy' : 'pokemon';
  return { productId: p.productId, name, label, number, full: String(e.Number).trim(), type: type.trim(), hp: !!e.HP, rarity: e.Rarity && e.Rarity !== 'None' ? e.Rarity : '', kind, moves: moveNames(e) };
}

/* ------------------------------------------------------------------ which TCGdex card a listing is */

/** What TCGdex's own card file says about a card (passed to readDataFolder). */
export const cardFacts = (text) => ({ category: /\bcategory\s*:\s*['"](\w+)['"]/.exec(text)?.[1] ?? '' });

/** Listings with another card's set code and number that nothing in the data tells apart: checked by hand. */
const NOT_THAT_CARD = new Set([
  573687, // "Dust Island" 089/095: SM10-089 is 格闘道場, Martial Arts Dojo (TCGdex's own Cardmarket link, 557447)
]);

/** A product of two cards at once: "[Set of 2]", numbered "071/076 / 072/076". */
const isBundle = (c) => /\s\/\s/.test(c.full) || /\[set of/i.test(c.name);

/**
 * Why a listing is not the TCGdex card that has its set code and number, or null when nothing says so. Only what both
 * sides state is compared (a card type, a Pokémon in the name): something missing never counts against. TCGdex's
 * Pokédex numbers are not used: some are wrong (S6K-017, SV-P-132), its Japanese names are not.
 */
export function mismatch(c, jaName, category, findEn, findJa) {
  if (NOT_THAT_CARD.has(c.productId)) return 'byHand';
  if (isBundle(c)) return 'bundle';
  if (/^trainer/i.test(c.type) && category === 'Pokemon') return 'cardType';
  const ours = c.kind === 'pokemon' ? findEn(c.name) : [], theirs = findJa(jaName);
  // the other way round needs a Pokémon's name and HP: TCGplayer types a special Energy by its colour
  if (c.hp && ours.length && (category === 'Trainer' || category === 'Energy') && !/trainer|energy/i.test(c.type)) return 'cardType';
  if (ours.length && theirs.length && !ours.some((d) => theirs.includes(d))) return 'pokemon';
  return null;
}

/**
 * The number totals of a set's second numbering (MC has 001/742 and, for one deck, 001/023): a total other than the
 * set's main one, used by several cards, whose numbers the main one also uses. Those cards are shown with the total.
 */
export function secondNumberings(cards) {
  const total = (c) => c.full.split('/')[1]?.trim() ?? '';
  const counts = new Map();
  for (const c of cards) if (!isBundle(c)) counts.set(total(c), (counts.get(total(c)) ?? 0) + 1);
  const main = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  const used = new Set(cards.filter((c) => total(c) === main).map((c) => c.number));
  return new Set([...counts].filter(([t, n]) => t !== main && n > 1 && cards.some((c) => total(c) === t && used.has(c.number))).map(([t]) => t));
}

/** The key two listings of the same card share: its name and its abilities and attacks. */
export const cardKey = (name, moves) => `${squash(name)}|${moves.map(squash).filter(Boolean).sort().join(',')}`;

/** "Eternatus V [Power Accelerator | Dynamax Cannon]" → key; Cardmarket's names for Japanese singles. */
export function cmKey(cmName) {
  const m = /^(.*?)\s*\[([^\]]*)\]\s*$/.exec(cmName);
  return m ? cardKey(m[1], m[2].split('|').map((s) => s.trim())) : cardKey(cmName, []);
}

/** Just the card's name, for when the two sites translate attack names differently (Japanese cards). */
export const nameKey = (key) => key.split('|')[0];

/* ------------------------------------------------------------------ Pokédex numbers from names */

/**
 * Finds the Pokémon in card names, for one language of `species` ([dex, en, ja, zh-Hant, zh-Hans]).
 * English names are matched as whole words ("Team Rocket's Mewtwo ex", "Pikachu & Zekrom GX" → 25 and 644); Japanese
 * and Chinese, which have no spaces, by the longest name at each place ("ミュウツー" is Mewtwo, not Mew).
 */
export function dexFinder(species, column) {
  const latin = column === 1;
  const norm = (s) => (latin ? ` ${String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9♀♂.:' -]/g, ' ').replace(/\s+/g, ' ')} ` : String(s).normalize('NFKC'));
  const names = species.filter((r) => r[column]).map((r) => [norm(r[column]).trim(), r[0]]).sort((a, b) => b[0].length - a[0].length);
  const byFirst = new Map();
  for (const [n, dex] of names) { const k = n[0]; byFirst.set(k, [...(byFirst.get(k) ?? []), [n, dex]]); }
  return (cardName) => {
    const s = norm(cardName);
    const found = [];
    for (let i = 0; i < s.length; i++) {
      if (latin && s[i - 1] !== ' ' && i > 0) continue;
      for (const [n, dex] of byFirst.get(s[i]) ?? []) {
        if (!s.startsWith(n, i)) continue;
        if (latin && !/^[ ']/.test(s.slice(i + n.length) || ' ')) continue;
        if (!found.includes(dex)) found.push(dex);
        i += n.length - 1;
        break;
      }
    }
    return found;
  };
}

/* ------------------------------------------------------------------ Cardmarket */

const STOP = new Set(['booster', 'boosters', 'box', 'boxes', 'pack', 'packs', 'display', 'case', 'set', 'bundle', 'collection', 'premium', 'limited', 'japanese', 'sealed', 'of', 'the', 'and', 'x', 'deck', 'decks', 'special', 'expansion', 'high', 'class', 'starter', 'pokemon', 'card', 'cards', 'ex', 'v']);
const words = (s) => new Set(String(s).replace(/pok[^a-z\s]?mon/gi, 'pokemon').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w)));
const overlap = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.min(a.size, b.size); };

/**
 * Cardmarket's expansion for each TCGplayer set: the one holding most of its cards (by name), with the
 * set's name in Cardmarket's sealed product names breaking ties between a Japanese set and its English counterpart.
 * Sets with too little in common stay unmatched.
 */
export function matchExpansions(groups, cmSingles, cmNonsingles) {
  const keysByExp = new Map();
  const expsByKey = new Map();
  for (const p of cmSingles) {
    const k = nameKey(cmKey(p.name));
    if (!keysByExp.has(p.idExpansion)) keysByExp.set(p.idExpansion, new Set());
    keysByExp.get(p.idExpansion).add(k);
    if (!expsByKey.has(k)) expsByKey.set(k, new Set());
    expsByKey.get(k).add(p.idExpansion);
  }
  const boxWords = new Map();
  for (const p of cmNonsingles) boxWords.set(p.idExpansion, new Set([...(boxWords.get(p.idExpansion) ?? []), ...words(p.name)]));
  const out = new Map();
  for (const g of groups) {
    const keys = new Set(g.cards.filter((c) => !REVERSE.test(c.label)).map((c) => squash(c.name)));
    if (!keys.size) continue;
    const shared = new Map();
    for (const k of keys) for (const e of expsByKey.get(k) ?? []) shared.set(e, (shared.get(e) ?? 0) + 1);
    const setWords = words(g.name.replace(/^[^:]*:\s*/, ''));
    let best = null;
    for (const [e, n] of shared) {
      const coverage = n / keys.size;
      const precision = n / keysByExp.get(e).size;
      const named = overlap(setWords, boxWords.get(e) ?? new Set());
      const score = coverage + 0.3 * precision + 0.5 * named;
      if (!best || score > best.score) best = { exp: e, score, coverage, named };
    }
    // Small sets (a gift box, a deck) fit into any big expansion by card names alone: they also need the set's name.
    const small = keys.size < 15;
    if (best && (small ? best.coverage >= 0.6 && best.named >= 0.5 : best.coverage >= 0.6 || (best.coverage >= 0.3 && best.named >= 0.5))) out.set(g.groupId, best);
  }
  return out;
}

/**
 * japanesePins.json, { "<TCGplayer product>": [Cardmarket product or null for "none", "what settles it"] }, checked against
 * today's catalogues: a pin naming an unknown product, or a product another plain listing is pinned to, is left out.
 */
export function readPins(pins, singles, groups) {
  const known = new Set(singles.map((p) => p.idProduct));
  const mirror = new Set(groups.flatMap((g) => g.cards).filter((c) => REVERSE.test(c.label)).map((c) => c.productId));
  const uses = new Map();
  for (const [id, [product]] of Object.entries(pins)) if (product != null && !mirror.has(Number(id))) uses.set(product, (uses.get(product) ?? 0) + 1);
  const good = new Map(), bad = [];
  for (const [id, [product]] of Object.entries(pins)) {
    if (product == null || (known.has(product) && (mirror.has(Number(id)) || uses.get(product) === 1))) good.set(Number(id), product);
    else bad.push(Number(id));
  }
  return { pins: good, bad };
}

/**
 * A pair made by order stands on its own when the TCGdex card the listing is linked to names that very product in its own
 * file (not the checked price file, which is written from these pairs): in the set's expansion, same name, one listing.
 */
function proveByTcgdex(cards, matched, doubt, { link, facts, exp, product }) {
  const named = cards.flatMap((c) => {
    const p = doubt.has(c.productId) ? facts.get(link.get(c.productId))?.product : null;
    const cmp = p != null && matched.get(c.productId)?.[0] === p ? product.get(p) : null;
    return cmp && cmp.idExpansion === exp && nameKey(cmKey(cmp.name)) === squash(c.name) ? [[c.productId, p]] : [];
  });
  const times = new Map(); for (const [, p] of named) times.set(p, (times.get(p) ?? 0) + 1);
  for (const [id, p] of named) if (times.get(p) === 1) doubt.delete(id);
}

/** A mirror or ball version is proven only through the one regular listing with its name and number, itself proven. */
function proveMirrors(cards, matched, doubt, pins) {
  const base = cards.filter((c) => !REVERSE.test(c.label));
  for (const c of cards) {
    if (!REVERSE.test(c.label) || pins.has(c.productId) || !matched.has(c.productId)) continue;
    const same = base.filter((b) => squash(b.name) === squash(c.name) && b.number === c.number);
    const proven = same.length === 1 && !doubt.has(same[0].productId) && matched.get(same[0].productId)?.[0] === matched.get(c.productId)[0];
    if (!proven) doubt.add(c.productId);
  }
}

/**
 * The TCGdex cards whose price comes from an unproven pair: their own product is one, or (Traditional Chinese with no
 * price of its own) the Japanese listing whose price they borrow by set and number is. asia: tcgdex-asia's rows.
 */
export function unprovenTcgdex({ sets, cards, unproven }, asia, tcgdexJa, tcgdexZhTw) {
  const doubt = new Set(unproven);
  const products = new Set(cards.filter((r) => doubt.has(r[0])).map((r) => r[8][0]));
  const priced = (row) => !!row && (row[1] != null || row[2] != null || row[3] != null);
  const key = (set, number) => `${set.toLowerCase()}|${String(number).replace(/^0+(?=\d)/, '').toLowerCase()}`;
  const twins = new Map(); // as the app reads them: a set and number two plain listings share lends no price
  for (const r of cards) if (!r[4]) { const k = key(sets[r[1]]?.[2] || `tp${r[1]}`, r[2]); twins.set(k, twins.has(k) ? null : r); }
  const out = new Set();
  for (const c of [...tcgdexJa, ...tcgdexZhTw]) if (priced(asia[c.id]) && products.has(asia[c.id][0])) out.add(c.id);
  for (const c of tcgdexZhTw) {
    if (priced(asia[c.id])) continue;
    const twin = twins.get(key(c.id.slice(0, -c.localId.length - 1), c.localId));
    if (twin && doubt.has(twin[0])) out.add(c.id);
  }
  return [...out].sort();
}

const num = (x) => (typeof x === 'number' && x > 0 ? Math.round(x * 100) / 100 : null);
const byNumber = (a, b) => (a === b ? 0 : a === Infinity ? 1 : b === Infinity ? -1 : a - b);

/**
 * Cardmarket product of each card of a set. First cards whose name and attacks agree on both sites; then, as attack
 * names on Japanese cards are unofficial translations that differ between the sites, the rest by name. Versions of
 * the same card (regular, secret rare, ...) are paired by price rank when both sites have as many. "Mirror" and
 * "ball pattern" versions are the reverse holo of the regular product. Returns productId → [idProduct, holo].
 */
export function matchCards(cards, cmProducts, usd, cmValue, order = 'number', { pins = new Map(), unproven = new Set() } = {}) {
  const out = new Map();
  // checked by hand: that listing and that product leave the pool before anything is paired
  const taken = new Set([...pins.values()].filter((p) => p != null));
  for (const c of cards) if (pins.get(c.productId) != null) out.set(c.productId, [pins.get(c.productId), REVERSE.test(c.label)]);
  const regulars = cards.filter((c) => !REVERSE.test(c.label)); // pinned ones too: their mirrors follow them
  cards = cards.filter((c) => !pins.has(c.productId));
  cmProducts = cmProducts.filter((p) => !taken.has(p.idProduct));
  const base = cards.filter((c) => !REVERSE.test(c.label));
  const reverse = cards.filter((c) => REVERSE.test(c.label));
  let left = base.map((c) => ({ c, key: cardKey(c.name, c.moves) }));
  let cmLeft = cmProducts.map((p) => ({ id: p.idProduct, key: cmKey(p.name) }));
  const shaky = new Set(); // names some of whose cards were paired by order: what is left of them is only what that left over
  const pair = (keyOf) => {
    const a = new Map(); for (const x of left) a.set(keyOf(x.key), [...(a.get(keyOf(x.key)) ?? []), x]);
    const b = new Map(); for (const x of cmLeft) b.set(keyOf(x.key), [...(b.get(keyOf(x.key)) ?? []), x]);
    const done = new Set(); const doneCm = new Set();
    for (const [k, ours] of a) {
      const theirs = b.get(k);
      if (!theirs || theirs.length !== ours.length) continue;
      const byCardNumber = (x, y) => x.c.number.localeCompare(y.c.number, undefined, { numeric: true });
      const o = [...ours].sort(order === 'number' ? byCardNumber : (x, y) => byNumber(usd(x.c.productId) ?? Infinity, usd(y.c.productId) ?? Infinity) || byCardNumber(x, y));
      const t = [...theirs].sort(order === 'number' ? (x, y) => x.id - y.id : (x, y) => byNumber(cmValue(x.id) ?? Infinity, cmValue(y.id) ?? Infinity) || x.id - y.id);
      // several of one name on each side: which is which is only the order's word
      const doubt = o.length > 1 || (keyOf === nameKey && shaky.has(k)); // name alone: the second, leftover pass
      o.forEach((x, i) => { out.set(x.c.productId, [t[i].id, false]); if (doubt) unproven.add(x.c.productId); done.add(x); doneCm.add(t[i]); });
      if (o.length > 1) shaky.add(nameKey(k));
    }
    left = left.filter((x) => !done.has(x));
    cmLeft = cmLeft.filter((x) => !doneCm.has(x));
  };
  pair((k) => k);
  pair(nameKey);
  // reverse versions: the regular product of the same card (its cheapest version)
  const regular = new Map();
  for (const c of regulars) {
    const m = out.get(c.productId); if (!m) continue;
    const k = squash(c.name); const u = usd(c.productId) ?? Infinity;
    if (!regular.has(k) || u < regular.get(k).u) regular.set(k, { id: m[0], u });
  }
  for (const c of reverse) { const r = regular.get(squash(c.name)); if (r) out.set(c.productId, [r.id, true]); }
  return out;
}

/* ------------------------------------------------------------------ the catalogue */

const setCode = (g) => (g.name.includes(':') ? g.name.split(':')[0].trim() : (g.abbreviation ?? '').trim());
const numKey = (set, number) => `${String(set).toLowerCase()}|${String(number).replace(/^0+(?=\d)/, '').toLowerCase()}`;

/**
 * groups: TCGplayer sets, each { groupId, name, abbreviation, publishedOn, products, prices };
 * tcgdexJa: TCGdex's Japanese card list ({ id, localId, name, image }); species: Pokémon names;
 * cm: { singles, nonsingles, guide } (Cardmarket Pokémon); eurPerUsd: today's rate.
 */
export function buildJapanese({ groups, tcgdexJa, tcgdexZhTw, species, cm, eurPerUsd, order = 'number', facts = new Map(), pins = {} }) {
  const findEn = dexFinder(species, 1);
  const findJa = dexFinder(species, 2);
  const findZh = dexFinder(species, 3);
  const guide = new Map(cm.guide.map((g) => [g.idProduct, g]));
  const cmValue = (id) => { const g = guide.get(id); return num(g?.trend) ?? num(g?.avg30) ?? num(g?.low); };

  const parsed = groups.map((g) => {
    const usdBy = new Map(), typeBy = new Map();
    for (const pr of g.prices ?? []) {
      // which TCGplayer figure it is: m = market (what sold), d = mid (listings' middle), l = low (the cheapest asking price)
      const [v, type] = num(pr.marketPrice) != null ? [num(pr.marketPrice), 'm'] : num(pr.midPrice) != null ? [num(pr.midPrice), 'd'] : [num(pr.lowPrice), 'l'];
      if (v != null && (!usdBy.has(pr.productId) || pr.subTypeName === 'Normal')) { usdBy.set(pr.productId, v); typeBy.set(pr.productId, type); }
    }
    return { ...g, code: setCode(g), cards: (g.products ?? []).map(parseCard).filter(Boolean), usdBy, typeBy };
  });

  const expansions = matchExpansions(parsed, cm.singles, cm.nonsingles);
  const cmProduct = new Map(cm.singles.map((p) => [p.idProduct, p]));
  const cmByExp = new Map();
  for (const p of cm.singles) cmByExp.set(p.idExpansion, [...(cmByExp.get(p.idExpansion) ?? []), p]);

  const tcgdexBySetNumber = new Map(tcgdexJa.map((c) => [numKey(c.id.slice(0, c.id.length - c.localId.length - 1), c.localId), c.id]));
  const jaName = new Map(tcgdexJa.map((c) => [c.id, c.name]));
  // Which listing is which TCGdex card, decided over all sets before any row is written.
  const link = new Map(), unlinked = {};
  for (const g of parsed) for (const c of g.cards) {
    const id = tcgdexBySetNumber.get(numKey(g.code, c.number));
    if (!id) continue;
    const why = mismatch(c, jaName.get(id), facts.get(id)?.category, findEn, findJa);
    if (why) unlinked[why] = (unlinked[why] ?? 0) + 1; else link.set(c.productId, id);
  }
  // Two plain listings still claiming one card: neither is it (never the last one read).
  const claims = new Map();
  for (const g of parsed) for (const c of g.cards) if (!c.label && link.has(c.productId)) claims.set(link.get(c.productId), [...(claims.get(link.get(c.productId)) ?? []), c.productId]);
  for (const ids of claims.values()) if (ids.length > 1) for (const p of ids) { link.delete(p); unlinked.claimedTwice = (unlinked.claimedTwice ?? 0) + 1; }
  const checked = readPins(pins, cm.singles, parsed);
  const unproven = new Set();
  const sets = {};
  const cards = [];
  const report = { sets: parsed.length, cards: 0, inTcgdex: 0, cardmarket: 0, tcgplayerOnly: 0, tcgplayerTypes: { m: 0, d: 0, l: 0 }, noPrice: 0, setsOnCardmarket: expansions.size, unlinked };
  for (const g of parsed) {
    if (!g.cards.length) continue;
    // Keyed by TCGplayer's set id: several sets share a code (or have none). [name, release day, code]
    sets[g.groupId] = [g.name.replace(/^[^:]*:\s*/, ''), (g.publishedOn ?? '').slice(0, 10), g.code];
    const exp = expansions.get(g.groupId);
    const usd = (id) => g.usdBy.get(id) ?? null;
    const doubt = new Set();
    const matched = matchCards(g.cards, exp ? cmByExp.get(exp.exp) ?? [] : [], usd, cmValue, order, { pins: checked.pins, unproven: doubt });
    proveByTcgdex(g.cards, matched, doubt, { link, facts, exp: exp?.exp, product: cmProduct });
    proveMirrors(g.cards, matched, doubt, checked.pins);
    for (const p of doubt) unproven.add(p);
    const second = secondNumberings(g.cards);
    const shown = (c) => (isBundle(c) ? c.full.split(/\s\/\s/).map((n) => n.split('/')[0].trim()).join('+') : second.has(c.full.split('/')[1]?.trim()) ? c.full : c.number);
    for (const c of g.cards) {
      report.cards++;
      const tcgdexId = link.get(c.productId) ?? '';
      if (tcgdexId) report.inTcgdex++;
      const dex = c.kind === 'pokemon' ? findEn(c.name) : [];
      const m = matched.get(c.productId);
      let cmRow = null;
      if (m) {
        const pg = guide.get(m[0]);
        cmRow = m[1]
          ? [m[0], num(pg?.['trend-holo']), num(pg?.['avg30-holo']), num(pg?.['low-holo']), num(pg?.['avg7-holo']), num(pg?.['avg1-holo'])]
          : [m[0], num(pg?.trend), num(pg?.avg30), num(pg?.low), num(pg?.avg7), num(pg?.avg1)];
        if (cmRow[1] == null && cmRow[2] == null) cmRow = null; // no Cardmarket price: TCGplayer's below
      }
      const u = usd(c.productId);
      const eur = u != null && eurPerUsd ? Math.round(u * eurPerUsd * 100) / 100 : null;
      if (cmRow) report.cardmarket++; else if (eur != null) report.tcgplayerOnly++; else report.noPrice++;
      if (eur != null && !cmRow) report.tcgplayerTypes[g.typeBy.get(c.productId)]++;
      // [productId, set (TCGplayer set id), number, name, version, rarity, dex, tcgdexId, cardmarket, eur, eurType (m market, d mid, l low asking; only with eur)]
      // a label after the number ("Landorus - 398/742 (Mirror Holo)") left the number in the name: off here, after matching
      cards.push([c.productId, g.groupId, shown(c), c.name.replace(/\s+-\s+[A-Za-z0-9-]*\d+\/[A-Za-z0-9-]+$/, ''), c.label, c.rarity, dex.length > 1 ? dex : dex[0] ?? 0, tcgdexId, cmRow, eur, ...(eur != null ? [g.typeBy.get(c.productId) ?? null] : [])]);
    }
  }

  // TCGdex cards by Pokémon, found from their Japanese / Chinese names (many have no Pokédex number in TCGdex).
  const dexLists = (list, find) => {
    const out = {};
    for (const c of list) for (const d of find(c.name)) (out[d] ??= []).push([c.id, c.name, c.image ?? '']);
    return out;
  };
  report.unproven = cards.filter((r) => r[8] && unproven.has(r[0])).length;
  if (checked.bad.length) report.badPins = checked.bad;
  return {
    sets,
    cards,
    unproven: cards.filter((r) => r[8] && unproven.has(r[0])).map((r) => r[0]),
    tcgdexDex: { ja: dexLists(tcgdexJa, findJa), 'zh-tw': dexLists(tcgdexZhTw, findZh) },
    report,
  };
}

/* ------------------------------------------------------------------ download */

const UA = { 'User-Agent': 'collectthemall-prices (personal collection app)' };
export async function getJson(url, tries = 3) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      if (attempt >= tries) throw new Error(`${url}: ${err.message}`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

/** Today's TCGplayer Japanese catalogue and prices (category 85 on tcgcsv.com), TCGdex lists and the euro rate. */
export async function downloadJapanese() {
  const groups = (await getJson('https://tcgcsv.com/tcgplayer/85/groups')).results;
  if (!Array.isArray(groups) || groups.length < 300) throw new Error(`tcgcsv: ${groups?.length} groups`);
  await pool(groups, 4, async (g) => {
    const [products, prices] = await Promise.all([
      getJson(`https://tcgcsv.com/tcgplayer/85/${g.groupId}/products`).then((d) => d.results).catch(() => null),
      getJson(`https://tcgcsv.com/tcgplayer/85/${g.groupId}/prices`).then((d) => d.results).catch(() => null),
    ]);
    g.products = products;
    g.prices = prices;
  });
  const [tcgdexJa, tcgdexZhTw, ecb] = await Promise.all([
    getJson('https://api.tcgdex.net/v2/ja/cards'),
    getJson('https://api.tcgdex.net/v2/zh-tw/cards'),
    fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', { headers: UA, signal: AbortSignal.timeout(60_000) }).then((r) => r.text()),
  ]);
  const ecbDate = /<Cube\s+time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(ecb)?.[1] ?? null; // the day of the rate
  const tcgcsvAt = await fetch('https://tcgcsv.com/last-updated.txt', { headers: UA, signal: AbortSignal.timeout(30_000) }).then((r) => (r.ok ? r.text() : null)).then((t) => t?.trim() || null).catch(() => null);
  const usd = /currency=['"]USD['"]\s+rate=['"]([\d.]+)['"]/.exec(ecb);
  if (!usd) throw new Error('ECB: no USD rate');
  // a sane rate only: a wrong one would skew every price converted from dollars
  if (!(Number(usd[1]) > 0.5 && Number(usd[1]) < 2)) throw new Error(`ECB: unlikely USD rate ${usd[1]}`);
  return { ...checkDownload({ groups, tcgdexJa, tcgdexZhTw, eurPerUsd: 1 / Number(usd[1]) }), ecbDate, tcgcsvAt };
}

/**
 * A download fit to build from. A set without its products or its prices counts as not read (its cards of yesterday are
 * kept: without prices they would lose their estimates and pair their mirrors blind); more than a tenth of them, or a
 * short TCGdex list (every link would go), keeps yesterday's files.
 */
export function checkDownload({ groups, tcgdexJa, tcgdexZhTw, eurPerUsd }) {
  const read = groups.filter((g) => g.products && g.prices);
  const missing = groups.filter((g) => !(g.products && g.prices)).map((g) => g.groupId);
  if (missing.length > groups.length / 10) throw new Error(`tcgcsv: ${missing.length} sets could not be read`);
  for (const [name, list, least] of [['Japanese', tcgdexJa, 12000], ['Traditional Chinese', tcgdexZhTw, 6500]]) {
    if (!Array.isArray(list) || list.length < least) throw new Error(`TCGdex: only ${list?.length} ${name} cards`);
  }
  return { groups: read, missing, tcgdexJa, tcgdexZhTw, eurPerUsd };
}

/** Adds yesterday's cards (ja.json) of the sets not read today, with their marks as unconfirmed (ja-unproven.json's listings). */
export function keepSets(ja, missing, before, unprovenBefore) {
  const miss = new Set(missing);
  const cards = (before?.cards ?? []).filter((r) => miss.has(r[1]));
  ja.cards.push(...cards);
  for (const id of miss) if (before?.sets?.[id] && !ja.sets[id]) ja.sets[id] = before.sets[id];
  const doubted = new Set(unprovenBefore);
  ja.unproven.push(...cards.filter((r) => doubted.has(r[0])).map((r) => r[0]));
  ja.report.keptFromYesterday = { sets: miss.size, cards: cards.length };
}
