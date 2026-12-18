// Bounded history of the published prices, on the free GitHub repository itself (no new service).
// The `data` branch is one commit replaced at every run. Before it is replaced, the last build of the previous Cardmarket day
// is kept as branch `snapshot-1` (older ones move to `snapshot-2`, `snapshot-3`; the oldest falls off), so at most KEEP old
// days are ever kept and a bad publication can be undone by putting one of them back as `data`.
//   node scripts/snapshots.mjs rotate          (in the Publish step, before `data` is replaced; data/ is the new build)
//   node scripts/snapshots.mjs rollback <1-3>  (the "rollback" input of the workflow: `data` becomes that snapshot again)
// Nothing here edits files: it only moves branches. The next scheduled run restores `data` as yesterday's files and builds
// from them, so a rollback holds until then (stop the schedule to hold longer).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const KEEP = 3;
export const branchOf = (n) => `snapshot-${n}`;

/**
 * What to push, given the shas now on the remote. `current` is the `data` branch as published (null: none yet), `snaps` the
 * snapshot branches (index 0 = snapshot-1, null where empty), `before`/`after` the Cardmarket day of the published data and of
 * the new build. A rerun of the same day just replaces the data, so nothing rotates; otherwise the published data moves
 * to snapshot-1 and every older one a step down, the one past KEEP dropping off.
 */
export function rotationPlan({ current, snaps, before, after }) {
  if (!current || !before || before === after) return [];
  // the new snapshot-1, then the old ones shifted; a day already kept (after a rollback `data` equals a snapshot) is not kept twice
  const chain = [...new Set([current, ...snaps].filter(Boolean))].slice(0, KEEP);
  return chain.map((sha, i) => (sha ? { to: branchOf(i + 1), sha } : null)).filter(Boolean);
}

const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const shaOf = (remote, branch) => git(['ls-remote', remote, `refs/heads/${branch}`]).split(/\s+/)[0] || null;

/** The Cardmarket day of the data in a commit, or null when it can't be read. */
function updatedAt(sha) {
  try { return JSON.parse(git(['show', `${sha}:data/meta.json`])).updated?.slice(0, 10) ?? null; } catch { return null; }
}

export function rotate({ remote = 'origin', metaPath = 'data/meta.json' } = {}) {
  const current = shaOf(remote, 'data');
  if (!current) return [];
  const snaps = Array.from({ length: KEEP }, (_, i) => shaOf(remote, branchOf(i + 1)));
  for (const sha of [current, ...snaps]) if (sha) git(['fetch', '-q', '--depth=1', remote, sha]); // the objects must be here to be pushed
  const after = JSON.parse(readFileSync(metaPath, 'utf8')).updated?.slice(0, 10) ?? null;
  const plan = rotationPlan({ current, snaps, before: updatedAt(current), after });
  // the oldest first, so a failure half-way never overwrites a snapshot that has not moved yet
  for (const { to, sha } of [...plan].reverse()) git(['push', '-q', '-f', remote, `${sha}:refs/heads/${to}`]);
  return plan;
}

export function rollback(n, { remote = 'origin' } = {}) {
  if (!Number.isInteger(n) || n < 1 || n > KEEP) throw new Error(`rollback: a snapshot from 1 to ${KEEP}`);
  const sha = shaOf(remote, branchOf(n));
  if (!sha) throw new Error(`rollback: ${branchOf(n)} does not exist`);
  git(['fetch', '-q', '--depth=1', remote, sha]);
  if (!updatedAt(sha)) throw new Error(`rollback: ${branchOf(n)} holds no readable meta.json: not restored`);
  git(['push', '-q', '-f', remote, `${sha}:refs/heads/data`]);
  return sha;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === 'rotate') console.log('Snapshots:', JSON.stringify(rotate().map((x) => x.to)));
    else if (cmd === 'rollback') console.log(`data is now ${rollback(Number(arg))}`);
    else throw new Error('usage: snapshots.mjs rotate | rollback <1-3>');
  } catch (err) { console.error(err.message); process.exit(1); }
}
