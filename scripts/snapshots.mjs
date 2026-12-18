// Bounded history of the published prices, on the free GitHub repository itself (no new service).
// The `data` branch is one commit replaced at every run. Before it is replaced, the published build is kept as branch `snapshot-1`
// when it was a GOOD build (every part updated, every dataset coherent: see datasets.mjs) and either the new build is of another
// Cardmarket day or is not good itself; older ones move to `snapshot-2`, `snapshot-3`, the oldest falls off. So at most KEEP builds
// are ever kept, each a complete coherent publication, and a run of partial builds cannot push the last good one out.
//   node scripts/snapshots.mjs rotate          (the Publish step, after `datasets.mjs verify`, before `data` is replaced; data/ is the new build)
//   node scripts/snapshots.mjs rollback <1-3>  (the "rollback" input of the workflow)
// Rollback checks the snapshot like a new build (verifyDir) and publishes it as a new commit whose meta.json adds
// `restored: { at, of, snapshot, published }`: `updated` stays the source data's day and `published` the original publication time,
// `restored.at` says when it was put back. The next scheduled run restores `data` as yesterday's files and builds from them, so a
// rollback holds until then (stop the schedule to hold longer).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isGood, verifyDir } from './datasets.mjs';

export const KEEP = 3;
export const branchOf = (n) => `snapshot-${n}`;
const dayOf = (m) => m?.updated?.slice(0, 10) ?? null;

/** Whether the published build `current` is demoted to a snapshot when `after` replaces it (both are meta.json contents). */
export const shouldRotate = (current, after) => !!current && isGood(current) && (dayOf(current) !== dayOf(after) || !isGood(after));

/**
 * What to push. `current` and `snaps` are `{ sha, meta }` (null where there is none; snaps[0] is snapshot-1). The published build becomes
 * snapshot-1, older ones step down; a build already kept (after a rollback `data` is a restored copy of a snapshot, same build id) is
 * not kept twice, and the one past KEEP drops off.
 */
export function rotationPlan({ current, snaps, after }) {
  if (!shouldRotate(current?.meta, after)) return [];
  const seen = new Set();
  const chain = [current, ...snaps].filter((x) => x?.sha).filter((x) => { const id = x.meta?.buildId ?? x.sha; if (seen.has(id)) return false; seen.add(id); return true; }).slice(0, KEEP);
  return chain.map((x, i) => ({ to: branchOf(i + 1), sha: x.sha }));
}

const git = (args, opts = {}) => execFileSync('git', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'], ...opts }).trim();
const shaOf = (remote, branch) => git(['ls-remote', remote, `refs/heads/${branch}`]).split(/\s+/)[0] || null;
const metaAt = (sha) => { try { return JSON.parse(git(['show', `${sha}:data/meta.json`])); } catch { return null; } };

export function rotate({ remote = 'origin', metaPath = 'data/meta.json' } = {}) {
  const sha = shaOf(remote, 'data');
  if (!sha) return [];
  const shas = [sha, ...Array.from({ length: KEEP }, (_, i) => shaOf(remote, branchOf(i + 1)))];
  for (const s of shas) if (s) git(['fetch', '-q', '--depth=1', remote, s]); // the objects must be here to be pushed
  const [current, ...snaps] = shas.map((s) => (s ? { sha: s, meta: metaAt(s) } : null));
  const plan = rotationPlan({ current, snaps, after: JSON.parse(readFileSync(metaPath, 'utf8')) });
  // the oldest first, so a failure half-way never overwrites a snapshot that has not moved yet
  for (const { to, sha: s } of [...plan].reverse()) git(['push', '-q', '-f', remote, `${s}:refs/heads/${to}`]);
  return plan;
}

export async function rollback(n, { remote = 'origin', minimums = true, now = new Date() } = {}) {
  if (!Number.isInteger(n) || n < 1 || n > KEEP) throw new Error(`rollback: a snapshot from 1 to ${KEEP}`);
  const sha = shaOf(remote, branchOf(n));
  if (!sha) throw new Error(`rollback: ${branchOf(n)} does not exist`);
  git(['fetch', '-q', '--depth=1', remote, sha]);
  const meta = metaAt(sha);
  if (!meta) throw new Error(`rollback: ${branchOf(n)} holds no readable meta.json: not restored`);
  // a complete coherent dataset or nothing: the snapshot is looked at like a new build
  const dir = mkdtempSync(join(tmpdir(), 'snapshot-'));
  execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['archive', sha, 'data'], { maxBuffer: 1 << 29 }) });
  const problems = await verifyDir(join(dir, 'data'), { minimums });
  if (problems.length) throw new Error(`rollback: ${branchOf(n)} is not a complete coherent dataset (${problems[0]}): not restored`);
  // a new commit of the same files with meta.json saying it was restored (the source day and the publication time are the original's)
  const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') };
  git(['read-tree', sha], { env });
  const blob = git(['hash-object', '-w', '--stdin'], { input: JSON.stringify({ ...meta, restored: { at: now.toISOString(), of: meta.buildId, snapshot: n, published: meta.published } }, null, 2) + '\n' });
  git(['update-index', '--add', '--cacheinfo', `100644,${blob},data/meta.json`], { env });
  const commit = git(['commit-tree', git(['write-tree'], { env }), '-m', `Restored ${branchOf(n)} (build ${meta.buildId})`], { env });
  git(['push', '-q', '-f', remote, `${commit}:refs/heads/data`]);
  return commit;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === 'rotate') console.log('Snapshots:', JSON.stringify(rotate().map((x) => x.to)));
    else if (cmd === 'rollback') console.log(`data is now ${await rollback(Number(arg))}`);
    else throw new Error('usage: snapshots.mjs rotate | rollback <1-3>');
  } catch (err) { console.error(err.message); process.exit(1); }
}
