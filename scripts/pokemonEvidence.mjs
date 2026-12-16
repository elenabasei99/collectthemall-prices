// Supplementary evidence for Pokémon cards TCGdex gives no print data (Phase 2C-2): which finishes TCGplayer (tcgcsv.com)
// prices for the card's product, and where else it lists the same printed number. It is evidence for the owner to confirm,
// never a printing: the printings file is untouched, these cards keep their status and nothing pins them by itself.
//
// The product is TCGdex's own card-level TCGplayer id, or the number-and-name pairing when TCGdex names none; when both
// exist and differ the card is left out and reported. One product is not proof of one print: stamped, league, prize and
// championship copies are listed apart under the same number (`others`).
import { squash } from './pokemonJa.mjs';

export const EVIDENCE_VERSION = 1;
/** The sets with owned cards and no print data (diagnostics of 2026-12-15). Add a set here when another one comes up. */
export const EVIDENCE_SETS = ['sm1', 'sm2', 'sm3.5', 'sm4', 'sm5', 'sm6', 'sm7', 'sm7.5', 'sm8', 'sm9', 'sm10', 'sm11', 'sm12', 'sm115', 'sma', 'det1', 'swsh1', 'swsh3.5', 'xy10'];
const FINISH = { Normal: 'n', Unlimited: 'n', Holofoil: 'h', 'Unlimited Holofoil': 'h', 'Reverse Holofoil': 'r' };

const printed = (p) => String((p.extendedData ?? []).find((e) => e.name === 'Number')?.value ?? '');
const baseName = (n) => n.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+[A-Za-z]*\d[\w/-]*\s*$/, '');
/** "012/149" and "Decidueye GX - 2017 (Kabu Fukase)" → "12/149|decidueyegx"; null without a set total (nothing to compare). */
export const printedKey = (number, name) => (number.includes('/') ? `${number.replace(/^0+/, '').replace(/\/0+/, '/').toLowerCase()}|${squash(baseName(name))}` : null);

/**
 * cards: TCGdex English cards [{ id, set, tp }]; statusOf(id): the printings file's status; groups: TCGplayer sets with
 * products and prices; paired: { card id → productId } by number and name. Returns { file, report }.
 */
export function buildEvidence({ cards, statusOf, groups, paired, updated, unread = 0, sets = EVIDENCE_SETS }) {
  // a set that failed to load would drop finishes and other listings, and read as evidence changed: keep yesterday's file
  if (unread) throw new Error(`${unread} TCGplayer sets not fully read`);
  const product = new Map(), lines = new Map(), byKey = new Map();
  for (const g of groups) {
    for (const p of g.prices ?? []) lines.set(p.productId, [...(lines.get(p.productId) ?? []), p.subTypeName]);
    for (const p of g.products ?? []) {
      product.set(p.productId, p);
      const k = printedKey(printed(p), p.name);
      if (k) byKey.set(k, [...(byKey.get(k) ?? []), { id: p.productId, group: g.name }]);
    }
  }
  const names = [], out = {};
  const report = { cards: 0, withOthers: 0, disagree: [], noProduct: [], noFinish: [], noNumber: [] };
  const wanted = new Set(sets);
  for (const c of [...cards].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!wanted.has(c.set)) continue;
    const status = statusOf(c.id);
    if (status !== 'n' && status !== 'f') continue; // the printings file has data for it: that is the better source
    if (c.tp && paired[c.id] && c.tp !== paired[c.id]) { report.disagree.push(c.id); continue; }
    const id = c.tp ?? paired[c.id];
    const p = product.get(id);
    if (!p) { report.noProduct.push(c.id); continue; }
    const finishes = [...new Set((lines.get(id) ?? []).map((l) => FINISH[l]).filter(Boolean))].sort().join('');
    if (!finishes) { report.noFinish.push(c.id); continue; }
    const k = printedKey(printed(p), p.name);
    if (!k) { report.noNumber.push(c.id); continue; } // other listings could not be looked for
    const others = [...new Set(byKey.get(k).filter((x) => x.id !== id).map((x) => x.group))].sort();
    out[c.id] = [id, finishes, others.map((g) => { const i = names.indexOf(g); return i >= 0 ? i : names.push(g) - 1; })];
    report.cards++;
    if (others.length) report.withOthers++;
  }
  return {
    file: { version: EVIDENCE_VERSION, updated, source: 'TCGdex card ids (MIT) and TCGplayer products and price lines via tcgcsv.com', count: report.cards, groups: names, cards: out },
    report,
  };
}
