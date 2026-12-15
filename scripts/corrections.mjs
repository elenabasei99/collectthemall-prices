// Pricing corrections: a day on which the Cardmarket product that prices a version of a card changed (a classification
// fixed, a version paired differently, a product that came or went) is not a market move. The ledger lists those rows with
// yesterday's and today's price, so the app can keep them out of the gains and losses it shows. Append-only for 120 days.

export const CORRECTIONS_VERSION = 1;
export const KEEP_CORRECTION_DAYS = 120;

const short = (r) => (r ? [r[0], r[1] ?? null, r[2] ?? null] : null); // idProduct, trend, avg30

/**
 * Rows of cards[code][lang][version] whose product is not yesterday's (or that appeared or vanished).
 * @param prev   yesterday's onepiece.json `cards`, or null (a first build has no yesterday: nothing is a correction)
 * @param cards  today's `cards`
 */
export function detectCorrections(prev, cards, today) {
  if (!prev) return [];
  const out = [];
  for (const code of [...new Set([...Object.keys(prev), ...Object.keys(cards)])].sort()) {
    for (const lang of [...new Set([...Object.keys(prev[code] ?? {}), ...Object.keys(cards[code] ?? {})])].sort()) {
      const a = prev[code]?.[lang] ?? [], b = cards[code]?.[lang] ?? [];
      for (let v = 0; v < Math.max(a.length, b.length); v++) {
        if (a[v]?.[0] === b[v]?.[0]) continue;
        out.push({ day: today, code, lang, v, from: short(a[v]), to: short(b[v]) });
      }
    }
  }
  return out;
}

/** Today's file: the earlier ledger (if readable, and not older than the retention) plus today's entries, once each. */
export function nextCorrections(previous, entries, today, updated) {
  const old = previous?.version === CORRECTIONS_VERSION && Array.isArray(previous.entries) ? previous.entries : [];
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const key = (e) => `${e.day}|${e.code}|${e.lang}|${e.v}`;
  const seen = new Set();
  const all = [...old.filter((e) => days(e.day, today) <= KEEP_CORRECTION_DAYS), ...entries].filter((e) => !seen.has(key(e)) && seen.add(key(e)));
  all.sort((x, y) => x.day.localeCompare(y.day) || x.code.localeCompare(y.code) || x.lang.localeCompare(y.lang) || x.v - y.v);
  return { version: CORRECTIONS_VERSION, updated, columns: { entries: '{day, code, lang, v: version index, from, to: [idProduct, trend, avg30] or null}' }, entries: all };
}
