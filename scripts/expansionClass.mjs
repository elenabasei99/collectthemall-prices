// What kind of print a Cardmarket One Piece expansion sells, told from the names of its boxes (Cardmarket's product list
// has no language field). One rule, used by the legacy index (build.mjs), the special versions and the printings.
//
//   english      no mark: the English print
//   non-english  "(Non-English)" boxes: the print sold outside the English market. Cardmarket does not say which language
//   japanese     decks named "(Japanese)"
//   asia         every box says "(Asia Region Legal)": a print sold in Asia. Not proven to be Japanese or English text
//   pre-errata   skipped
//
// Evidence that "Non-English" and "Asia Region Legal" name the same Asian-market print (checked against the real product
// list, 2026-12-15): one expansion holds boxes of both marks (OP-08 5551, OP-13 6277, The Best 5804 and Vol.2 6233);
// their singles are priced like each other (median 0.47 to 0.66 of the English twin, a box a third of the English one)
// and unlike English prints; each appears before its English twin. That is circumstantial: it says they are one market,
// not which language the cards are in, so asia links are kept apart (the `as` slot) and flagged.

/** Cardmarket's own spelling mistake in EB-04 (expansion 6478: "Asia Region Lega") is matched too. */
export const ASIA = /asia region leg/i;
export const NON_ENGLISH = /non-english/i;
export const JAPANESE = /\(japanese\)/i;

export function classifyExpansion(names) {
  if (names.some((n) => /pre-errata/i.test(n))) return 'pre-errata';
  if (names.length && names.every((n) => ASIA.test(n))) return 'asia';
  if (names.some((n) => NON_ENGLISH.test(n))) return 'non-english';
  if (names.some((n) => JAPANESE.test(n))) return 'japanese';
  return 'english';
}

/** The legacy print kind: 'ja' for the non-English print, 'en', or 'skip' (not a main market the app prices from). */
export const kindOfClass = (cls) => (cls === 'pre-errata' || cls === 'asia' ? 'skip' : cls === 'english' ? 'en' : 'ja');

const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : null);

/**
 * One line per expansion that sells One Piece singles: its class, the labels in its boxes, its first product day, its
 * commonest card prefixes and, for a non-English or asia expansion with an English twin of the same prefix, the median
 * ratio of its prices to the English ones (code by code, products sorted by price, English at least 0.5 EUR).
 */
export function expansionReport(singles, nonsingles, eurOf, classOf, codeOf) {
  const boxes = new Map();
  for (const p of nonsingles) boxes.set(p.idExpansion, [...(boxes.get(p.idExpansion) ?? []), p.name]);
  const exps = new Map();
  for (const p of singles) {
    const code = codeOf(p);
    const e = exps.get(p.idExpansion) ?? exps.set(p.idExpansion, { id: p.idExpansion, singles: 0, first: p.dateAdded ?? '', prefixes: {}, codes: new Map() }).get(p.idExpansion);
    e.singles++;
    if (p.dateAdded && p.dateAdded < e.first) e.first = p.dateAdded;
    if (code) { const pre = code.split('-')[0]; e.prefixes[pre] = (e.prefixes[pre] ?? 0) + 1; e.codes.set(code, [...(e.codes.get(code) ?? []), eurOf(p.idProduct)]); }
  }
  const list = [...exps.values()].map((e) => {
    const names = boxes.get(e.id) ?? [];
    const top = Object.entries(e.prefixes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
    return { ...e, names, top, cls: classOf(e.id) };
  });
  const english = new Map();
  for (const e of list) if (e.cls === 'english' && e.top && (!english.has(e.top) || e.singles > english.get(e.top).singles)) english.set(e.top, e);
  return list.sort((a, b) => a.id - b.id).map((e) => {
    const twin = e.cls === 'asia' || e.cls === 'non-english' ? english.get(e.top) : null;
    const ratios = [];
    if (twin) for (const [code, prices] of e.codes) {
      const other = twin.codes.get(code);
      if (!other || other.length !== prices.length || prices.some((x) => !x) || other.some((x) => !x)) continue;
      const a = [...prices].sort((x, y) => x - y), b = [...other].sort((x, y) => x - y);
      a.forEach((v, i) => { if (b[i] >= 0.5) ratios.push(v / b[i]); });
    }
    const r = median(ratios);
    return {
      id: e.id, class: e.cls, singles: e.singles, first: e.first.slice(0, 10), prefix: e.top, boxes: e.names.length,
      labels: { nonEnglish: e.names.filter((n) => NON_ENGLISH.test(n)).length, asia: e.names.filter((n) => ASIA.test(n)).length },
      ...(e.names.some((n) => NON_ENGLISH.test(n)) && e.names.some((n) => ASIA.test(n)) ? { mixedLabels: true } : {}),
      ...(!e.names.length ? { noBoxes: true } : {}),
      ...(r != null ? { priceVsEnglish: Math.round(r * 100) / 100, pairs: ratios.length } : {}),
    };
  });
}
