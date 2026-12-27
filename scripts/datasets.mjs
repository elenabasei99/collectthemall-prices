// Which published files belong together, and whether a built data/ folder is fit to publish.
//   node scripts/datasets.mjs verify [dir]    (the Publish step: a folder that fails is not published, `data` and the snapshots stay as they are)
// A "dataset" is the files the app has to read as one: links against the prices they were built for. Each carries the `buildId`
// of the run that wrote it (meta.json lists the run's id). In a partial build a part that failed keeps yesterday's file, which
// then carries yesterday's id: the group is then not coherent, the build says so in meta.json, and the app does not verify from it.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FLOOR as DON_FLOOR } from './onepieceDon.mjs';

export const GROUPS = {
  onepiece: ['onepiece.json', 'onepiece-printings.json'],
  pokemon: ['pokemon/pokemon-printings.json', 'pokemon/pokemon-printing-prices.json', 'pokemon/pokemon-evidence.json', 'pokemon/tcgdex-en.json', 'pokemon/tcgdex-asia.json'],
};

const readJson = async (dir, name) => { try { return JSON.parse(await readFile(join(dir, name), 'utf8')); } catch { return null; } };

/** Per group: each file's build id (null: missing or not stamped) and whether all are present, stamped and the same. */
export async function coherence(dir) {
  const out = {};
  for (const [group, files] of Object.entries(GROUPS)) {
    const ids = {};
    for (const f of files) ids[f] = (await readJson(dir, f))?.buildId ?? null;
    const values = Object.values(ids);
    out[group] = { coherent: values.every((v) => typeof v === 'string') && new Set(values).size === 1, ids };
  }
  return out;
}

/** A published build with every part updated and every group coherent: the only kind that is kept as a snapshot. */
/** Every part of the build did its work (the printing parts too: `allPartsUpdated` leaves those out because no price reads them). */
const allParts = (meta) => Object.values(meta?.parts ?? {}).every((p) => p.ok);

export const isGood = (meta) => !!meta && meta.allPartsUpdated !== false && allParts(meta) && (meta.datasets ? Object.values(meta.datasets).every((g) => g.coherent) : true);

// the smallest real files; the build itself refuses less, this is the last look before `data` is replaced
const MINIMUM = [['onepiece.json', 'cards', 3000], ['sealed.json', 'products', 1000], ['pokemon/tcgdex-en.json', 'cards', 15000], ['pokemon/tcgdex-asia.json', 'cards', 8000], ['pokemon/ja.json', 'cards', 20000]];

/** The problems that make a folder unfit to publish (empty list: fit). `minimums: false` for small test folders. */
export async function verifyDir(dir, { minimums = true } = {}) {
  const problems = [];
  const meta = await readJson(dir, 'meta.json');
  if (!meta) return ['meta.json is missing or unreadable'];
  if (meta.format !== 2 || typeof meta.buildId !== 'string' || !meta.updated || !meta.published) problems.push('meta.json is not of format 2 with a build id, a day and a publication time');
  if (minimums) for (const [file, key, least] of MINIMUM) {
    const json = await readJson(dir, file);
    const n = Array.isArray(json?.[key]) ? json[key].length : json?.[key] && typeof json[key] === 'object' ? Object.keys(json[key]).length : 0;
    if (n < least) problems.push(`${file}: ${n} ${key}, a real file has at least ${least}`);
  }
  const groups = await coherence(dir);
  for (const [name, g] of Object.entries(groups)) {
    // a file of another build, or one from before ids existed, is only acceptable when the build says a part kept yesterday's file
    if (!g.coherent && allParts(meta)) problems.push(`${name}: its files are not all of this build (${Object.entries(g.ids).filter(([, id]) => id !== meta.buildId).map(([f]) => f).join(', ')}) but the build reports every part updated`);
  }
  // DON!! prices (3H-2) are not in a group, so snapshots from before them still verify (rollback): checked only when the build says it wrote them
  if (meta.parts?.['One Piece DON!!']?.ok) {
    const don = await readJson(dir, 'onepiece-don.json');
    if (!don) problems.push('onepiece-don.json: the build says it was written but the file is missing');
    else {
      if (don.buildId !== meta.buildId) problems.push('onepiece-don.json: not of this build');
      if (minimums && (don.products ?? []).filter((r) => r[9] !== 0).length < DON_FLOOR.listed) problems.push(`onepiece-don.json: under ${DON_FLOOR.listed} listed products`);
    }
  }
  const said = (o) => JSON.stringify(Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, v.coherent])));
  if (meta.datasets && said(meta.datasets) !== said(groups)) problems.push('meta.json describes the files differently from what they are');
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, dir = new URL('../data/', import.meta.url).pathname] = process.argv.slice(2);
  if (cmd !== 'verify') { console.error('usage: datasets.mjs verify [dir]'); process.exit(1); }
  const problems = await verifyDir(dir);
  if (problems.length) { for (const p of problems) console.error(`not fit to publish: ${p}`); process.exit(1); }
  console.log('Fit to publish.');
}
