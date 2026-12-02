import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadProject, matchSlot } from '../tools/desk-check/lib/common.mjs';
import { loadExistingKeys, loadSpec } from '../tools/desk-check/study.mjs';

test('the expansion has 200 distinct commissioned terms, with stable illustrated prefixes', t => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'cabinet-growth-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = count => spawnSync(process.execPath, ['tools/make-items.mjs', '--count', String(count), '--out', dir], { encoding: 'utf8' });
  const first = run(1);
  assert.equal(first.status, 0, first.stderr);
  const file = join(dir, 'desk/items/c100.json');
  const original = readFileSync(file, 'utf8');
  assert.equal(run(200).status, 0);
  assert.equal(readFileSync(file, 'utf8'), original);
  const project = loadProject('desk/project.json');
  const terms = new Set();
  for (let n = 100; n < 300; n++) {
    const id = 'c' + n;
    const item = JSON.parse(readFileSync(join(dir, 'desk/items', id + '.json')));
    assert.equal(item.item_id, id);
    assert.equal(matchSlot(project, item.slot_path)?.itemId, id);
    assert.deepEqual(loadSpec(join(dir, 'desk/items'), id), item.spec);
    assert.equal(item.detail.preview, 'thumbs/slot-' + id + '.svg');
    assert.ok(existsSync(join(dir, item.detail.preview)));
    terms.add(JSON.stringify(item.spec));
  }
  assert.equal(terms.size, 200);
  for (let n = 1; n <= 36; n++) {
    assert.ok(!existsSync(join(dir, 'desk/items/c' + String(n).padStart(3,'0') + '.json')));
  }
  writeFileSync(file, 'preserve');
  assert.notEqual(run(200).status, 0);
  assert.equal(readFileSync(file, 'utf8'), 'preserve');
});

test('expanded slots require their own installed base commission', () => {
  const project = loadProject('desk/project.json');
  assert.equal(matchSlot(project, 'studies/c299.json')?.itemId, 'c299');
  const empty = mkdtempSync(join(realpathSync(tmpdir()), 'cabinet-spec-'));
  try {
    assert.throws(() => loadSpec(empty, 'c299'), /no item spec/);
  } finally {
    rmSync(empty, { recursive: true });
  }
  assert.equal(matchSlot(project, 'studies/c300.json'), null);
});

test('the scan visits both ends of the expanded range and every original slot', t => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'cabinet-neighbours-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const example = JSON.parse(readFileSync('studies/c034.json'));
  for (const id of ['c001','c036','c100','c299']) {
    writeFileSync(join(dir,id+'.json'), JSON.stringify({...example, id}));
  }
  assert.deepEqual(loadExistingKeys(dir).map(entry => entry.name),
    ['c001.json','c036.json','c100.json','c299.json']);
  writeFileSync(join(dir,'c299.json'), '{}');
  assert.throws(() => loadExistingKeys(dir), /merged study c299.json/);
});

test('an expanded base file must specify a complete chess theme and the tier floors', t => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'cabinet-theme-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const original = JSON.parse(readFileSync('desk/items/c014.json'));
  const item = { ...original, item_id: 'c299', slot_path: 'studies/c299.json' };
  for (const theme of [undefined, null, {}, { material: 'BPp', lead: 'N', replies: 4 },
    { material: 'BPp', lead: 'B', replies: 2 }]) {
    writeFileSync(join(dir, 'c299.json'), JSON.stringify({ ...item, spec: { ...item.spec, theme } }));
    assert.throws(() => loadSpec(dir, 'c299'), /commission theme/);
  }
});
