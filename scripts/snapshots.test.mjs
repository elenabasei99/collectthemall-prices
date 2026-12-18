import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coherence, GROUPS, verifyDir } from './datasets.mjs';
import { KEEP, rollback, rotate, rotationPlan, shouldRotate } from './snapshots.mjs';

const good = (day, id) => ({ updated: `${day}T02:00:00+0100`, buildId: id, allPartsUpdated: true, parts: { a: { ok: true } }, datasets: { g: { coherent: true } } });
const partial = (day, id) => ({ ...good(day, id), allPartsUpdated: false, parts: { a: { ok: false } }, datasets: { g: { coherent: false } } });
const at = (sha, meta) => ({ sha, meta });

test('only a good build is demoted, and only when the new day is another one or the new build is not good', () => {
  assert.equal(shouldRotate(good('2026-12-17', 'a'), good('2026-12-17', 'b')), false); // same day, replaced by a good one: nothing to keep
  assert.equal(shouldRotate(good('2026-12-17', 'a'), good('2026-12-18', 'b')), true);
  assert.equal(shouldRotate(good('2026-12-17', 'a'), partial('2026-12-17', 'b')), true); // a partial build must not take the last good one with it
  assert.equal(shouldRotate(partial('2026-12-17', 'a'), good('2026-12-18', 'b')), false); // a partial build is never kept
  assert.equal(shouldRotate(null, good('2026-12-18', 'b')), false);
});

test('rotation shifts down, keeps KEEP, and keeps a build once even when data is its restored copy', () => {
  const plan = rotationPlan({ current: at('d', good('2026-12-17', 'D')), snaps: [at('c', good('2026-12-16', 'C')), at('b', good('2026-12-15', 'B')), at('a', good('2026-12-14', 'A'))], after: good('2026-12-18', 'E') });
  assert.deepEqual(plan, [{ to: 'snapshot-1', sha: 'd' }, { to: 'snapshot-2', sha: 'c' }, { to: 'snapshot-3', sha: 'b' }]);
  const restored = rotationPlan({ current: at('x', { ...good('2026-12-16', 'C'), restored: { of: 'C' } }), snaps: [at('d', good('2026-12-17', 'D')), at('c', good('2026-12-16', 'C')), at('b', good('2026-12-15', 'B'))], after: good('2026-12-18', 'E') });
  assert.deepEqual(restored, [{ to: 'snapshot-1', sha: 'x' }, { to: 'snapshot-2', sha: 'd' }, { to: 'snapshot-3', sha: 'b' }]);
  assert.equal(KEEP, 3);
});

// a real (local) remote and a data/ folder written the way the build writes it: every paired file stamped with the run's id
test('publishing, snapshots, failed builds and rollback on a local remote', async () => {
  const root = mkdtempSync(join(tmpdir(), 'snap-'));
  const remote = join(root, 'remote.git'), work = join(root, 'work');
  const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  mkdirSync(work); git(root, 'init', '-q', '--bare', remote); git(work, 'init', '-q'); git(work, 'remote', 'add', 'origin', remote);
  git(work, 'config', 'user.email', 't@example.com'); git(work, 'config', 'user.name', 't');
  const inWork = async (fn) => { const cwd = process.cwd(); process.chdir(work); try { return await fn(); } finally { process.chdir(cwd); } };
  const all = Object.values(GROUPS).flat();

  /** What the workflow does: build into data/, verify, rotate, replace `data` by one parentless commit. `keep`: files left as yesterday's (their id). */
  const publish = async (day, id, { keep = {}, tamper } = {}) => {
    mkdirSync(join(work, 'data', 'pokemon'), { recursive: true });
    for (const f of all) writeFileSync(join(work, 'data', f), JSON.stringify({ updated: day, buildId: keep[f] ?? id, rows: [f] }));
    const datasets = await coherence(join(work, 'data'));
    const kept = Object.keys(keep).length > 0;
    writeFileSync(join(work, 'data', 'meta.json'), JSON.stringify({ format: 2, buildId: id, updated: `${day}T02:00:00+0100`, published: `${day}T09:00:00Z`, allPartsUpdated: !kept, parts: { a: { ok: !kept } }, datasets, ...(tamper ?? {}) }));
    const problems = await verifyDir(join(work, 'data'), { minimums: false });
    if (problems.length) return problems;
    await inWork(() => rotate({ remote: 'origin' }));
    const env = { ...process.env, GIT_INDEX_FILE: join(root, 'idx') };
    execFileSync('git', ['add', 'data'], { cwd: work, env });
    const tree = execFileSync('git', ['write-tree'], { cwd: work, env, encoding: 'utf8' }).trim();
    const commit = execFileSync('git', ['commit-tree', tree, '-m', id], { cwd: work, env, encoding: 'utf8' }).trim();
    git(work, 'push', '-q', '-f', 'origin', `${commit}:refs/heads/data`);
    return [];
  };
  const meta = (branch) => JSON.parse(git(root, '--git-dir', remote, 'show', `${branch}:data/meta.json`));
  const ids = () => ['snapshot-1', 'snapshot-2', 'snapshot-3'].map((b) => { try { return meta(b).buildId; } catch { return null; } });
  const branches = () => git(root, '--git-dir', remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n').sort();

  await publish('2026-12-14', 'B14'); await publish('2026-12-15', 'B15'); await publish('2026-12-15', 'B15b'); // a second good run of the 15th replaces, keeps nothing
  assert.deepEqual(ids(), ['B14', null, null]); assert.equal(meta('data').buildId, 'B15b');

  // partial builds (the evidence part failed, its file is yesterday's): published, but never kept, and they cannot push the last good build out
  await publish('2026-12-16', 'P16', { keep: { 'pokemon/pokemon-evidence.json': 'B15b' } });
  assert.deepEqual(ids(), ['B15b', 'B14', null]); // the good build was kept before the partial one replaced it
  await publish('2026-12-16', 'P16b', { keep: { 'pokemon/pokemon-evidence.json': 'B15b' } });
  assert.deepEqual(ids(), ['B15b', 'B14', null]); // a partial build replacing a partial one keeps nothing
  assert.equal(meta('data').datasets.pokemon.coherent, false); // and says so: the app does not verify Pokémon from it
  await publish('2026-12-17', 'B17'); assert.deepEqual(ids(), ['B15b', 'B14', null]);

  // a build that claims every part updated but has a file of another build is not published: data and snapshots stay as they were
  await publish('2026-12-18', 'B18');
  const wrong = { ...Object.fromEntries(all.map((f) => [f, 'B18'])), 'onepiece.json': 'OLD' };
  const refused2 = await publish('2026-12-19', 'B19', { keep: wrong, tamper: { allPartsUpdated: true, parts: { a: { ok: true } } } });
  assert.ok(refused2.some((p) => /not all of this build/.test(p)), refused2.join('; '));
  assert.equal(meta('data').buildId, 'B18'); assert.deepEqual(ids(), ['B17', 'B15b', 'B14']);

  // bounded: more days never create a fourth snapshot, and the oldest good ones are the ones that fall off
  await publish('2026-12-19', 'B19'); await publish('2026-12-20', 'B20');
  assert.deepEqual(branches(), ['data', 'snapshot-1', 'snapshot-2', 'snapshot-3']);
  assert.deepEqual(ids(), ['B19', 'B18', 'B17']);

  // rollback: a complete coherent dataset comes back as a new commit that says it was restored; source day and publication time stay the snapshot's
  await inWork(async () => { await assert.rejects(() => rollback(4, { minimums: false }), /1 to 3/); await rollback(2, { minimums: false, now: new Date('2026-12-21T08:00:00Z') }); });
  const back = meta('data');
  assert.equal(back.buildId, 'B18'); assert.equal(back.updated, '2026-12-18T02:00:00+0100'); assert.equal(back.published, '2026-12-18T09:00:00Z');
  assert.deepEqual(back.restored, { at: '2026-12-21T08:00:00.000Z', of: 'B18', snapshot: 2, published: '2026-12-18T09:00:00Z' });
  for (const f of all) assert.equal(JSON.parse(git(root, '--git-dir', remote, 'show', `data:data/${f}`)).buildId, 'B18'); // every file of that one build
  assert.deepEqual(ids(), ['B19', 'B18', 'B17']); // nothing moved
  await publish('2026-12-21', 'B21'); // the next day: B18 is kept once (its restored copy stands for it), nothing is lost
  assert.deepEqual(ids(), ['B18', 'B19', 'B17']);

  // a snapshot that is not a complete dataset is not restored
  const bad = join(root, 'bad'); mkdirSync(join(bad, 'data'), { recursive: true }); writeFileSync(join(bad, 'data', 'meta.json'), JSON.stringify(good('2026-12-10', 'BAD')));
  git(bad, 'init', '-q'); git(bad, 'config', 'user.email', 't@example.com'); git(bad, 'config', 'user.name', 't'); git(bad, 'add', '.'); git(bad, 'commit', '-q', '-m', 'bad');
  git(bad, 'push', '-q', '-f', remote, 'HEAD:refs/heads/snapshot-3');
  const kept = meta('data').buildId;
  await inWork(() => assert.rejects(() => rollback(3, { minimums: false }), /not a complete coherent dataset/));
  assert.equal(meta('data').buildId, kept);
});
