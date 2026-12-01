import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writePlates } from '../tools/make-thumbs.mjs';

test('a slot sketch becomes an accurate exhibit and reopens without a stale exhibit', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cabinet-plates-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const id = 'c004';
  const item = { item_id: id, spec: { mate_in: 2 }, detail: { tier: 'starter', preview: 'thumbs/slot-c004.svg' } };
  const entries = [{ id, title: 'Flight & escape', fen: '3Q4/p7/8/8/8/8/8/k2K4 w - - 0 1' }];
  const read = file => readFileSync(join(dir, file), 'utf8');
  writePlates(dir, [item], []);
  const sketch = read('slot-c004.svg');
  assert.match(sketch, /STARTER/);
  assert.match(sketch, /Composition sketch/);
  writePlates(dir, [item], entries);
  const plate = read('c004.svg');
  assert.match(plate, /Flight &amp; escape/);
  assert.match(plate, /data-square="d8" data-piece="Q"/);
  assert.equal((plate.match(/data-square=/g) || []).length, 4);
  assert.equal(read('slot-c004.svg'), plate);
  assert.ok(Buffer.byteLength(plate) < 20000);
  writePlates(dir, [item], entries, {check: true});
  assert.throws(() => writePlates(dir, [item], [], {check: true}), /out of date/);
  writePlates(dir, [item], []);
  assert.equal(read('slot-c004.svg'), sketch);
  assert.ok(!existsSync(join(dir, 'c004.svg')));
});

test('a missing reserved reference leaves no open commission or stale plate', t => {
  const dir = mkdtempSync(join(tmpdir(), 'cabinet-reference-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const item = { item_id: 'c034', spec: { mate_in: 2 }, detail: { tier: 'starter', preview: 'thumbs/c034.svg' } };
  writePlates(dir, [item], [{id: 'c034', title: 'Reference', fen: '3Q4/p7/8/8/8/8/8/k2K4 w - - 0 1'}]);
  writePlates(dir, [item], []);
  assert.equal(existsSync(join(dir, 'c034.svg')), false);
  assert.equal(existsSync(join(dir, 'slot-c034.svg')), false);
});
