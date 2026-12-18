import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEEP, rollback, rotate, rotationPlan } from './snapshots.mjs';

test('a rerun of the same day rotates nothing; a new day shifts every snapshot down and drops the oldest', () => {
  assert.deepEqual(rotationPlan({ current: 'a', snaps: [null, null, null], before: '2026-12-17', after: '2026-12-17' }), []);
  assert.deepEqual(rotationPlan({ current: null, snaps: [null, null, null], before: null, after: '2026-12-18' }), []);
  assert.deepEqual(rotationPlan({ current: 'd', snaps: ['c', 'b', 'a'], before: '2026-12-17', after: '2026-12-18' }),
    [{ to: 'snapshot-1', sha: 'd' }, { to: 'snapshot-2', sha: 'c' }, { to: 'snapshot-3', sha: 'b' }]);
  // after a rollback `data` is a snapshot again: that day is not stored twice
  assert.deepEqual(rotationPlan({ current: 'c', snaps: ['d', 'c', 'b'], before: '2026-12-17', after: '2026-12-18' }),
    [{ to: 'snapshot-1', sha: 'c' }, { to: 'snapshot-2', sha: 'd' }, { to: 'snapshot-3', sha: 'b' }]);
  assert.equal(KEEP, 3);
});

// a real (local) remote: the data branch is replaced each "day", the last KEEP days stay, a rollback puts one back
test('rotate keeps a bounded number of days on the remote and rollback restores one', () => {
  const root = mkdtempSync(join(tmpdir(), 'snap-'));
  const remote = join(root, 'remote.git'), work = join(root, 'work');
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  mkdirSync(work); git(root, 'init', '-q', '--bare', remote); git(work, 'init', '-q'); git(work, 'remote', 'add', 'origin', remote);
  git(work, 'config', 'user.email', 't@example.com'); git(work, 'config', 'user.name', 't');
  const inWork = (fn) => { const cwd = process.cwd(); process.chdir(work); try { return fn(); } finally { process.chdir(cwd); } };
  const publish = (day, mark) => { // what the workflow does: build into data/, rotate, replace `data` by one parentless commit
    mkdirSync(join(work, 'data'), { recursive: true });
    writeFileSync(join(work, 'data', 'meta.json'), JSON.stringify({ updated: `${day}T02:00:00+0100`, mark }));
    inWork(() => rotate({ remote: 'origin' }));
    const env = { ...process.env, GIT_INDEX_FILE: join(root, 'idx') };
    execFileSync('git', ['add', 'data'], { cwd: work, env });
    const tree = execFileSync('git', ['write-tree'], { cwd: work, env, encoding: 'utf8' }).trim();
    const commit = execFileSync('git', ['commit-tree', tree, '-m', day], { cwd: work, env, encoding: 'utf8' }).trim();
    git(work, 'push', '-q', '-f', 'origin', `${commit}:refs/heads/data`);
  };
  const mark = (branch) => JSON.parse(git(root, '--git-dir', remote, 'show', `${branch}:data/meta.json`)).mark;
  const branches = () => git(root, '--git-dir', remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').sort();

  publish('2026-12-14', 'd14'); publish('2026-12-15', 'd15'); publish('2026-12-15', 'd15b'); // a second run of the 15th replaces, keeps nothing
  assert.deepEqual(branches(), ['data', 'snapshot-1']);
  assert.equal(mark('snapshot-1'), 'd14'); assert.equal(mark('data'), 'd15b');
  publish('2026-12-16', 'd16'); publish('2026-12-17', 'd17'); publish('2026-12-18', 'd18'); publish('2026-12-19', 'd19');
  assert.deepEqual(branches(), ['data', 'snapshot-1', 'snapshot-2', 'snapshot-3']); // bounded: no snapshot-4
  assert.deepEqual(['snapshot-1', 'snapshot-2', 'snapshot-3'].map(mark), ['d18', 'd17', 'd16']);
  // rollback: data becomes the chosen day again; an out-of-range snapshot is refused
  inWork(() => { assert.throws(() => rollback(4), /1 to 3/); rollback(2); });
  assert.equal(mark('data'), 'd17'); assert.equal(mark('snapshot-1'), 'd18');
});
