// The study list credits the commit that added each file as it exists now. A
// study can be removed by the desk and later added again by someone else; the
// credit must follow the most recent addition, not the first one ever.
// The index builder also solves every study at build time and reports its
// exact mate length, number of pieces and unique key.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addedBy, authorFrom, buildStudiesIndex } from '../tools/registry/build-studies-index.mjs';

const noGit = process.env.DESK_NO_GIT === '1';
const hasGit = !noGit && spawnSync('git', ['--version']).status === 0;
const gitSkip = noGit ? 'DESK_NO_GIT=1 (no Git commands)' : !hasGit && 'Git not installed';

function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'registry-git-'));
  const repo = join(root, 'repo');
  mkdirSync(join(repo, 'studies'), { recursive: true });
  const git = (email, name, date, ...args) =>
    execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: repo,
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).toString();
  git('t@example.invalid', 't', '2026-01-01T00:00:00Z', 'init', '-q', '-b', 'main', '--template=');
  return { root, repo, git };
}

const ALICE = '11+alice@users.noreply.github.com';
const BOB = '22+bob@users.noreply.github.com';
const DESK = '363262555+loopfunder-desk[bot]@users.noreply.github.com';

test('the generated index records proof stats and attribution and reports an invalid entry', () => {
  const good = { id: 'c001', title: 'A change of flight', mate_in: 2, fen: '3Q4/p7/8/8/8/8/8/k2K4 w - - 0 1' };
  const entries = [
    { file: 'c002.json', text: '{bad json' },
    { file: 'c001.json', text: JSON.stringify(good), email: ALICE, name: 'Alice' },
  ];
  const { index, skipped } = buildStudiesIndex(entries, () => ({ mate_in: 2, max_pieces: 4 }));
  assert.deepEqual(index, {
    version: 1, generated_by: 'tools/registry/build-studies-index.mjs',
    studies: [{ ...good, author: 'alice', pieces: 4, key: 'd1c2' }],
  });
  assert.deepEqual(skipped.map(({ file }) => file), ['c002.json']);
});

test('authorFrom honours Builder: ~name only from the desk App', () => {
  assert.equal(authorFrom({ email: DESK, name: 'loopfunder-desk[bot]', message: 'c004 (#1)\n\nBuilder: ~carol' }), '~carol');
  assert.equal(authorFrom({ email: ALICE, name: 'Alice', message: 'c004 (#1)\n\nBuilder: ~carol' }), 'alice');
});

test('real git: a study removed by the desk and added again is credited to the newest adder', { skip: gitSkip }, () => {
  const { root, repo, git } = makeRepo();
  try {
    const commit = (email, name, date, msg) => (git(email, name, date, 'add', '-A'), git(email, name, date, 'commit', '-q', '-m', msg));
    writeFileSync(join(repo, 'studies', 'c004.json'), '{"id":"c004","v":1}');
    commit(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'c004 (#1)');
    assert.equal(authorFrom(addedBy('c004.json', repo)), 'alice');

    rmSync(join(repo, 'studies', 'c004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-03-01T00:00:00Z', 'Remove c004 (#2)');
    writeFileSync(join(repo, 'studies', 'c004.json'), '{"id":"c004","v":2}');
    // Credit follows history, not dates: a re-adding commit with an earlier date is still the newest addition.
    commit(BOB, 'Bob', '2026-01-15T00:00:00Z', 'c004 (#3)');
    assert.equal(authorFrom(addedBy('c004.json', repo)), 'bob');

    rmSync(join(repo, 'studies', 'c004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-04-01T00:00:00Z', 'Remove c004 (#4)');
    writeFileSync(join(repo, 'studies', 'c004.json'), '{"id":"c004","v":3}');
    commit(DESK, 'loopfunder-desk[bot]', '2026-05-01T00:00:00Z', 'c004 (#5)\n\nBuilder: ~carol');
    assert.equal(authorFrom(addedBy('c004.json', repo)), '~carol');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('real git: a study never removed keeps its only adder, and a missing file gives no author', { skip: gitSkip }, () => {
  const { root, repo, git } = makeRepo();
  try {
    writeFileSync(join(repo, 'studies', 'c004.json'), '{}');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'add', '-A');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'commit', '-q', '-m', 'c004 (#1)');
    writeFileSync(join(repo, 'studies', 'c004.json'), '{"edited":true}');
    git(BOB, 'Bob', '2026-03-01T00:00:00Z', 'commit', '-q', '-am', 'edit c004');
    assert.equal(authorFrom(addedBy('c004.json', repo)), 'alice', 'an edit is not an addition');
    assert.deepEqual(addedBy('c099.json', repo), {});
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('publication rechecks uniqueness across the complete merged cabinet', () => {
  const opening = { title: 'Endgame', mate_in: 2, fen: '3Q4/p7/8/8/8/8/8/k2K4 w - - 0 1' };
  const entries = ['c002', 'c001'].map(id => ({
    file: id + '.json', text: JSON.stringify({ id, ...opening }),
  }));
  const { index, skipped } = buildStudiesIndex(entries, () => ({ mate_in: 2, max_pieces: 4 }));
  assert.deepEqual(index.studies.map(s => s.id), ['c001']);
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].file, 'c002.json');
  assert.match(skipped[0].reason, /copy of studies\/c001\.json/);
});

test('published founding and teaching bylines follow the verified adding commit', {skip:gitSkip}, async () => {
  const { Cabinet } = await import('../src/live.js');
  const { readFileSync } = await import('node:fs');
  const { loadSpec, loadLegacy } = await import('../tools/desk-check/study.mjs');
  const items = new URL('../desk/items/',import.meta.url).pathname;
  for (const id of ['c001','c002','c003','c034','c035','c036']) {
    const file = id+'.json', text = readFileSync(new URL('../studies/'+file,import.meta.url),'utf8');
    const build = record => {
      const {index,skipped} = buildStudiesIndex([{file,text,...record}],key=>loadSpec(items,key),loadLegacy(items));
      assert.deepEqual(skipped,[]);
      const world = new Cabinet({entries:index.studies,slots:[]});
      return world.byline(index.studies[0]);
    };
    const adding = addedBy(file);
    assert.equal(build(adding),'@msanchezgrice',id);
    assert.equal(build({...adding,commit:'0'.repeat(40)}),'msanchezgrice');
    assert.equal(build({name:'sample',email:'writer@example.invalid'}),'sample');
  }
});

test('a matching desk event cannot turn the missing Git credit placeholder into a login', async () => {
  const {Cabinet} = await import('../src/live.js');
  const text = JSON.stringify({id:'c004',title:'A change of flight',mate_in:2,fen:'3Q4/p7/8/8/8/8/8/k2K4 w - - 0 1'});
  const {index,skipped} = buildStudiesIndex([{file:'c004.json',text}],()=>({mate_in:2,max_pieces:4}));
  assert.deepEqual(skipped,[]);
  const entry=index.studies[0];
  const cabinet=new Cabinet({entries:[entry],slots:[]});
  cabinet.activity({cursor:'1',live:[],events:[{item_id:entry.id,seq:1,kind:'accepted',handle:'unknown'}]});
  assert.equal(cabinet.byline(entry),'unknown');
});
