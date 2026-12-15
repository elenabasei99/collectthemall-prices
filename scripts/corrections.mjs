// Pricing corrections: a day on which the Cardmarket product that prices a version of a card changed (a classification
// fixed, a version paired differently, a product that came or went) is not a market move. The ledger lists those rows with
// yesterday's and today's price, so the app can keep them out of the gains and losses it shows. Append-only for 120 days.

export const CORRECTIONS_VERSION = 1;
export const KEEP_CORRECTION_DAYS = 120;

const short = (r) => (r ? [r[0], r[1] ?? null, r[2] ?? null] : null); // idProduct, trend, avg30

/**
 * Rows whose product is not yesterday's (or that appeared or vanished): `cards[code][lang][v]` (the card code's version v),
 * and `byId["<set>|<card id>"][lang]` (a version matched on its own; entries carry `by` instead of `code`).
 * @param prev  yesterday's onepiece.json as { cards, byId }, or null (a first build has no yesterday: nothing is a correction)
 * @param cur   today's { cards, byId }
 */
export function detectCorrections(prev, cur, today) {
  if (!prev) return [];
  const out = [];
  const keys = (a, b) => [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].sort();
  for (const code of keys(prev.cards, cur.cards)) {
    for (const lang of keys(prev.cards?.[code], cur.cards?.[code])) {
      const a = prev.cards?.[code]?.[lang] ?? [], b = cur.cards?.[code]?.[lang] ?? [];
      for (let v = 0; v < Math.max(a.length, b.length); v++) {
        if (a[v]?.[0] === b[v]?.[0]) continue;
        out.push({ day: today, code, lang, v, from: short(a[v]), to: short(b[v]) });
      }
    }
  }
  for (const by of keys(prev.byId, cur.byId)) {
    for (const lang of keys(prev.byId?.[by], cur.byId?.[by])) {
      const a = prev.byId?.[by]?.[lang], b = cur.byId?.[by]?.[lang];
      if (a?.[0] !== b?.[0]) out.push({ day: today, by, lang, from: short(a), to: short(b) });
    }
  }
  return out;
}

/** Today's file: the earlier ledger (if readable, and not older than the retention) plus today's entries, once each. */
export function nextCorrections(previous, entries, today, updated) {
  const old = previous?.version === CORRECTIONS_VERSION && Array.isArray(previous.entries) ? previous.entries : [];
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const key = (e) => `${e.day}|${e.code ?? e.by}|${e.lang}|${e.v ?? ''}`;
  const seen = new Set();
  const all = [...old.filter((e) => days(e.day, today) <= KEEP_CORRECTION_DAYS), ...entries].filter((e) => !seen.has(key(e)) && seen.add(key(e)));
  all.sort((x, y) => x.day.localeCompare(y.day) || (x.code ?? x.by).localeCompare(y.code ?? y.by) || x.lang.localeCompare(y.lang) || (x.v ?? 0) - (y.v ?? 0));
  return { version: CORRECTIONS_VERSION, updated, columns: { entries: '{day, built (when the build ran; onepiece.json has it too), code|by, lang, v (with code: version index), from, to: [idProduct, trend, avg30] or null}; by is "<set id>|<card id>" for a version matched on its own' }, entries: all };
}
