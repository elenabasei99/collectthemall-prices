// Hand checks of Japanese Cardmarket products, apart from the daily build: nothing here writes japanesePins.json or data/.
//   node scripts/pins.mjs page <out.html>      the page of the valuable unproven prices to check by hand
//   node scripts/pins.mjs preview <picks.txt>  every mapping and price that would move if those picks were pinned
// Picks are lines "<TCGplayer id> = <Cardmarket idProduct, or null for none of them>", as the page copies them.
// --from <dir> reads saved inputs (dl.json, singles.json, nonsingles.json, guide.json) instead of downloading them;
// TCGDEX_DIR reuses a TCGdex clone.
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildJapanese, cardFacts, cardKey, cmKey, downloadJapanese, matchExpansions, nameKey, parseCard, REVERSE } from './pokemonJa.mjs';
import { checkJapanese } from './cardmarketMatch.mjs';
import { cloneTcgdex, priceCards, readDataFolder } from './tcgdexPrices.mjs';

const CM = 'https://downloads.s3.cardmarket.com/productCatalog';

export const parsePicks = (text) => Object.fromEntries([...text.matchAll(/^\s*(\d+)\s*=\s*(\d+|null)\s*$/gm)].map((m) => [m[1], [m[2] === 'null' ? null : Number(m[2]), 'checked by hand']]));

/** Same-name listings of one set, with the Cardmarket products they may be: its expansion's of that name, in Cardmarket's order. */
export function nameGroups(groups, singles, nonsingles) {
  const parsed = groups.map((g) => ({ ...g, cards: (g.products ?? []).map(parseCard).filter(Boolean) }));
  const exps = matchExpansions(parsed, singles, nonsingles);
  const byListing = new Map();
  for (const g of parsed) {
    const exp = exps.get(g.groupId)?.exp;
    const found = new Map();
    for (const c of g.cards) {
      const name = nameKey(cardKey(c.name, c.moves));
      const x = found.get(name) ?? found.set(name, { set: g.name, name: c.name, listings: [], products: singles.filter((p) => p.idExpansion === exp && nameKey(cmKey(p.name)) === name).sort((a, b) => a.idProduct - b.idProduct) }).get(name);
      x.listings.push(c);
      byListing.set(c.productId, x);
    }
  }
  return byListing;
}

/** Picks that fit: a listing we know, and a product among its group's (or none). A product used twice is refused by the build's own check. */
export function fitPicks(picks, byListing) {
  const pins = {}, rejected = [];
  for (const [id, pick] of Object.entries(picks)) {
    const g = byListing.get(Number(id));
    if (!g) rejected.push(`${id}: not a listing`);
    else if (pick[0] != null && !g.products.some((p) => p.idProduct === pick[0])) rejected.push(`${id} = ${pick[0]}: not a product of ${g.name}, ${g.set}`);
    else pins[id] = pick;
  }
  return { pins, rejected };
}

const steady = (t, m) => (t != null && m != null && (t < m / 3 || t > m * 3) ? m : t ?? m);
/** A listing's [product, value] as the app reads it: Cardmarket's row, else TCGplayer's estimate. */
const listingPrice = (r) => (r?.[8] ? [r[8][0], steady(r[8][1], r[8][2])] : [null, r?.[9] ?? null]);
const cardPrice = (x) => (x ? [x[0], steady(x[1], x[2]) ?? x[3] ?? null] : [null, null]);

/** Every listing and TCGdex card whose product or value differs between two builds. */
export function pinEffects(before, after) {
  const differs = (a, b) => a[0] !== b[0] || a[1] !== b[1];
  const old = new Map(before.ja.cards.map((r) => [r[0], r]));
  const listings = after.ja.cards.flatMap((r) => {
    const was = listingPrice(old.get(r[0])), now = listingPrice(r);
    return differs(was, now) ? [{ id: r[0], was, now }] : [];
  });
  const cards = [...new Set([...Object.keys(before.asia), ...Object.keys(after.asia)])].flatMap((id) => {
    const was = cardPrice(before.asia[id]), now = cardPrice(after.asia[id]);
    return differs(was, now) ? [{ id, was, now }] : [];
  });
  return { listings, cards };
}

async function inputs(from) {
  const read = async (name) => JSON.parse(await readFile(join(from, `${name}.json`), 'utf8'));
  const get = async (path) => {
    const res = await fetch(`${CM}/${path}`, { headers: { 'User-Agent': 'collectthemall-prices (personal collection app)' }, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.json();
  };
  const [dl, singles, nonsingles, guide] = from
    ? await Promise.all(['dl', 'singles', 'nonsingles', 'guide'].map(read))
    : await Promise.all([downloadJapanese(), get('productList/products_singles_6.json'), get('productList/products_nonsingles_6.json'), get('priceGuide/price_guide_6.json')]);
  const own = async (name) => JSON.parse(await readFile(new URL(`./${name}`, import.meta.url), 'utf8'));
  const dir = cloneTcgdex(process.env.TCGDEX_DIR ?? join(tmpdir(), 'tcgdex-cards-database')).asia;
  return {
    dl, singles: singles.products, nonsingles: nonsingles.products, guide: guide.priceGuides,
    species: (await own('species.json')).species, fixes: (await own('productFixes.json')).fixes, pins: (await own('japanesePins.json')).pins,
    facts: new Map((await readDataFolder(dir, cardFacts)).map((c) => [c.id, c])), list: await readDataFolder(dir),
  };
}

/** The Japanese listings and TCGdex's Asian prices, as build.mjs makes them, with these pins. */
function build(i, pins) {
  const ja = buildJapanese({ ...i.dl, species: i.species, facts: i.facts, pins, cm: { singles: i.singles, nonsingles: i.nonsingles, guide: i.guide } });
  const { products } = checkJapanese(i.list, ja.cards, i.singles, i.species);
  return { ja, asia: priceCards(i.list.map((c) => ({ ...c, product: i.fixes[c.id]?.[0] ?? products.get(c.id) })), i.guide) };
}

function preview(i, picks) {
  const byListing = nameGroups(i.dl.groups, i.singles, i.nonsingles);
  const { pins, rejected } = fitPicks(picks, byListing);
  const before = build(i, i.pins), after = build(i, { ...i.pins, ...pins });
  const { listings, cards } = pinEffects(before, after);
  const product = new Map(i.singles.map((p) => [p.idProduct, p.name]));
  const names = new Map([...i.dl.tcgdexZhTw, ...i.dl.tcgdexJa].map((c) => [c.id, c.name]));
  const rows = new Map(before.ja.cards.map((r) => [r[0], r])), next = new Map(after.ja.cards.map((r) => [r[0], r]));
  const show = ([id, v]) => `${id ? `${id} ${product.get(id) ?? ''}` : 'no Cardmarket product'}, ${v == null ? 'no price' : `${v} €`}`;
  const touched = new Set([...Object.keys(pins).map(Number), ...listings.map((x) => x.id)].map((id) => byListing.get(id)));
  const out = [`# Preview of ${Object.keys(pins).length} hand picks (nothing written)`, ''];
  if (rejected.length) out.push('## Refused', ...rejected.map((r) => `- ${r}`), '');
  if (after.ja.report.badPins) out.push(`Refused by the build (one product for two cards): ${after.ja.report.badPins.join(', ')}`, '');
  const lost = listings.filter((x) => x.was[0] && !x.now[0]);
  out.push(`${listings.length} listings and ${cards.length} TCGdex cards move; ${lost.length} listings lose their Cardmarket product.`, '');
  for (const g of touched) {
    out.push(`## ${g.name}, ${g.set}`);
    for (const c of g.listings) {
      if (!rows.has(c.productId)) continue;
      const was = listingPrice(rows.get(c.productId)), now = listingPrice(next.get(c.productId));
      const moved = was[0] !== now[0] || was[1] !== now[1];
      out.push(`- ${c.productId} ${c.number}${c.label ? ` ${c.label}` : ''}${pins[c.productId] ? ' (picked)' : ''}: ${show(was)}${moved ? ` → ${show(now)}` : ', unchanged'}`);
    }
    out.push('');
  }
  if (cards.length) out.push('## TCGdex cards (Japanese and Traditional Chinese)', ...cards.map((x) => `- ${x.id} ${names.get(x.id) ?? ''}: ${show(x.was)} → ${show(x.now)}`), '');
  return out.join('\n');
}

/** The unproven prices over 500 €, shown with their whole same-name group: no price on the page and no pick marked. */
function page(i) {
  const byListing = nameGroups(i.dl.groups, i.singles, i.nonsingles);
  const { ja } = build(i, i.pins);
  const doubt = new Set(ja.unproven);
  const rows = new Map(ja.cards.map((r) => [r[0], r]));
  const urls = new Map(i.dl.groups.flatMap((g) => (g.products ?? []).map((p) => [p.productId, p.url])));
  const top = ja.cards.filter((r) => doubt.has(r[0]) && listingPrice(r)[1] > 500).sort((a, b) => listingPrice(b)[1] - listingPrice(a)[1]);
  const asked = new Set(top.map((r) => r[0]));
  const list = [...new Set(top.map((r) => byListing.get(r[0])))];
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const link = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
  const letter = (n) => (n < 26 ? String.fromCharCode(65 + n) : `A${String.fromCharCode(65 + n - 26)}`);
  const body = list.map((g, n) => {
    const plain = g.listings.filter((c) => rows.has(c.productId) && !REVERSE.test(c.label)).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
    return `<section data-group="${n}">
<h2>${n + 1}. ${esc(g.name)}, ${esc(g.set)}</h2>
<p>Cardmarket: ${g.products.map((p, k) => link(`https://www.cardmarket.com/it/Pokemon/Products?idProduct=${p.idProduct}&language=7`, `${letter(k)} ${p.name}`)).join(' &nbsp; ')}</p>
<table>${plain.map((c) => `<tr class="${asked.has(c.productId) ? 'asked' : ''}"><td>${asked.has(c.productId) ? 'check' : ''}</td><td>${esc(c.number || 'no number')}${c.label ? `, ${esc(c.label)}` : ''}<br><small>${esc((c.moves ?? []).join(', '))}</small></td>
<td>${link(urls.get(c.productId) ?? `https://www.tcgplayer.com/product/${c.productId}`, 'picture on TCGplayer')}</td>
<td><select data-id="${c.productId}"><option value="">not checked</option>${g.products.map((p, k) => `<option value="${p.idProduct}">${letter(k)}</option>`).join('')}<option value="null">none of them</option></select></td></tr>`).join('')}</table>
</section>`;
  }).join('\n');
  return { asked: asked.size, groups: list.length, html: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Japanese cards to check</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;background:#121418;color:#f2eadb}a{color:#e6c47e}h2{font-size:1.1rem;margin:2rem 0 .3rem}
td{padding:.25rem .8rem .25rem 0}tr:not(.asked){opacity:.6}tr.asked td:first-child{color:#e6c47e;font-weight:700}select,button,textarea{font:inherit;min-height:40px}textarea{width:100%;height:12rem}.warn{color:#ff9b8a}</style>
<h1>Japanese cards to check</h1>
<p>${asked.size} cards marked <b>check</b>, in ${list.length} groups of cards with the same name. For each: open its picture on TCGplayer, open the Cardmarket letters until you find the same artwork, and choose that letter. Choose "none of them" only if you are sure none matches; leave "not checked" if you can't tell. The faded rows are the group's other cards: fill them only if it's easy.</p>
<p>Your choices stay in this browser. When you're done (or partway), press the button at the bottom and paste the lines in the chat. Nothing changes until you've seen what they would move.</p>
${body}
<h2>Send back</h2><p><button id="make">Copy my choices</button> <span id="said"></span></p><textarea id="out" readonly aria-label="Your choices"></textarea>
<script>
const KEY = 'cta-japanese-check';
const picks = JSON.parse(localStorage.getItem(KEY) || '{}');
const selects = [...document.querySelectorAll('select')];
function warn(s) { const all = [...s.querySelectorAll('select')].map((x) => x.value).filter((v) => v && v !== 'null'); for (const x of s.querySelectorAll('select')) x.classList.toggle('warn', all.filter((v) => v === x.value).length > 1); }
for (const s of selects) { s.value = picks[s.dataset.id] || ''; s.setAttribute('aria-label', 'Cardmarket letter'); s.onchange = () => { picks[s.dataset.id] = s.value; localStorage.setItem(KEY, JSON.stringify(picks)); warn(s.closest('section')); }; }
document.querySelectorAll('section').forEach(warn);
document.getElementById('make').onclick = () => {
  const lines = selects.filter((s) => s.value).map((s) => s.dataset.id + ' = ' + s.value);
  const out = document.getElementById('out'); out.value = lines.join('\\n'); out.select();
  const twice = document.querySelectorAll('select.warn').length;
  document.getElementById('said').textContent = lines.length + ' choices' + (twice ? ', ' + twice + ' use a letter twice (in red)' : '') + (document.execCommand('copy') ? ', copied' : ', select and copy the text below');
};
</script></html>` };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, file] = process.argv.slice(2);
  const from = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : null;
  if (!['page', 'preview'].includes(command) || !file) throw new Error('usage: node scripts/pins.mjs page <out.html> | preview <picks.txt> [--from dir]');
  if (command === 'preview') console.log(preview(await inputs(from), parsePicks(await readFile(file, 'utf8'))));
  else {
    const p = page(await inputs(from));
    await writeFile(file, p.html);
    console.log(`${file}: ${p.asked} cards to check in ${p.groups} groups`);
  }
}
