import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { loadProject, isProtected, matchSlot } from '../lib/common.mjs';
import * as generator from '../make-items.mjs';
import { checkStudy, loadExistingKeys, loadSpec, parseStudyData } from '../study.mjs';
import { canonicalKey } from '../../../src/engine.js';

const root = new URL('../../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const ids = Array.from({ length: 33 }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);
test('all 33 base items match the generator, slot policy and tier schedule', () => {
  const project = loadProject(new URL('desk/project.json', root));
  assert.equal(project.slug, 'mate-cabinet');
  for (const path of ['tools/desk-check/study.mjs', 'studies/index.json', 'desk/items/c004.json']) {
    assert.ok(isProtected(project, path));
  }
  assert.deepEqual(readdirSync(new URL('desk/items/', root)).sort(), ids.map((id) => `${id}.json`));
  assert.deepEqual(generator.buildAllItems().map((item) => item.item_id), ids);
  for (const [i, item] of generator.buildAllItems().entries()) {
    const tier = i < 3 ? i : Math.floor((i - 3) / 10);
    assert.deepEqual(item, JSON.parse(read(`desk/items/${ids[i]}.json`)));
    assert.equal(item.points, [10, 20, 30][tier]);
    assert.deepEqual(item.spec, [{ mate_in: 2, max_pieces: 4 }, { mate_in: 2, max_pieces: 6 }, { mate_in: 3, max_pieces: 8 }][tier]);
    assert.equal(item.check_kind, 'auto');
    assert.equal(matchSlot(project, item.slot_path)?.itemId, item.item_id);
    assert.equal(matchSlot(project, item.slot_path)?.slot.max_bytes, 4096);
  }
  for (const bad of ['studies/c000.json', 'studies/c034.json', 'studies/C004.json', 'studies/c004.txt']) {
    assert.equal(matchSlot(project, bad), null);
  }
});

test('the three seed studies pass against their own limits and other accepted positions', () => {
  const seen = new Set();
  for (const id of ids.slice(0, 3)) {
    const text = read(`studies/${id}.json`);
    const parsed = parseStudyData(text, { expectedId: id });
    assert.equal(parsed.ok, true, parsed.errors.join(' / '));
    const canonical = canonicalKey(parsed.position);
    assert.ok(!seen.has(canonical), id);
    seen.add(canonical);
    const spec = loadSpec(new URL('desk/items/', root).pathname, id);
    const existing = loadExistingKeys(new URL('studies/', root).pathname, { skipName: `${id}.json` });
    const result = checkStudy(text, { expectedId: id, spec, existing });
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
