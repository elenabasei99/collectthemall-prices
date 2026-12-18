// One Piece printings: a stable id for every OPTCG printing and an explicit, remembered link from each printing to
// the Cardmarket product that sells it, per language. Additive: nothing here changes onepiece.json (see build.mjs).
//
//  - Identity comes from the OPTCG record alone (set, picture code, version words): never from a list, a sort order
//    or a price.
//  - A product link is made once and then FROZEN. Daily price movements never re-pair; only an explicit pin
//    (scripts/printingPins.json) changes a link. Price rank is evidence for a first link, never proof ("estimated").
//  - English and Japanese are matched on their own. Japanese is never inferred from English rankings.
//  - OPTCG's USD price is kept as a reference (`usd`), never as a valuation.
//  - A printing the evidence can't settle stays unlinked (unpriced by Cardmarket) and is listed in the report.

export const PRINTINGS_VERSION = 1;
/** Days a printing OPTCG no longer lists (and a product Cardmarket no longer lists) is carried before it is dropped. */
export const KEEP_GONE_DAYS = 180;
export const KEEP_LOST_DAYS = 30;
/** Rank pairing is accepted only when each pair is within this ratio and neighbouring prices are this far apart. */
export const RANK_RATIO = 4;
export const RANK_SEPARATION = 1.25;

// en: English print. ja: the "Non-English" print (Cardmarket does not say the language). as: the "Asia Region Legal" print:
// the same Asian market by every sign we have (see expansionClass.mjs) but not proven Japanese, so it is kept in its own slot
// and every consumer must show it as language-uncertain.
const LANGS = ['en', 'ja', 'as'];
const num = (x) => (typeof x === 'number' && x > 0 ? Math.round(x * 100) / 100 : null);
const CODE = /\(([A-Z]{1,4}\d{0,2}-\d{2,3})\)/; // as in build.mjs: Cardmarket names end in the card code
const pidSetKey = (pid) => pid.split(':')[1];

export function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }

/** The card-code prefixes of an OPTCG set: "OP-05" → OP05, "OP14-EB04" → OP14 and EB04. */
export const prefixesOf = (setKey) => (/^[A-Z]+-\d+$/.test(setKey) ? [setKey.replace('-', '')] : setKey.split('-'));

/** Every ( ) and [ ] label of a name, except pure numbers and the card's own code. */
export function labelsOf(name, code) {
  return [...String(name).matchAll(/[(\[]([^)\]]+)[)\]]/g)].map((m) => m[1].trim()).filter((l) => !/^\d+$/.test(l) && l.toUpperCase() !== String(code).toUpperCase());
}
export const slugOf = (labels) => labels.join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The printing id of an OPTCG record. Promos are "PROMO" whatever set_id OPTCG gives them (it is the code prefix). */
export function pidOf(rec, promo = false) {
  const slug = slugOf(labelsOf(rec.card_name, rec.card_set_id));
  return `op1:${promo ? 'PROMO' : rec.set_id}:${rec.card_image_id}${slug ? `:${slug}` : ''}`;
}

/** Map idProduct → card code of every Cardmarket One Piece single (the code in its name). */
export function productCodes(singles) {
  const m = new Map();
  for (const p of singles) { const c = CODE.exec(p.name); if (c) m.set(p.idProduct, c[1]); }
  return m;
}

/**
 * The catalogue of printings from OPTCG's set/deck lists ({ setId: [record] | null }) and promos ([record] | null).
 * Records sharing a pid are merged only when scripts/printingReviews.json says they were verified to be one printing
 * (and the number of records still matches); otherwise the printing is flagged `collision` and never linked.
 * Returns { printings: Map pid → printing, ok: Set of sources read today (set ids, "PROMO"), problems }.
 */
export function catalogue({ sets, promos, reviews = {} }) {
  const groups = new Map();
  const ok = new Set();
  const add = (rec, promo) => {
    if (!rec?.card_image_id || !rec.card_set_id) return;
    const pid = pidOf(rec, promo);
    (groups.get(pid) ?? groups.set(pid, []).get(pid)).push({ rec, promo });
  };
  for (const [setId, list] of Object.entries(sets ?? {})) { if (!list) continue; ok.add(setId); for (const rec of list) { ok.add(rec.set_id); add(rec, false); } } // the key and the records' own set_id: either may name the set a pid carries
  if (promos) { ok.add('PROMO'); for (const rec of promos) add(rec, true); }
  const printings = new Map();
  const problems = { collisions: [], merged: [] };
  for (const pid of [...groups.keys()].sort()) {
    const g = groups.get(pid);
    const { rec, promo } = g[0];
    const setKey = promo ? 'PROMO' : rec.set_id;
    const code = rec.card_set_id;
    const reprint = !promo && !prefixesOf(setKey).some((p) => code.startsWith(`${p}-`));
    const alternate = /_p\d+$/i.test(rec.card_image_id) || labelsOf(rec.card_name, code).length > 0;
    const p = { pid, setKey, code, img: rec.card_image_id, name: rec.card_name, usd: num(rec.market_price),
      category: promo ? 'promo' : reprint ? 'reprint' : alternate ? 'alternate' : 'standard' };
    if (g.length > 1) {
      const review = reviews.duplicates?.[pid];
      const same = g.every((x) => x.rec.card_name === rec.card_name && x.rec.card_set_id === rec.card_set_id);
      if (review?.decision === 'same-printing' && review.records === g.length && same) { p.dups = g.length; problems.merged.push(pid); }
      else { p.collision = true; problems.collisions.push(`${pid} x${g.length}`); }
    }
    printings.set(pid, p);
  }
  return { printings, ok, problems };
}

/**
 * Cardmarket products by card code and language, from the index the legacy build uses (`byExp` and `kindOf` of
 * indexOnePiece, `main` for a set's own expansion, `mainAsia` the same for Asia Region Legal expansions, language `as`):
 *  own(code, lang)            the set's own expansion's products of that code
 *  reprint(setKey, code, l)   the reprinting set's expansions' products (as buildReprints does)
 *  all(code, lang)            every English / Japanese product with that code
 */
export function productLookups(index) {
  const { byExp, kindOf } = index;
  const main = new Map([...index.main, ...(index.mainAsia ?? [])]);
  const all = { en: new Map(), ja: new Map(), as: new Map() };
  for (const [exp, codes] of byExp) {
    const kind = index.classOf?.(exp) === 'asia' ? 'as' : kindOf(exp);
    if (kind === 'skip') continue;
    for (const [code, ids] of codes) all[kind].set(code, [...(all[kind].get(code) ?? []), ...ids]);
  }
  const sorted = (ids) => [...new Set(ids)].sort((a, b) => a - b);
  for (const m of Object.values(all)) for (const [k, v] of m) m.set(k, sorted(v));
  return {
    all: (code, lang) => all[lang].get(code) ?? [],
    // the set's own expansion; a code it lacks may be in another expansion of the same release (OP14-EB04 and OP15-EB04 both hold EB04 cards)
    own: (code, lang) => {
      const key = `${code.split('-')[0]}|${lang}`;
      for (const exp of [main.get(key)?.exp, ...(index.alsoMain?.get(key) ?? []).map((x) => x.exp)]) {
        const ids = exp != null ? byExp.get(exp)?.get(code) : null;
        if (ids?.length) return sorted(ids);
      }
      return [];
    },
    reprint: (setKey, code, lang) => sorted(prefixesOf(setKey).map((p) => main.get(`${p}|${lang}`)?.exp).filter((e) => e != null).flatMap((e) => byExp.get(e)?.get(code) ?? [])),
  };
}

/** Rank-pair printings (OPTCG USD) with products (Cardmarket EUR); null unless every pair is safe. Evidence, not proof. */
export function rankPair(printings, products, eurOf) {
  if (printings.length !== products.length || !printings.length) return null;
  const ps = printings.map((p) => ({ p, v: p.usd })).sort((a, b) => a.v - b.v || a.p.pid.localeCompare(b.p.pid));
  const qs = products.map((id) => ({ id, v: eurOf(id) })).sort((a, b) => a.v - b.v || a.id - b.id);
  if (ps.some((x) => !x.v) || qs.some((x) => !x.v)) return null;
  const apart = (xs) => xs.every((x, i) => i === 0 || x.v / xs[i - 1].v >= RANK_SEPARATION);
  if (!apart(ps) || !apart(qs)) return null;
  if (ps.some((x, i) => Math.max(x.v, qs[i].v) / Math.min(x.v, qs[i].v) > RANK_RATIO)) return null;
  return ps.map((x, i) => [x.p, qs[i].id]);
}

/**
 * Rank pairing for the non-English (ja) and Asia (as) markets. OPTCG's USD says which printing is dearer, not how dear in
 * a market of its own, so besides the separation gate on both sides one of two kinds of evidence is needed:
 *  - 'usd': every pair is within RANK_RATIO of its USD, as for English; or
 *  - 'cross-market': the pairs are within RANK_RATIO of each other's ratio (the market sells at its own level), and every
 *    printing's linked English product orders the printings the same way, clearly separated.
 * Whenever every printing has an English product, a disagreeing order vetoes the pairing in both cases.
 * @param enEurOf  pid → price of the printing's English product, or null
 * @returns {{ pairs, ev } | { why }}
 */
export function rankPairMarket(printings, products, eurOf, enEurOf = () => null) {
  if (printings.length !== products.length || !printings.length) return { why: 'counts differ' };
  const ps = printings.map((p) => ({ p, v: p.usd })).sort((a, b) => a.v - b.v || a.p.pid.localeCompare(b.p.pid));
  const qs = products.map((id) => ({ id, v: eurOf(id) })).sort((a, b) => a.v - b.v || a.id - b.id);
  if (ps.some((x) => !x.v) || qs.some((x) => !x.v)) return { why: 'a price is missing' };
  const apart = (xs) => xs.every((x, i) => i === 0 || x.v / xs[i - 1].v >= RANK_SEPARATION);
  if (!apart(ps) || !apart(qs)) return { why: 'prices too close to pair' };
  const pairs = ps.map((x, i) => [x.p, qs[i].id]);
  const en = ps.map((x) => enEurOf(x.p.pid));
  const haveEn = en.every((v) => v);
  if (haveEn && en.some((v, i) => i && v < en[i - 1])) return { why: 'the English products order the printings differently' };
  const ratio = (x, y) => Math.max(x, y) / Math.min(x, y);
  if (ps.every((x, i) => ratio(x.v, qs[i].v) <= RANK_RATIO)) return { pairs, ev: 'usd' };
  const ks = ps.map((x, i) => qs[i].v / x.v).sort((a, b) => a - b), k = ks[ks.length >> 1];
  if (!ps.every((x, i) => ratio(qs[i].v / x.v, k) <= RANK_RATIO)) return { why: 'prices too far apart to pair' };
  if (!haveEn) return { why: 'prices far from OPTCG and no English products to check the order' };
  if (!apart(en.map((v) => ({ v })))) return { why: 'the English products do not separate the printings' };
  return { pairs, ev: 'cross-market' };
}

export const HISTORY_VERSION = 1;
/** Below this (EUR or USD) prices are too noisy to call two sources contradictory. */
const MIN_EVIDENCE = 0.5;

/** Who checked a pin, how and when (from the pin file): kept on the link and in the permanent ledger. */
export const provenanceOf = (pin) => (pin?.by || pin?.method || pin?.verified ? { pv: { ...(pin.by ? { by: pin.by } : {}), ...(pin.method ? { method: pin.method } : {}), ...(pin.verified ? { on: pin.verified } : {}) } } : {});

const validLink = (m) => !!m && Number.isInteger(m.p) && ['confirmed', 'estimated'].includes(m.q) && typeof m.since === 'string';

/** A previous file is usable only in its own format. */
export function readablePrevious(json) {
  return json && json.version === PRINTINGS_VERSION && json.printings && typeof json.printings === 'object' ? json : null;
}

/** The permanent ledger is usable only in its own format. */
export function readableHistory(json) {
  return json && json.version === HISTORY_VERSION && json.links && typeof json.links === 'object' && !Array.isArray(json.links) ? json : null;
}

/**
 * Estimated English links that today's evidence disagrees with: reported, never changed. Two kinds:
 * - ratio: the EUR/USD ratio of the pair is more than RANK_RATIO times away from the median ratio of confirmed links;
 * - order: two printings of one code in one set whose USD prices are clearly ordered one way and whose frozen
 *   products' EUR prices the other way (the pairing may have been right when made and the products renumbered since).
 */
export function contradictions(printings, eurOf) {
  const links = [];
  for (const pid of Object.keys(printings).sort()) {
    const r = printings[pid];
    if (r.gone || r.collision || !(r.usd >= MIN_EVIDENCE)) continue;
    // English only: OPTCG's USD is an English-market price, no evidence for a Japanese product
    const l = 'en';
    if (r[l] && !r[l].lost) { const eur = eurOf(r[l].p); if (eur >= MIN_EVIDENCE) links.push({ pid, l, q: r[l].q, m: r[l].m, p: r[l].p, usd: r.usd, eur, code: r.img.split('_')[0], set: pid.split(':')[1], cat: r.cat }); }
  }
  const sure = links.filter((x) => x.q === 'confirmed').map((x) => x.eur / x.usd).sort((a, b) => a - b);
  const median = sure.length ? sure[Math.floor(sure.length / 2)] : null;
  const out = [];
  if (median) for (const x of links) {
    if (x.q !== 'estimated' && x.m !== 'pin') continue;
    const ratio = x.eur / x.usd / median;
    if (ratio > RANK_RATIO || ratio < 1 / RANK_RATIO) out.push({ kind: 'ratio', ...(x.m === 'pin' ? { pinned: true } : {}), lang: x.l, pid: x.pid, product: x.p, usd: x.usd, eur: x.eur, off: Math.round((ratio > 1 ? ratio : 1 / ratio) * 10) / 10 });
  }
  const byCode = new Map();
  // printings of one code in one set are priced from the same expansion; across sets they are not comparable
  for (const x of links) (byCode.get(`${x.l}|${x.set}|${x.code}`) ?? byCode.set(`${x.l}|${x.set}|${x.code}`, []).get(`${x.l}|${x.set}|${x.code}`)).push(x);
  for (const group of byCode.values()) for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
    const a = group[i], b = group[j];
    if (a.cat === 'promo' || b.cat === 'promo' || (a.q !== 'estimated' && a.m !== 'pin' && b.q !== 'estimated' && b.m !== 'pin')) continue;
    const [lo, hi] = a.usd <= b.usd ? [a, b] : [b, a];
    if (hi.usd / lo.usd >= RANK_SEPARATION && lo.eur / hi.eur >= RANK_SEPARATION) out.push({ kind: 'order', ...(a.m === 'pin' || b.m === 'pin' ? { pinned: true } : {}), lang: a.l, pids: [lo.pid, hi.pid], products: [lo.p, hi.p], usd: [lo.usd, hi.usd], eur: [lo.eur, hi.eur] });
  }
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || (a.pid ?? a.pids[0]).localeCompare(b.pid ?? b.pids[0]) || a.lang.localeCompare(b.lang));
}

/**
 * Today's printings file and its report.
 * @param catalog   result of catalogue()
 * @param lookups   productLookups(index)
 * @param products  Map idProduct → code (productCodes) of every Cardmarket One Piece single
 * @param guide     Map idProduct → price guide entry
 * @param previous  yesterday's file (readablePrevious) or null: the memory of frozen links, first-seen days, missing records
 * @param pins      { pid: { en?: idProduct, ja?: idProduct, note, verified } }, checked by hand
 * @param aliases   { oldPid: newPid }, reviewed by hand (renames, renumbering)
 * @param history   the permanent ledger (readableHistory) or null: every link and alias ever made, kept whatever the retention above
 * @param priority  [pid] the owner cares about first (owned, wishlisted): orders the unmatched report
 * @param deps      { priceRow, steadyValue, marketOf? } from build.mjs; marketOf(idProduct) → 'en' | 'ja' | 'as' | null (the market of the product's expansion)
 * @param today     'YYYY-MM-DD'
 */
export function buildPrintings({ catalog, lookups, products, guide, previous = null, history = null, pins = {}, aliases: reviewedAliases = {}, priority = [], deps, today, updated }) {
  const prev = previous?.printings ?? {};
  const eurOf = (id) => deps.steadyValue(guide.get(id));
  const rowOf = (id) => deps.priceRow(guide.get(id));
  // aliases ever written stay valid, today's reviewed file winning when it says something else
  const aliases = { ...(history?.aliases ?? {}), ...reviewedAliases };
  const report = { new: [], frozenKept: 0, expired: [], lost: [], gone: [], dropped: [], conflicts: [], pinChecks: { structural: [], warnings: [] }, orphanPins: [], orphanAliases: [], renameCandidates: [], inherited: [], unmatched: [], merged: catalog.problems.merged, collisions: catalog.problems.collisions, restored: [], contradictions: [], wrongMarket: [] };

  // aliases (old → new): chains followed, cycles and dead targets reported
  const aliasTo = new Map();
  for (const old of Object.keys(aliases).sort()) {
    let to = aliases[old], hops = 0;
    while (aliases[to] && hops++ < 5) to = aliases[to];
    if (to === old || aliases[to] || !catalog.printings.has(to)) report.orphanAliases.push(`${old} → ${aliases[old]}`);
    else aliasTo.set(old, to);
  }
  const inheritedFrom = (pid) => { for (const [old, to] of aliasTo) if (to === pid && prev[old]) return prev[old]; return null; };

  // --- one record per printing, with the memory of yesterday (or of the pid it was renamed from)
  const out = new Map();
  for (const [pid, p] of catalog.printings) {
    const before = prev[pid] ?? inheritedFrom(pid);
    if (!before) report.new.push(pid); else if (!prev[pid]) report.inherited.push(pid);
    out.set(pid, {
      img: p.img, name: p.name, cat: p.category, usd: p.usd, seen: today, first: before?.first ?? today,
      ...(p.dups ? { dups: p.dups } : {}), ...(p.collision ? { collision: true } : {}),
      links: Object.fromEntries(LANGS.map((l) => [l, validLink(before?.[l]) ? { ...before[l] } : null])),
    });
  }

  // --- pins win over everything; a product pinned to two printings is refused for both
  const claimed = Object.fromEntries(LANGS.map((l) => [l, new Map()]));
  const wanted = Object.fromEntries(LANGS.map((l) => [l, new Map()]));
  const langOk = new Set();
  const pinOf = new Map(); // `${pid}|${lang}` → the pin entry that names it
  for (const pid of Object.keys(pins).sort()) {
    const target = out.has(pid) ? pid : aliasTo.get(pid);
    if (!target) { report.orphanPins.push(pid); continue; }
    for (const l of LANGS) {
      const id = pins[pid][l];
      if (id == null) continue;
      if (!Number.isInteger(id) || !products.has(id)) { report.orphanPins.push(`${pid} ${l} ${id}`); continue; }
      // a product of another card code can never be this printing: refused (a structural contradiction, not a price opinion)
      if (products.get(id) !== catalog.printings.get(target).code) { report.pinChecks.structural.push({ kind: 'code', pid: target, lang: l, product: id, refused: true, found: products.get(id), expected: catalog.printings.get(target).code }); continue; }
      (wanted[l].get(id) ?? wanted[l].set(id, []).get(id)).push(target);
      pinOf.set(`${target}|${l}`, pins[pid]);
      if (pins[pid].langVerified?.includes(l)) langOk.add(`${target}|${l}`);
    }
  }
  for (const l of LANGS) for (const [id, pids] of wanted[l]) {
    if (new Set(pids).size > 1) { report.conflicts.push(`${l} product ${id} pinned to ${[...new Set(pids)].join(' and ')}`); report.pinChecks.structural.push({ kind: 'duplicate-claim', lang: l, product: id, pids: [...new Set(pids)], refused: true }); continue; }
    const rec = out.get(pids[0]);
    if (rec.collision) { report.conflicts.push(`${pids[0]} is an unreviewed duplicate listing: pin ignored`); continue; }
    const same = rec.links[l]?.p === id && rec.links[l].m === 'pin';
    // a person who checked the language of that product's cards says so in the pin (`langVerified: ["ja"]`); otherwise ja and as stay language-uncertain
    rec.links[l] = { p: id, q: 'confirmed', m: 'pin', ...(l !== 'en' && langOk.has(`${pids[0]}|${l}`) ? { lv: 1 } : {}), ...provenanceOf(pinOf.get(`${pids[0]}|${l}`)), since: same ? rec.links[l].since : today };
    claimed[l].set(id, pids[0]);
  }

  // --- frozen links stay while the product exists under the same card code; else a grace period, then they are freed
  for (const l of LANGS) for (const pid of [...out.keys()].sort()) {
    const rec = out.get(pid);
    let m = rec.links[l];
    if (!m) continue;
    if (m.m === 'pin') {
      if (claimed[l].get(m.p) === pid) continue; // still pinned today
      m = rec.links[l] = { ...m, q: 'estimated', m: 'unpinned' }; // the pin was removed: the link stays, nobody vouches for it
    }
    // an unpinned link to a product of another market (an English link to an Asia product, left by an older classification) is freed and matched again
    const sold = deps.marketOf?.(m.p);
    if (m.m !== 'pin' && sold && sold !== l) { report.wrongMarket.push(`${pid} ${l} ${m.p} (${sold})`); rec.links[l] = null; continue; }
    const other = claimed[l].get(m.p);
    if (other && other !== pid) { report.conflicts.push(`${pid} ${l}: product ${m.p} is pinned to ${other}`); rec.links[l] = null; continue; }
    if (products.get(m.p) !== catalog.printings.get(pid).code) {
      const since = m.lost ?? today;
      if (daysBetween(since, today) > KEEP_LOST_DAYS) { report.expired.push(`${pid} ${l} ${m.p}`); rec.links[l] = null; continue; }
      report.lost.push(`${pid} ${l} ${m.p}`);
      rec.links[l] = { ...m, lost: since };
    } else {
      const { lost: _lost, ...kept } = m;
      rec.links[l] = kept; report.frozenKept++;
    }
    claimed[l].set(m.p, pid);
  }

  // --- printings OPTCG didn't give today: carried with their links; aged only when their source was readable today
  const held = Object.fromEntries(LANGS.map((l) => [l, 0]));
  for (const pid of Object.keys(prev).sort()) {
    if (out.has(pid) || aliasTo.has(pid)) continue;
    const { en: _en, ja: _ja, as: _as, ...b } = prev[pid];
    const readable = catalog.ok.has(pidSetKey(pid));
    const gone = readable ? (b.gone ?? today) : b.gone;
    if (gone && daysBetween(gone, today) > KEEP_GONE_DAYS && !pins[pid]) { report.dropped.push(pid); continue; }
    if (readable) report.gone.push(pid);
    const links = Object.fromEntries(LANGS.map((l) => [l, validLink(prev[pid][l]) ? { ...prev[pid][l] } : null]));
    out.set(pid, { ...b, ...(gone ? { gone } : {}), links });
    // its products stay its own: a new printing does not take them until a person decides (pin, alias) or it is dropped
    for (const l of LANGS) if (links[l] && !claimed[l].has(links[l].p)) { claimed[l].set(links[l].p, pid); held[l]++; }
  }
  // rename / renumbering hints for a human, never applied: a vanished pid next to a new one in the same set and code
  for (const pid of report.gone) {
    const g = prev[pid];
    const near = report.new.map((n) => catalog.printings.get(n)).filter((n) => n.setKey === pidSetKey(pid) && n.code === pid.split(':')[2].split('_')[0] && (n.img === g.img || n.name === g.name));
    if (near.length) report.renameCandidates.push({ was: pid, maybe: near.map((n) => n.pid) });
  }

  // --- a printing that comes back (or was never linked here) takes its old product again, if that is still free and the same card
  for (const l of LANGS) for (const pid of [...out.keys()].sort()) {
    const rec = out.get(pid);
    if (rec.links[l] || rec.collision || rec.gone) continue;
    const past = (history?.links?.[pid]?.[l] ?? []).filter((e) => !claimed[l].has(e.p) && products.get(e.p) === catalog.printings.get(pid)?.code && (deps.marketOf?.(e.p) ?? l) === l).sort((a, b) => b.since.localeCompare(a.since) || a.p - b.p)[0];
    if (!past) continue;
    rec.links[l] = { p: past.p, q: 'estimated', m: 'restored', since: today };
    claimed[l].set(past.p, pid); report.restored.push(`${pid} ${l} ${past.p}`);
  }

  // --- new links, scope by scope (own set / reprinting set / promo family), per language, from what is left over
  const scopes = new Map();
  const scopeOf = (p) => (p.category === 'promo' ? `promo|${p.code}` : p.category === 'reprint' ? `rep|${p.setKey}|${p.code}` : `own|${p.code}`);
  for (const p of catalog.printings.values()) (scopes.get(scopeOf(p)) ?? scopes.set(scopeOf(p), []).get(scopeOf(p))).push(p);
  const reprintClaims = new Map(); // `code|lang` → products a reprinting set accounts for (a promo of that code is not those)
  for (const [key, list] of scopes) if (key.startsWith('rep|')) for (const l of LANGS) {
    const k = `${list[0].code}|${l}`;
    reprintClaims.set(k, [...(reprintClaims.get(k) ?? []), ...lookups.reprint(list[0].setKey, list[0].code, l)]);
  }
  const why = new Map();
  for (const key of [...scopes.keys()].sort()) {
    const list = scopes.get(key).sort((a, b) => a.pid.localeCompare(b.pid));
    const { category, code } = list[0];
    for (const l of LANGS) {
      const full = category === 'promo'
        ? (code.startsWith('P-') ? lookups.all(code, l) : lookups.all(code, l).filter((id) => !lookups.own(code, l).includes(id) && !(reprintClaims.get(`${code}|${l}`) ?? []).includes(id)))
        : category === 'reprint' ? lookups.reprint(list[0].setKey, code, l) : lookups.own(code, l);
      // a pinned product outside the expansions that sell this code for this scope: reported (kept: the owner decided)
      for (const p of list) { const m = out.get(p.pid).links[l]; if (m?.m === 'pin' && !m.lost && !full.includes(m.p)) report.pinChecks.structural.push({ kind: 'expansion', pid: p.pid, lang: l, product: m.p, refused: false, candidates: full.slice(0, 8) }); }
      const open = list.filter((p) => !p.collision && !out.get(p.pid).links[l]);
      if (!open.length) continue;
      const free = full.filter((id) => !claimed[l].has(id));
      const reason = (r) => open.forEach((p) => why.set(`${p.pid}|${l}`, r));
      let pairs = null, how = null, q = 'estimated', ev = null;
      if (list.some((p) => p.collision)) reason('duplicate OPTCG listing, not reviewed');
      else if (!full.length) { if (l !== 'as') reason('no Cardmarket product for this code'); } // most sets have no Asia Region Legal expansion: not a gap
      else if (list.length === 1 && full.length === 1 && free.length === 1) {
        // one printing and one product in a set's own or reprinting expansion is structure, not a guess; Japanese
        // and promo links rest on a catalogue that is English or not event-specific
        pairs = [[open[0], full[0]]]; how = 'sole';
        if (l === 'en' && category !== 'promo') q = 'confirmed';
      } else if (category === 'promo' || category === 'reprint') reason(`${category} not one-to-one: ${list.length} printing(s), ${full.length} product(s)${l === 'en' ? '' : ' (no rank pairing for promos and reprints)'}`);
      else if (open.length !== free.length) reason(`count differs: ${open.length} printing(s), ${free.length} free product(s)${held[l] ? ' (some products are held by printings OPTCG no longer lists)' : ''}`);
      else if (l === 'en') { pairs = rankPair(open, free, eurOf); how = 'rank'; if (!pairs) reason('prices too close or too far apart to pair'); }
      else {
        // ja / as, standard and alternate printings of a set's own code only: OPTCG's USD is an English-market price, so the
        // pairing needs more than the English gate (see rankPairMarket); the link says which evidence carried it
        const r = rankPairMarket(open, free, eurOf, (pid) => { const m = out.get(pid).links.en; return m && !m.lost ? eurOf(m.p) : null; });
        if (r.pairs) { pairs = r.pairs; how = 'rank'; ev = r.ev; } else reason(`${l === 'ja' ? 'Japanese' : 'Asia'}: ${r.why}`);
      }
      for (const [p, id] of pairs ?? []) { out.get(p.pid).links[l] = { p: id, q, m: how, ...(ev ? { ev } : {}), since: today }; claimed[l].set(id, p.pid); why.delete(`${p.pid}|${l}`); }
    }
  }

  // --- the file
  const printings = {};
  for (const pid of [...out.keys()].sort()) {
    const { links, ...rest } = out.get(pid);
    const ls = {};
    // a pin that is structurally contradicted (another market, outside the expansions that sell the code) stays as the owner's record
    // but is not a confirmation: the link is `estimated`, flagged `x`, and so never counts as verified pricing
    for (const l of LANGS) {
      const k = links[l];
      if (k?.m !== 'pin' || k.lost) continue;
      const sold = deps.marketOf?.(k.p);
      if (sold && sold !== l) report.pinChecks.structural.push({ kind: 'market', pid, lang: l, product: k.p, sold, refused: false });
      const mine = report.pinChecks.structural.filter((x) => x.pid === pid && x.lang === l && !x.refused);
      const bad = mine.find((x) => x.kind === 'market') ?? mine.find((x) => x.kind === 'expansion');
      if (bad) links[l] = { ...k, q: 'estimated', x: bad.kind };
    }
    for (const l of LANGS) if (links[l]) ls[l] = { p: links[l].p, q: links[l].q, m: links[l].m, ...(links[l].ev ? { ev: links[l].ev } : {}), ...(links[l].lv ? { lv: 1 } : {}), ...(links[l].x ? { x: links[l].x } : {}), ...(links[l].pv ? { pv: links[l].pv } : {}), since: links[l].since, ...(links[l].lost ? { lost: links[l].lost } : {}), r: rowOf(links[l].p) };
    printings[pid] = { ...rest, ...ls };
  }

  // --- coverage by language, category and confidence, and the unmatched list (priority first, then OPTCG's USD)
  const counts = {};
  const bump = (l, cat, k) => { const c = ((counts[l] ??= {})[cat] ??= {}); c[k] = (c[k] ?? 0) + 1; };
  const prio = new Set(priority);
  for (const [pid, r] of Object.entries(printings)) {
    if (r.gone) continue;
    if (r.collision) { bump('both', r.cat, 'collision'); continue; }
    for (const l of LANGS) {
      if (l === 'as' && !r.as && !why.has(`${pid}|as`)) continue; // no Asia Region Legal product for it: nothing to report
      bump(l, r.cat, r[l] ? r[l].q : 'unmatched');
      if (!r[l]) report.unmatched.push({ pid, lang: l, cat: r.cat, usd: r.usd, why: why.get(`${pid}|${l}`) ?? 'not matched', ...(prio.has(pid) ? { priority: true } : {}) });
    }
  }
  report.unmatched.sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0) || (b.usd ?? 0) - (a.usd ?? 0) || a.pid.localeCompare(b.pid) || a.lang.localeCompare(b.lang));
  report.contradictions = contradictions(printings, eurOf);
  report.pinChecks.warnings = report.contradictions.filter((c) => c.pinned);
  // links whose product is sold in another market than their slot (an English link to an Asia product): reported with the
  // products of the right market for that code, never changed (a pin is how a person decides)
  report.marketMismatch = [];
  if (deps.marketOf) for (const pid of Object.keys(printings).sort()) {
    const r = printings[pid];
    for (const l of LANGS) {
      const m = r[l] && !r[l].lost ? deps.marketOf(r[l].p) : null;
      if (m && m !== l) report.marketMismatch.push({ pid, slot: l, product: r[l].p, sold: m, q: r[l].q, m: r[l].m, candidates: lookups.all(r.img.split('_')[0], l).slice(0, 6) });
    }
  }
  const ledger = nextHistory({ history, printings, retired: report.dropped.map((pid) => ({ pid, ...(({ en, ja, as, ...b }) => b)(prev[pid]) })), aliases: { ...aliases }, today, updated });
  const file = {
    version: PRINTINGS_VERSION, updated,
    columns: { link: '{p: idProduct, q: confirmed|estimated, m: pin|sole|rank, ev: usd|cross-market (rank only), lv: 1 only when a person verified the language of the cards (a pin), since, r: [trend, avg30, low, avg7, avg1] in EUR}. Slots: en English; ja the Non-English print (language not stated by Cardmarket); as the Asia Region Legal print, language NOT proven: always show it as uncertain, never as Japanese', usd: "OPTCG's market price in USD: a reference, never a valuation" },
    aliases: Object.fromEntries([...aliasTo].filter(([, to]) => out.has(to))),
    printings,
  };
  return { file, history: ledger, report: { counts, ...report } };
}

/**
 * The permanent ledger. Append-only: a link is identified by (pid, language, product); it is opened the first day it is
 * seen and closed (`end`, `why`) the day it stops being today's link, and nothing is ever deleted: not when the printing
 * leaves the catalogue (kept in `retired`), not when the link is freed, not when a rename makes its pid an alias.
 */
export function nextHistory({ history, printings, retired, aliases, today, updated }) {
  const links = JSON.parse(JSON.stringify(history?.links ?? {}));
  for (const [pid, r] of Object.entries(printings)) for (const l of LANGS) {
    if (!r[l]) continue;
    const list = ((links[pid] ??= {})[l] ??= []);
    const open = list.find((e) => e.p === r[l].p);
    if (open) { open.q = r[l].q; open.m = r[l].m; if (r[l].pv) open.pv = r[l].pv; if (open.end) { delete open.end; delete open.why; open.back = today; } }
    else list.push({ p: r[l].p, q: r[l].q, m: r[l].m, ...(r[l].pv ? { pv: r[l].pv } : {}), since: r[l].since });
  }
  for (const pid of Object.keys(links)) for (const l of LANGS) for (const e of links[pid][l] ?? []) {
    if (e.end || printings[pid]?.[l]?.p === e.p) continue;
    e.end = today;
    e.why = !printings[pid] ? (aliases[pid] ? 'renamed' : 'printing left the catalogue') : !printings[pid][l] ? 'link freed' : 'replaced';
  }
  const gone = { ...(history?.retired ?? {}) };
  for (const { pid, ...b } of retired) gone[pid] = { ...b, retired: today };
  const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  return { version: HISTORY_VERSION, updated, aliases: sortKeys({ ...(history?.aliases ?? {}), ...aliases }), links: sortKeys(links), retired: sortKeys(gone) };
}
