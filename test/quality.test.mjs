import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boardDistance, checkStudy, historicalSpec, loadLegacy, loadSpec, parseStudyData } from '../tools/desk-check/study.mjs';
import { parseFen } from '../src/engine.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const boards = ['8/1Q6/4K3/8/8/8/7p/3k4', '8/1Q6/4K3/8/8/7p/8/3k4', '8/6Q1/3K4/8/8/p7/8/4k3'];
test('moving one man, including after reflection, costs at most one edit', () => {
  const [original, near, mirror] = boards.map(p => parseFen(p + ' w - - 0 1').board);
  assert.equal(boardDistance(original, near), 1);
  assert.equal(boardDistance(original, mirror), 1);
  assert.equal(boardDistance(near, mirror), 0);
});

for (const id of ['c004','c014','c024']) {
  test(id + ' worked study clears its limits and a sound shortcut falls short', () => {
    const spec = loadSpec('desk/items', id);
    const closed = {c004:'c034',c014:'c035',c024:'c036'}[id];
    const existing = ['c001','c002','c003','c034','c035','c036'].filter(peer => peer !== closed).map(peer => ({
      key: parseStudyData(read('studies/' + peer + '.json')).key, name: peer + '.json'
    }));
    const result = checkStudy(read('studies/' + closed + '.json'), { expectedId: closed, spec, existing });
    assert.equal(result.ok, true, result.errors[0]);
    const lazy = read('test/fixtures/quality/lazy-' + id + '.json');
    const old = { mate_in: spec.mate_in, max_pieces: spec.max_pieces };
    assert.equal(checkStudy(lazy, {spec: old}).ok, true);
    assert.match(checkStudy(lazy, {spec}).errors[0], /needs at least/);
  });
}
test('historical rules require an exact base digest and full chess proof', () => {
  const id = 'c001', text = read('studies/c001.json'), spec = loadSpec('desk/items', id);
  const legacy = loadLegacy('desk/items');
  assert.equal(checkStudy(text, {spec}).ok, false);
  assert.equal(checkStudy(text, {spec: historicalSpec(id, text, spec, legacy)}).ok, true);
  assert.equal(historicalSpec(id, text+' ', spec, legacy), spec);
});

test('aligned neighbours are rejected and multiple replies alone never establish craft', () => {
  const id = 'c034', source = read('studies/' + id + '.json');
  const spec = loadSpec('desk/items', id);
  const neighbour = JSON.parse(source);
  neighbour.fen = neighbour.fen.replace('7Q/8', '8/7Q');
  const parsed = parseStudyData(JSON.stringify(neighbour));
  assert.ok(parsed.ok);
  const outcome = checkStudy(source, { spec, existing: [{name:'c004.json', key: parsed.key}] });
  assert.match(outcome.errors[0], /distance 1 from c004.json.*at least 2.*short by 1/);
  const evidence = checkStudy(source, { spec });
  assert.ok(evidence.ok);
  assert.deepEqual(evidence.stats.variations.map(line => line.answers), [['h2d2'], ['h2b2']]);
  for (const [key,limit,reported] of [['min_pieces', 5, '4 men'],['min_replies', 3, '2 legal replies']]) {
    const changed = { ...spec, quality: { ...spec.quality, [key]: limit } };
    assert.match(checkStudy(source, {spec:changed}).errors[0], new RegExp(reported + '.*short by 1'));
  }
  const reduced = checkStudy(source, {spec, maxWork:evidence.stats.work - 1});
  assert.match(reduced.errors[0], /too large to verify/);
});

test('the archived queen study publishes the common mate after every defence', async () => {
  const { buildStudiesIndex } = await import('../tools/registry/registry-format.mjs');
  const text = read('studies/c001.json');
  const { index, skipped } = buildStudiesIndex([{ file: 'c001.json', text }],
    id => loadSpec('desk/items', id), loadLegacy('desk/items'));
  assert.deepEqual(skipped, []);
  assert.deepEqual(index.studies[0].variations, [
    {defence: 'a1a2', answers: ['d8a5']},
    {defence: 'a7a6', answers: ['d8a5']},
    {defence: 'a7a5', answers: ['d8a5']},
  ]);
});

test('a retired teaching diagram cannot be reclaimed under another title, slot or reflection', () => {
  const spec = loadSpec('desk/items', 'c005');
  for (const diagram of ['1Q6/8/8/8/3K4/k1r5/8/8', '6Q1/8/8/8/4K3/5r1k/8/8']) {
    const text = JSON.stringify({id:'c005',title:'Counterplay',mate_in:2,fen:diagram+' w - - 0 1'});
    assert.match(checkStudy(text,{expectedId:'c005',spec}).errors[0], /published teaching diagram/);
  }
});
