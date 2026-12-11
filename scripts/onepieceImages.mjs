// Pictures OPTCG gets wrong: it gives Manga / SP / Super Alternate Art / Sleeptids… versions the picture file of the
// normal card (same bytes, own file name). Those versions take TCGplayer's picture of the same card instead
// (published daily by tcgcsv.com, category 68).
import { getJson, pool, squash } from './pokemonJa.mjs';

const ext = (p) => Object.fromEntries((p.extendedData ?? []).map((e) => [e.name, e.value]));
const fileOf = (url) => String(url).split('/').pop();
const hasLabel = (name) => [...String(name).matchAll(/\(([^)]+)\)/g)].some((m) => !/^\d+$/.test(m[1]));

/**
 * optcgSets: { setId → OPTCG cards (or null) }; groups: TCGplayer groups with their products.
 * A version is wrong when it carries a name label ("(Manga)") but shares its picture code, with no `_pN` suffix, with
 * another version of its set: that code is the normal card's. Its picture is the TCGplayer product with the same card
 * number and name, when there is exactly one.
 * Returns { "<OPTCG picture file name>": TCGplayer productId }.
 */
export function matchOnePieceImages(optcgSets, groups) {
  const products = new Map(); // "OP18-031|nicorobinmanga" → productIds
  for (const g of groups) for (const p of g.products ?? []) {
    const number = ext(p).Number;
    if (!number || !p.imageUrl) continue;
    const key = `${String(number).split('/')[0].trim()}|${squash(p.name)}`;
    products.set(key, [...new Set([...(products.get(key) ?? []), p.productId])]);
  }
  const images = {};
  for (const list of Object.values(optcgSets)) {
    if (!Array.isArray(list)) continue;
    const count = new Map();
    for (const c of list) count.set(c.card_image_id, (count.get(c.card_image_id) ?? 0) + 1);
    for (const c of list) {
      if (!c?.card_image || count.get(c.card_image_id) < 2 || /_p\d+$/i.test(c.card_image_id) || !hasLabel(c.card_name)) continue;
      const found = products.get(`${c.card_set_id}|${squash(c.card_name)}`);
      if (found?.length === 1) images[fileOf(c.card_image)] = found[0];
    }
  }
  return images;
}

/** Today's TCGplayer One Piece catalogue: every group with its products. */
export async function downloadOnePieceGroups() {
  const { results } = await getJson('https://tcgcsv.com/tcgplayer/68/groups');
  return pool(results, 6, async (g) => {
    const { results: products } = await getJson(`https://tcgcsv.com/tcgplayer/68/${g.groupId}/products`);
    return { groupId: g.groupId, products };
  });
}
