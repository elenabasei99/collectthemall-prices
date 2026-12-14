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

const LANGS = ['en', 'ja'];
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
 * indexOnePiece, `main` for a set's own expansion):
 *  own(code, lang)            the set's own expansion's products of that code
 *  reprint(setKey, code, l)   the reprinting set's expansions' products (as buildReprints does)
 *  all(code, lang)            every English / Japanese product with that code
 */
export function productLookups(index) {
  const { byExp, main, kindOf } = index;
  const all = { en: new Map(), ja: new Map() };
  for (const [exp, codes] of byExp) {
    const kind = kindOf(exp);
    if (kind === 'skip') continue;
    for (const [code, ids] of codes) all[kind].set(code, [...(all[kind].get(code) ?? []), ...ids]);
  }
  const sorted = (ids) => [...new Set(ids)].sort((a, b) => a - b);
  for (const m of Object.values(all)) for (const [k, v] of m) m.set(k, sorted(v));
  return {
    all: (code, lang) => all[lang].get(code) ?? [],
    own: (code, lang) => sorted(byExp.get(main.get(`${code.split('-')[0]}|${lang}`)?.exp)?.get(code) ?? []),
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

const validLink = (m) => !!m && Number.isInteger(m.p) && ['confirmed', 'estimated'].includes(m.q) && typeof m.since === 'string';

/** A previous file is usable only in its own format. */
export function readablePrevious(json) {
  return json && json.version === PRINTINGS_VERSION && json.printings && typeof json.printings === 'object' ? json : null;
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
 * @param priority  [pid] the owner cares about first (owned, wishlisted): orders the unmatched report
 * @param deps      { priceRow, steadyValue } from build.mjs
 * @param today     'YYYY-MM-DD'
 */
export function buildPrintings({ catalog, lookups, products, guide, previous = null, pins = {}, aliases = {}, priority = [], deps, today, updated }) {
  const prev = previous?.printings ?? {};
  const eurOf = (id) => deps.steadyValue(guide.get(id));
  const rowOf = (id) => deps.priceRow(guide.get(id));
  const report = { new: [], frozenKept: 0, expired: [], lost: [], gone: [], dropped: [], conflicts: [], orphanPins: [], orphanAliases: [], renameCandidates: [], inherited: [], unmatched: [], merged: catalog.problems.merged, collisions: catalog.problems.collisions };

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
  const claimed = { en: new Map(), ja: new Map() };
  const wanted = { en: new Map(), ja: new Map() };
  for (const pid of Object.keys(pins).sort()) {
    const target = out.has(pid) ? pid : aliasTo.get(pid);
    if (!target) { report.orphanPins.push(pid); continue; }
    for (const l of LANGS) {
      const id = pins[pid][l];
      if (id == null) continue;
      if (!Number.isInteger(id) || !products.has(id)) { report.orphanPins.push(`${pid} ${l} ${id}`); continue; }
      (wanted[l].get(id) ?? wanted[l].set(id, []).get(id)).push(target);
    }
  }
  for (const l of LANGS) for (const [id, pids] of wanted[l]) {
    if (new Set(pids).size > 1) { report.conflicts.push(`${l} product ${id} pinned to ${[...new Set(pids)].join(' and ')}`); continue; }
    const rec = out.get(pids[0]);
    if (rec.collision) { report.conflicts.push(`${pids[0]} is an unreviewed duplicate listing: pin ignored`); continue; }
    const same = rec.links[l]?.p === id && rec.links[l].m === 'pin';
    rec.links[l] = { p: id, q: 'confirmed', m: 'pin', since: same ? rec.links[l].since : today };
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
  const held = { en: 0, ja: 0 };
  for (const pid of Object.keys(prev).sort()) {
    if (out.has(pid) || aliasTo.has(pid)) continue;
    const { en: _en, ja: _ja, ...b } = prev[pid];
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
      const open = list.filter((p) => !p.collision && !out.get(p.pid).links[l]);
      if (!open.length) continue;
      const free = full.filter((id) => !claimed[l].has(id));
      const reason = (r) => open.forEach((p) => why.set(`${p.pid}|${l}`, r));
      let pairs = null, how = null, q = 'estimated';
      if (list.some((p) => p.collision)) reason('duplicate OPTCG listing, not reviewed');
      else if (!full.length) reason('no Cardmarket product for this code');
      else if (list.length === 1 && full.length === 1 && free.length === 1) {
        // one printing and one product in a set's own or reprinting expansion is structure, not a guess; Japanese
        // and promo links rest on a catalogue that is English or not event-specific
        pairs = [[open[0], full[0]]]; how = 'sole';
        if (l === 'en' && category !== 'promo') q = 'confirmed';
      } else if (l === 'ja') reason(`Japanese: ${list.length} printing(s), ${full.length} product(s), no safe evidence`);
      else if (category === 'promo' || category === 'reprint') reason(`${category} not one-to-one: ${list.length} printing(s), ${full.length} product(s)`);
      else if (open.length !== free.length) reason(`count differs: ${open.length} printing(s), ${free.length} free product(s)${held[l] ? ' (some products are held by printings OPTCG no longer lists)' : ''}`);
      else { pairs = rankPair(open, free, eurOf); how = 'rank'; if (!pairs) reason('prices too close or too far apart to pair'); }
      for (const [p, id] of pairs ?? []) { out.get(p.pid).links[l] = { p: id, q, m: how, since: today }; claimed[l].set(id, p.pid); why.delete(`${p.pid}|${l}`); }
    }
  }

  // --- the file
  const printings = {};
  for (const pid of [...out.keys()].sort()) {
    const { links, ...rest } = out.get(pid);
    const ls = {};
    for (const l of LANGS) if (links[l]) ls[l] = { p: links[l].p, q: links[l].q, m: links[l].m, since: links[l].since, ...(links[l].lost ? { lost: links[l].lost } : {}), r: rowOf(links[l].p) };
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
      bump(l, r.cat, r[l] ? r[l].q : 'unmatched');
      if (!r[l]) report.unmatched.push({ pid, lang: l, cat: r.cat, usd: r.usd, why: why.get(`${pid}|${l}`) ?? 'not matched', ...(prio.has(pid) ? { priority: true } : {}) });
    }
  }
  report.unmatched.sort((a, b) => (b.priority ? 1 : 0) - (a.priority ? 1 : 0) || (b.usd ?? 0) - (a.usd ?? 0) || a.pid.localeCompare(b.pid) || a.lang.localeCompare(b.lang));
  const file = {
    version: PRINTINGS_VERSION, updated,
    columns: { link: '{p: idProduct, q: confirmed|estimated, m: pin|sole|rank, since, r: [trend, avg30, low, avg7, avg1] in EUR}', usd: "OPTCG's market price in USD: a reference, never a valuation" },
    aliases: Object.fromEntries([...aliasTo].filter(([, to]) => out.has(to))),
    printings,
  };
  return { file, report: { counts, ...report } };
}
