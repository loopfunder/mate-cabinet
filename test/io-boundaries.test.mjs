import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { readRegularBytes } from '../tools/desk-check/lib/common.mjs';
import { loadExistingKeys } from '../tools/desk-check/study.mjs';
import { parseNameStatusZ } from '../tools/desk-check/gate.mjs';

function workspace(t) {
  const dir = mkdtempSync('.io-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('bounded reader honors exact size, empty data and regular file type', (t) => {
  const dir = workspace(t), file = join(dir, 'file');
  writeFileSync(file, 'four');
  assert.equal(readRegularBytes(file, 4, 'fixture').toString(), 'four');
  assert.throws(() => readRegularBytes(file, 3, 'fixture'), /exceeds 3 bytes/);
  writeFileSync(file, '');
  assert.equal(readRegularBytes(file, 4, 'fixture').length, 0);
  const alias = join(dir, 'link');
  symlinkSync('file', alias);
  for (const path of [dir, alias]) {
    assert.throws(() => readRegularBytes(path, 4, 'fixture'), /regular file/);
  }
});

test('bounded change list leaves room for all allowed paths and refuses overflow', () => {
  const change = 'A\0' + 'p'.repeat(200) + '\0';
  assert.equal(parseNameStatusZ(change).length, 1);
  assert.throws(() => parseNameStatusZ(' '.repeat(4097)), /too large to verify/);
});

test('the study CLI returns ordinary rejection verdicts for bounded encoding, depth and file-size fixtures', (t) => {
  const dir = workspace(t);
  const file = join(dir, 'c004.json');
  function expectRejection(reason) {
    const p = spawnSync(process.execPath, ['tools/desk-check/study.mjs', file, '--out', dir], {
      encoding: 'utf8', timeout: 20_000,
    });
    assert.equal(p.error, undefined);
    assert.equal(p.signal, null);
    assert.equal(p.status, 1, p.stderr);
    assert.equal(p.stderr, '');
    const verdict = JSON.parse(readFileSync(join(dir, 'verdict.json'), 'utf8'));
    assert.equal(verdict.accepted, false);
    assert.match(verdict.reason, reason);
  }
  writeFileSync(file, '['.repeat(512) + '0' + ']'.repeat(512));
  expectRejection(/nesting deeper than 3/);
  writeFileSync(file, Buffer.from([0xe2, 0x82]));
  expectRejection(/UTF-8/);
  truncateSync(file, 8 * 1024 * 1024); // Sparse size fixture, no large test allocation.
  expectRejection(/4,096 bytes/);
});

test('existing index reads assigned slot names including c036 and fails closed on a missing directory or broken slot', (t) => {
  const dir = workspace(t);
  const seed = JSON.parse(readFileSync(new URL('../studies/c001.json', import.meta.url)));
  writeFileSync(join(dir, 'c036.json'), JSON.stringify({ ...seed, id: 'c036' }));
  writeFileSync(join(dir, 'index.json'), 'metadata');
  mkdirSync(join(dir, 'c037.json'));
  assert.deepEqual(loadExistingKeys(dir).map(({ name }) => name), ['c036.json']);
  assert.throws(() => loadExistingKeys(join(dir, 'absent')));
  symlinkSync('absent', join(dir, 'c002.json'));
  assert.throws(() => loadExistingKeys(dir), /merged study c002.json/);
});

test('duplicate lookup needs only the known slot paths, without enumerating the directory', {
  skip: !process.getuid || process.getuid() === 0,
}, (t) => {
  const dir = workspace(t);
  writeFileSync(join(dir, 'c001.json'), readFileSync(new URL('../studies/c001.json', import.meta.url)));
  chmodSync(dir, 0o300); // search and write, no permission to list entries
  try {
    assert.deepEqual(loadExistingKeys(dir).map(({ name }) => name), ['c001.json']);
  } finally {
    chmodSync(dir, 0o700);
  }
});
