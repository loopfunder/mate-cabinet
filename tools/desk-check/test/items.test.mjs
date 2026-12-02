import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { loadProject, isProtected, matchSlot } from '../lib/common.mjs';
import { checkStudy, loadSpec, parseStudyData } from '../study.mjs';
import { fileURLToPath } from 'node:url';
import { buildItems } from '../../make-items.mjs';
import * as generator from '../make-items.mjs';

const root = new URL('../../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const ids = Array.from({ length: 36 }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);
test('all 36 base items match the generator, slot policy and tier schedule', () => {
  const project = loadProject(new URL('desk/project.json', root));
  assert.equal(project.slug, 'mate-cabinet');
  for (const path of ['tools/desk-check/study.mjs', 'studies/index.json', 'desk/items/c004.json']) {
    assert.ok(isProtected(project, path));
  }
  const files = readdirSync(new URL('desk/items/', root)).sort();
  const expansion = buildItems(files.length - ids.length);
  assert.deepEqual(files, [...ids, ...expansion.map(item => item.item_id)].map(id => id + '.json'));
  for (const item of expansion) assert.deepEqual(JSON.parse(read('desk/items/' + item.item_id + '.json')), item);
  assert.deepEqual(generator.buildAllItems().map((item) => item.item_id), ids);
  for (const [i, item] of generator.buildAllItems().entries()) {
    const tier = i < 3 ? i : i >= 33 ? i - 33 : Math.floor((i - 3) / 10);
    assert.deepEqual(item, JSON.parse(read(`desk/items/${ids[i]}.json`)));
    assert.equal(item.points, [1, 3, 6][tier]);
    assert.equal(item.spec.mate_in, [2, 2, 3][tier]);
    assert.equal(item.spec.max_pieces, [4, 6, 8][tier]);
    assert.deepEqual(item.spec.quality, {
      min_pieces: [3, 5, 6][tier], min_replies: [2, 3, 3][tier], min_answers: 2, min_distance: 2,
    });
    assert.equal(item.check_kind, 'auto');
    assert.equal(matchSlot(project, item.slot_path)?.itemId, item.item_id);
    assert.equal(matchSlot(project, item.slot_path)?.slot.max_bytes, 4096);
  }
  for (const bad of ['studies/c000.json', 'studies/c037.json', 'studies/C004.json', 'studies/c004.txt']) {
    assert.equal(matchSlot(project, bad), null);
  }
});

test('every brief fits the desk detail contract and has an illustrated commission', () => {
  const summaries = new Set();
  const seeds = JSON.parse(read('desk/kit.json')).seedIds;
  assert.deepEqual(seeds, ['c001','c002','c003','c034','c035','c036']);
  for (const item of generator.buildAllItems()) {
    const {summary, tier, effort, preview, needs} = item.detail;
    assert.deepEqual(Object.keys(item.detail).sort(), ['effort','needs','preview','summary','tier']);
    assert.ok(summary.length >= 20 && summary.length <= 600 && !summaries.has(summary));
    summaries.add(summary);
    assert.ok(['starter','standard','showcase'].includes(tier));
    assert.deepEqual(Object.keys(effort).sort(), ['minutes','model','why']);
    assert.ok(Number.isInteger(effort.minutes) && effort.minutes >= 1 && effort.minutes <= 600);
    assert.ok(['light','standard','heavy'].includes(effort.model));
    assert.ok(effort.why.length && effort.why.length <= 200 && !effort.why.includes('\n'));
    assert.ok(needs.length >= 1 && needs.length <= 8);
    assert.ok(needs.every(line => line.length && line.length <= 120 && !line.includes('\n')));
    const id = item.item_id;
    assert.equal(preview, seeds.includes(id) ? `thumbs/${id}.svg` : `thumbs/slot-${id}.svg`);
    assert.ok(item.brief.includes(tier) && item.acceptance.includes(tier));
    if (seeds.includes(id)) continue;
    const hint = generator.slotHints[id];
    assert.ok(hint.length >= 2 && hint.length <= item.spec.max_pieces);
    assert.ok(hint.every(man => /^[kqrbnpKQRBNP][a-h][1-8]$/.test(man)));
    assert.equal(new Set(hint.map(man => man.slice(1))).size, hint.length);
  }
});

test('published teaching seeds pass their tier beside all five other reserved exhibits', () => {
  const seeds = JSON.parse(read('desk/kit.json')).seedIds;
  const peers = seeds.map(id => {
    const text = read(`studies/${id}.json`);
    const parsed = parseStudyData(text, {expectedId: id});
    assert.ok(parsed.ok, parsed.errors.join(' / '));
    return {id, text, key: parsed.key, name: id + '.json'};
  });
  for (const seed of peers.slice(3)) {
    const spec = loadSpec(fileURLToPath(new URL('desk/items/', root)), seed.id);
    const existing = peers.filter(peer => peer.id !== seed.id);
    const result = checkStudy(seed.text, {expectedId: seed.id, spec, existing});
    assert.equal(result.ok, true, result.errors.join(' / '));
  }
});

test('desk vocabulary uses the expected fields, labels and plain text limits', () => {
  const words = JSON.parse(read('desk/words.json'));
  assert.equal(words.slug, 'mate-cabinet');
  assert.equal(words.item_one, 'study slot');
  assert.equal(words.built_one, 'study');
  assert.equal(words.whole_name, 'cabinet');
  assert.equal(words.site_label, 'Open the cabinet');
  assert.deepEqual(Object.keys(words).sort(), ['built_many', 'built_one', 'item_many', 'item_one', 'site_label', 'slug', 'summary', 'title', 'whole_name']);
  for (const [key, value] of Object.entries(words)) {
    if (key === 'summary') assert.match(value, /^[A-Za-z0-9 -]+\. [A-Za-z0-9 -]+\.$/);
    else assert.match(value, /^[A-Za-z0-9 -]+$/);
    assert.ok(value.split(/[ .]+/).every((word) => word.length <= 30));
  }
  assert.ok(words.site_label.length <= 40);
});
