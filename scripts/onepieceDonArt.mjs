// Candidate pictures for DON!! products (Phase 3H-5): which TCGplayer DON!! cards each Cardmarket product may be.
// Display only: nothing that prices, identifies or counts a card reads the file this makes. Rules: the release and/or
// subject words must agree as written below; never price, product order, or a character name alone. A product with no
// rule gets no picture. TCGplayer's pictures are English prints, so for other markets they are references.

/** true: the published file says `off` and the app shows no DON!! picture (the switch if permission is refused). */
export const OFF = false;
/** A real day matches about 520 products to about 220 cards (2026-12-28); below these a source is broken, not quiet. */
export const FLOOR = { products: 300, cards: 150 };

const words = (s) => ` ${String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** TCGplayer's DON!! cards with a picture, out of the whole One Piece catalogue. An ordinary card has a `Number`. */
export function donCards(groups) {
  const out = [];
  for (const g of groups) for (const p of g.products ?? []) {
    const ext = (p.extendedData ?? []).map((e) => e.name);
    if (!ext.length || ext.includes('Number') || !/don!!/i.test(p.name) || !p.imageCount) continue;
    const all = [...p.name.matchAll(/\(([^()]*)\)|\[([^\]]*)\]/g)].map((m) => m[1] ?? m[2]);
    // in the promo group "(Gold)" is a colour of its own, not the gold version of another card
    const gold = g.abbreviation !== 'OP-PR' && all.some((l) => l.toLowerCase() === 'gold');
    out.push({ id: p.productId, name: p.name, group: g.abbreviation, gold, labels: all.filter((l) => !(gold && l.toLowerCase() === 'gold')) });
  }
  return out;
}

const GROUP = { OP14: 'OP14-EB04', OP15: 'OP15-EB04' };
const ALIAS = {
  kid: 'eustass', law: 'trafalgar law', doflamingo: 'donquixote doflamingo', 'edward newgate': 'whitebeard', nika: 'gear5 luffy',
  'jewelry bonney': 'bonney', 'nico robin': 'robin', snakeman: 'gear 4 luffy', blackbeard: 'teach', iceburg: 'iceberg',
};
// Cardmarket labels whose own words name the release as well as the subject: the words the TCGplayer name must hold
const PROMO = {
  'Luffy - Special Don!! Set': ['Luffy', 'Special DON!! Set Vol. 1'], 'Ace - Special Don!! Set': ['Ace', 'Special DON!! Set Vol. 2'],
  'Sabo - Special Don!! Set': ['Sabo', 'Special DON!! Set Vol. 3'], 'Ace DFC': ['Portgas.D.Ace', 'Devil Fruits Collection'],
  'Sabo DFC': ['Sabo', 'Devil Fruits Collection'], 'Luffy vs Crocodile - Devil Fruits Collection Vol.1': ['Luffy vs. Crocodile', 'Devil Fruits Collection Vol. 1'],
  'DF03 Corazon and Law': ['Rosinante', 'Devil Fruits Collection Vol. 3'], 'DF03 Op-Op Fruit': ['Op-Op Fruit', 'Devil Fruits Collection Vol. 3'],
  'Red Bull': ['Red Bull Don!!'], 'Red Bull - Double Don!!': ['Red Bull Double Don!!'],
  '2023 World Championship Finals': ['2023 World Championship Finals'], '2024 World Championship Finals': ['Championship 2024 World Final'],
  'Monkey D. Luffy TS01': ['Tin Pack Set Vol. 1', 'Monkey.D.Luffy'], 'Gol D. Roger TS01': ['Tin Pack Set Vol. 1', 'Gol.D.Roger'],
  'Garp and Luffy / 2nd Anniversary Tournament': ['2nd Anniversary Tournament'], '2nd English Anniversary / 4 Emperors': ['English Version 2nd Anniversary'],
  '3rd Anniversary - English': ['English Version 3rd Anniversary'], '3rd Anniversary Set Japan': ['Japanese Version 3rd Anniversary'],
  'Dodgers 2026': ['Dodgers 2026'], 'Flame-Flame Fruit Coliseum': ['Flame-Flame Fruit Coliseum'],
  'World United Luffy': ['World United', 'Luffy'], 'World United Zoro': ['World United', 'Zoro'],
  'Worlds United Nami': ['World United', 'Nami'], 'Worlds United Usopp': ['World United', 'Usopp'], 'Film RED Promotion': ['One Piece Film RED Promo'],
};
const DOUBLE_PACK = { 'sky island': 'sky island map', map: 'sky island map', 'el thor': 'enel lightning', 'magellan mr 3 galdino': 'impel down', 'ace luffy': 'luffy and ace' };
// decks whose product is the only DON!! they hold, by Cardmarket expansion
const ONLY = { 5380: 'ST-10', 5558: 'ST-10', 6501: 'OP-DD' };

/** [evidence, cards]: evidence `s` release and subject, `r` release only. */
function candidates(row, cards) {
  let label = row[1].replace(/^don!!\s*/i, '').trim();
  if (label.startsWith('(') && label.endsWith(')')) label = label.slice(1, -1).trim();
  const has = (c, ...wanted) => wanted.every((w) => words(c.name).includes(words(w)));
  const inGroup = (g, test = () => true) => cards.filter((c) => c.group === g && test(c));
  let m;
  if (PROMO[label]) return ['s', cards.filter((c) => has(c, ...PROMO[label]))];
  if ((m = /^PRB ?(02)? ?-? (.+)$/.exec(label))) {
    const group = inGroup(m[1] ? 'PRB02' : 'PRB01'), who = words(m[2]).trim();
    const named = group.filter((c) => has(c, who));
    return ['s', named.length || !ALIAS[who] ? named : group.filter((c) => has(c, ALIAS[who]))];
  }
  if ((m = /^DP01 (Corazon|Crocodile)$/.exec(label))) { // sold as "Special DON!! Card Pack DP-01"; who is on which was read by eye
    return ['s', inGroup('OP04', (c) => has(c, m[1] === 'Corazon' ? 'Color' : 'Black & White', 'Special DON!! Card Pack'))];
  }
  if ((m = /DP ?-?0?(\d+)/.exec(label))) {
    const pack = new RegExp(`Double Pack Set (Vol\\.|Volume) ${Number(m[1])}\\)`);
    const inPack = cards.filter((c) => pack.test(c.name));
    const who = words(label.replace(m[0], '')).trim();
    const wanted = DOUBLE_PACK[who] ?? who;
    const named = wanted ? inPack.filter((c) => wanted.split(' ').every((w) => words(c.name).includes(` ${w} `))) : [];
    return named.length ? ['s', named] : ['r', inPack];
  }
  if ((m = /^(OP\d\d)( Roger)?$/.exec(label))) {
    return ['r', inGroup(GROUP[m[1]] ?? m[1], (c) => !c.labels.some((l) => /Double Pack|Special DON/.test(l)) && !c.name.includes('Film RED'))];
  }
  if ((m = /^OP17 (.+)$/.exec(label))) {
    const want = { '4 Emperors': 'The Four Emperors', 'Luffy & Loki': 'Luffy and Loki', 'Rocks Pirates': 'Rocks', Luffy: null }[m[1]];
    if (want === undefined) return ['s', []];
    return ['s', inGroup('OP17', (c) => !c.name.includes('Double Pack') && c.labels.filter((l) => l !== 'Alternate Art' && l !== 'Special Foil').join() === (want ?? ''))];
  }
  if ((m = /^(OP\d\d) - (.+)$/.exec(label))) return ['s', inGroup(GROUP[m[1]] ?? m[1], (c) => has(c, m[2]))];
  if ((m = /^EB04 - (.+)$/.exec(label))) return ['s', [...inGroup('OP14-EB04'), ...inGroup('OP15-EB04')].filter((c) => has(c, m[1]))];
  if ((m = /^(Boa|Heroines|Nami|Robin|Uta) EB03$/.exec(label))) {
    const who = { Boa: 'Boa Hancock', Robin: 'Nico Robin', Heroines: 'Heroines Special Set' }[m[1]] ?? m[1];
    return ['s', inGroup('EB03', (c) => has(c, who))];
  }
  // EB-05's two labels against its four cards, told apart by eye: the café group is the "Alternate Art", the cover the plain one
  if (label === 'EB05 - Maid Cafe') return ['s', inGroup('EB05', (c) => c.labels.join() === 'Alternate Art')];
  if (label === 'EB05 - Heroines Edition Vol.2') return ['s', inGroup('EB05', (c) => !c.labels.length)];
  if (ONLY[row[3]] && /^don!!( \(demo deck\))?$/i.test(row[1])) return ['r', inGroup(ONLY[row[3]])];
  return ['r', []];
}

/**
 * The file's two tables: `cards` { TCGplayer id: [words on the card's name, release, gold 0/1] } (only cards some product
 * may be) and `products` { Cardmarket idProduct: [[TCGplayer ids, normal before gold], evidence] }.
 */
export function matchDonArt(rows, groups) {
  const all = donCards(groups);
  const cards = {}, products = {};
  for (const row of rows) {
    const [evidence, found] = candidates(row, all);
    if (!found.length) continue;
    const list = [...found].sort((a, b) => Number(a.gold) - Number(b.gold) || a.id - b.id);
    products[row[0]] = [list.map((c) => c.id), evidence];
    for (const c of list) cards[c.id] = [c.labels.join(', '), c.group, c.gold ? 1 : 0];
  }
  return { cards, products };
}

/** Throws when today's match is not fit to replace yesterday's file. */
export function checkDonArt({ cards, products }) {
  const n = Object.keys(products).length, c = Object.keys(cards).length;
  if (n < FLOOR.products || c < FLOOR.cards) throw new Error(`only ${n} DON!! products matched to ${c} pictures (a real day has over ${FLOOR.products} and ${FLOOR.cards})`);
}
