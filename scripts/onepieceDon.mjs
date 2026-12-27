// One Piece DON!! cards, from Cardmarket's own product list (Phase 3H-2). Cardmarket sells them as singles with no card
// code ("DON!! (OP01)", "Don!! (Luffy)": two spellings, 268 and 342 of the 610 on 2026-12-27), so the card index skips
// them (it needs a code); this file lists them apart. Nothing is guessed:
//   * identity is the Cardmarket `idProduct` and nothing else: identical names are different products and stay separate;
//   * the language is the class of the product's expansion (see expansionClass.mjs), never turned into en/ja: "asia" and
//     "non-english" stay what they are (not proven to be any language), an expansion with no boxes is "unknown";
//   * a product with no price keeps its row (prices null); a product Cardmarket stops listing keeps its row with `listed` 0
//     and no price, so a card saved from it keeps its identity;
//   * no picture is paired: `pins` (scripts/donPins.json) is empty and only a person's pin could ever fill it.
import { classifyExpansion } from './expansionClass.mjs';
import { expansionLabels } from './cardmarketExtras.mjs';

export const DON = /^don!!/i;
/** Real files hold 610 listed, 589 priced (2026-12-27); below these a source file is broken, not quiet. */
export const FLOOR = { listed: 400, priced: 300 };
/** A day may add or drop a few; losing more than a tenth of yesterday's is a broken file. */
export const KEEP_SHARE = 0.9;
export const COLUMNS = ['idProduct', 'name', 'class', 'idExpansion', 'trend', 'avg30', 'low', 'avg7', 'avg1', 'listed'];

const hasPrice = (prices) => prices[0] != null || prices[1] != null; // the app prices from the trend, then the 30-day average
const usable = (row) => hasPrice(row.slice(4));

/** Rows of today's DON!! products plus yesterday's that Cardmarket no longer lists; `report` for the build log and meta. */
export function buildDon(singles, nonsingles, guide, priceRow, previous = null) {
  const price = new Map(guide.map((g) => [g.idProduct, g]));
  const boxes = new Map();
  for (const p of nonsingles) boxes.set(p.idExpansion, [...(boxes.get(p.idExpansion) ?? []), p.name]);
  const classOf = (exp) => (boxes.has(exp) ? classifyExpansion(boxes.get(exp)) : 'unknown');
  const labels = expansionLabels(nonsingles);
  const today = singles.filter((p) => DON.test(p.name ?? ''));
  const seen = new Set();
  const rows = [];
  for (const p of today) {
    if (seen.has(p.idProduct)) continue;
    seen.add(p.idProduct);
    rows.push([p.idProduct, p.name, classOf(p.idExpansion), p.idExpansion, ...priceRow(price.get(p.idProduct)), 1]);
  }
  const listed = rows.length;
  let carried = 0;
  for (const r of previous?.products ?? []) {
    if (seen.has(r[0])) continue;
    seen.add(r[0]);
    rows.push([r[0], r[1], r[2], r[3], null, null, null, null, null, 0]);
    carried++;
  }
  rows.sort((a, b) => a[0] - b[0]);
  const expansions = {};
  // an expansion whose boxes are gone from today's list (a delisted product's) keeps the label and class it had
  for (const r of rows) {
    const was = previous?.expansions?.[r[3]];
    expansions[r[3]] ??= { l: labels[r[3]] ?? was?.l ?? null, c: boxes.has(r[3]) ? classOf(r[3]) : was?.c ?? classOf(r[3]) };
  }
  const byClass = {};
  for (const r of rows) byClass[r[2]] = (byClass[r[2]] ?? 0) + 1;
  const priced = rows.filter(usable).length;
  const report = {
    listed, priced, carried, products: rows.length,
    noGuideRow: today.filter((p) => !price.has(p.idProduct)).length, // Cardmarket has no price row for it at all
    noUsablePrice: today.filter((p) => price.has(p.idProduct) && !hasPrice(priceRow(price.get(p.idProduct)))).length, // a row with no trend and no average
    expansions: Object.keys(expansions).length, unknownClass: Object.values(expansions).filter((e) => e.c === 'unknown').length, byClass,
  };
  return { rows, expansions, report };
}

/** Throws when today's file is not fit to replace yesterday's: under the floor, or much smaller than yesterday's. */
export function checkDon(report, previous = null) {
  if (report.listed < FLOOR.listed) throw new Error(`only ${report.listed} DON!! products listed (a real file has over ${FLOOR.listed})`);
  if (report.priced < FLOOR.priced) throw new Error(`only ${report.priced} DON!! products priced (a real file has over ${FLOOR.priced})`);
  if (previous?.products?.length) {
    const was = previous.products.filter((r) => r[9] !== 0);
    const wasPriced = previous.products.filter(usable).length;
    if (report.listed < was.length * KEEP_SHARE) throw new Error(`${report.listed} DON!! products listed, yesterday ${was.length}`);
    if (report.priced < wasPriced * KEEP_SHARE) throw new Error(`${report.priced} DON!! products priced, yesterday ${wasPriced}`);
  }
}

/** Artwork pins are made by a person only: every key must be a listed product and every pin an object. Empty is the normal state. */
export function checkPins(pins, rows) {
  const ids = new Set(rows.map((r) => String(r[0])));
  for (const [id, pin] of Object.entries(pins ?? {})) {
    if (!ids.has(id)) throw new Error(`pin for product ${id}, which is not a DON!! product`);
    if (!pin || typeof pin !== 'object' || Array.isArray(pin)) throw new Error(`pin for product ${id} is not an object`);
  }
  return pins ?? {};
}
