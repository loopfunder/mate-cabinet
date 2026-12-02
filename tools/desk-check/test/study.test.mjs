import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import * as checker from '../study.mjs';
const spec = { mate_in: 2, max_pieces: 4 };
const sample = { id: 'c004', title: 'An original study', mate_in: 2, fen: '7k/8/5K2/8/8/8/8/N7 w - - 0 1' };
const check = (input, options = {}) => {
  const text = typeof input === 'string' ? input : JSON.stringify({ ...sample, ...input });
  return checker.checkStudy(text, { expectedId: 'c004', spec, ...options });
};
const reject = (result, re) => {
  assert.equal(result.ok, false);
  assert.match(result.errors[0], re);
};

test('strict file, exact schema, title and ID rules reject malformed contributions', () => {
  for (const [data, error] of [
    ['{', /JSON/], ['[]', /JSON object/], ['{} true', /trailing characters/], [' '.repeat(4097), /4,096 bytes/],
    ['{"id":"c004","\u0069d":"c005"}', /duplicate key/], ['{"__proto__":{}}', /forbidden key/],
    ['{"title":[[[[]]]]}', /nesting/], ['{"mate_in":1e999}', /out of range/],
    [{ id: 'c000' }, /c001 to c036/], [{ id: 'c037' }, /c001 to c036/], [{ id: 'c004\n' }, /c001 to c036/],
    [{ id: 'c005' }, /must match/], [{ title: '' }, /title/], [{ title: ' hi' }, /title/],
    [{ title: ' '.repeat(3) }, /title/], [{ title: 'a'.repeat(61) }, /title/], [{ title: 'https://example.org' }, /title/],
    [{ title: '<script>' }, /title/], [{ title: 'a\u034Fb' }, /title/], [{ title: 'a\u202Eb' }, /title/], [{ title: 'a\ud800' }, /title/],
    [{ title: null }, /title/], [{ mate_in: '2' }, /mate_in/], [{ mate_in: 1 }, /mate_in/],
    [{ key: 'a1a8' }, /add no other fields/], [{ spec }, /add no other fields/],
  ]) reject(check(data), error);
  reject(check(JSON.stringify({ ...sample, title: 'Échec d’Ana – 2' })), /does not force/);
  const duplicate = check('{"[click](https://example.org)":1,"[click](https://example.org)":2}');
  reject(duplicate, /duplicate key/);
  assert.ok(!duplicate.errors[0].includes('example.org'), 'untrusted keys must stay out of the job summary');
});

test('FEN syntax and face legality rules fail closed with actionable reasons', () => {
  for (const [fen, error] of [
    [42, /fen must be a string/], ['x'.repeat(129), /128 characters/],
    ['7k/8/5K2/8/8/8/8/R7 w - -', /six fields/], ['7k/8/5K2/8/8/8/8/R7 w - - 0 1\n', /six fields/],
    ['7k/8/5K2/8/8/8/R7 w - - 0 1', /eight ranks/],
    ['7k/8/5K2/8/8/8/8/44 w - - 0 1', /single digits/],
    ['7k/8/5K2/8/8/8/8/R6 w - - 0 1', /eight squares/],
    ['7k/8/5K2/8/8/8/8/R8 w - - 0 1', /eight squares/],
    ['7k/8/5K2/8/8/8/8/X7 w - - 0 1', /piece letters/],
    ['7k/8/5K2/8/8/8/8/R7 b - - 0 1', /White to move/],
    ['7k/8/5K2/8/8/8/8/R7 x - - 0 1', /w or b/],
    ['7k/8/5K2/8/8/8/8/R7 w QK - 0 1', /KQkq order/],
    ['7k/8/5K2/8/8/8/8/R7 w K - 0 1', /home king and rook/],
    ['7k/8/5K2/8/8/8/8/R7 w - h4 0 1', /rank 3 or 6/],
    ['7k/8/5K2/8/8/8/8/R7 w - h3 0 1', /rank 6/],
    ['7k/8/5K2/8/8/8/8/R7 w - e6 0 1', /two-square black pawn move/],
    ['7k/4n3/4B3/4p3/8/8/8/K7 w - e6 0 1', /two-square black pawn move/],
    ['7k/8/8/4p3/8/8/8/K7 w - e6 1 2', /halfmove clock/],
    ['7k/8/5K2/8/8/8/8/R7 w - - 0 0', /counters/],
    ['7k/8/5K2/8/8/8/8/R7 w - - 0 1234567890', /counters/],
    ['7k/8/5K2/8/8/8/8/R7 w - - 00 1', /counters/],
    ['8/8/5K2/8/8/8/8/R7 w - - 0 1', /exactly one king/],
    ['7k/8/5K2/8/8/8/8/R6K w - - 0 1', /exactly one king/],
    ['7k/6K1/8/8/8/8/8/R7 w - - 0 1', /touch/],
    ['P6k/8/5K2/8/8/8/8/R7 w - - 0 1', /pawns on/],
    ['7k/8/5K2/8/8/8/8/7R w - - 0 1', /Black is already in check/],
    ['7k/4p3/8/4p3/8/8/8/K7 w - e6 0 2', /two-square black pawn move/],
    ['7k/8/8/3pp3/2K5/8/8/8 w - e6 0 2', /previous position leaves White in check/],
    ['7k/8/8/2n5/4K2r/2n5/8/8 w - - 0 3', /three or more/],
    ['7k/8/8/2n5/4K3/2n5/8/8 w - - 0 3', /two jumping attackers/],
    ['7k/3p4/4K3/8/8/8/8/8 w - - 0 3', /pawn on its starting rank/],
    ['7k/8/1N6/NNNNNNNN/NNNNNN1N/8/8/K7 w - - 0 2', /too many pieces/],
    ['7k/8/8/8/8/1P6/PPPPPPPP/K7 w - - 0 2', /too many.*pawns/],
    ['7k/8/8/8/8/8/PPPPPPPP/KQQ5 w - - 0 2', /promotions/],
    ['7k/8/8/8/8/2B5/PPPPPPPP/K1B5 w - - 0 2', /promotions/],
    ['7k/8/8/8/8/P7/PPPPPPPP/K7 w - - 0 2', /too many.*pawns/],
    ['7k/8/8/8/8/P7/PP1PPPPP/K7 w - - 0 2', /pawn origins/],
    ['rnbqkbnr/pppppppp/8/8/8/P7/P7/K7 w - - 0 2', /pawn origins/],
  ]) reject(check({ fen }, { spec: { mate_in: 2, max_pieces: 32 } }), error);
});

test('proof rejects a shorter mate, multiple keys, absent forced mate and exhaustion', () => {
  reject(check({ fen: '7k/6pp/8/8/8/8/6K1/2R5 w - - 0 1' }, { spec: { mate_in: 2, max_pieces: 6 } }), /shorter mate.*c1c8/);
  reject(check({ fen: '7k/8/5K2/8/8/8/8/Q7 w - - 0 1' }), /multiple keys.*[a-h][1-8][a-h][1-8].*and.*[a-h][1-8][a-h][1-8]/);
  reject(check(sample), /does not force/);
  reject(check(sample, { maxWork: 1 }), /too large to verify/);
  reject(check(sample, { spec: undefined }), /invalid item spec/);
  reject(check(sample, { spec: { ...spec, engine: 'external' } }), /exact keys/);
  reject(check(sample, { spec: { ...spec, max_pieces: 2 } }), /max_pieces/);
  reject(check(sample, { spec: { ...spec, mate_in: 4 } }), /mate_in/);
  reject(check({ mate_in: 3 }), /requires mate in 2/);
  reject(check(sample, { spec: { ...spec, max_pieces: 3 }, expectedId: 'c004' , maxWork: 1 }), /too large to verify/);
  reject(check({ fen: '7k/8/5K2/8/8/6p1/7P/R7 w - - 0 1' }), /5 pieces.*4/);
});

test('copy comparison survives renaming, clock edits, inert en passant and file reflection', () => {
  const past = { ...sample, id: 'c001', fen: '7k/8/8/4p3/8/5K2/8/R7 w - e6 0 2' };
  const key = checker.parseStudyData(JSON.stringify(past)).key;
  const options = { existing: [{ name: 'c001.json', key }] };
  reject(check({ fen: '7k/8/8/4p3/8/5K2/8/R7 w - - 12 19' }, options), /copy of studies\/c001/);
  reject(check({ fen: 'k7/8/8/3p4/8/2K5/8/7R w - d6 0 3' }, options), /copy of studies\/c001/);
});

test('the check stage and final verdict bind to the base item, even without a Git checkout', () => {
  const dir = mkdtempSync('.check-test-');
  const stage = 'study';
  const cli = (name, args) => spawnSync(process.execPath, [`tools/desk-check/${name}.mjs`, ...args], { encoding: 'utf8' });
  try {
    const existing = join(dir, 'existing'), specs = join(dir, 'items');
    mkdirSync(existing);
    mkdirSync(specs);
    const specFile = join(specs, 'c004.json'), gateFile = join(dir, 'gate.json');
    const submission = join(dir, 'submission.json'), verdict = join(dir, 'verdict.json');
    const run = (extra = []) => cli('study', ['--gate', gateFile, '--out', dir, ...extra]);
    const args = ['--existing', existing, '--specs', specs];
    const final = () => cli('final', ['--out', dir, '--stage', stage]);
    writeFileSync(gateFile, JSON.stringify({ kind: 'add', path: 'studies/c004.json', item_id: 'c004', file: 'submission.json' }));
    writeFileSync(submission, JSON.stringify(sample));
    const cannot = (r, re) => {
      assert.equal(r.status, 1, r.stdout + r.stderr);
      assert.match(r.stdout, re);
      assert.equal(JSON.parse(readFileSync(verdict, 'utf8')).accepted, false);
      assert.equal(final().status, 1);
    };
    cannot(run(), /--existing/);
    cannot(run(args), /no item spec/);
    writeFileSync(specFile, 'broken');
    cannot(run(args), /valid JSON/);
    writeFileSync(specFile, JSON.stringify({ item_id: 'c005', slot_path: 'studies/c004.json', spec }));
    cannot(run(args), /item_id/);
    writeFileSync(specFile, JSON.stringify({ item_id: 'c004', slot_path: 'studies/c005.json', spec }));
    cannot(run(args), /slot_path/);
    writeFileSync(specFile, JSON.stringify({ item_id: 'c004', slot_path: 'studies/c004.json', spec }));
    cannot(run(args), /missing its quality limits/);
    const quality = { min_replies: 2, min_answers: 2, min_pieces: 3, min_distance: 2 };
    writeFileSync(specFile, JSON.stringify({ item_id: 'c004', slot_path: 'studies/c004.json', spec: { ...spec, quality } }));
    const bytes = readFileSync(submission);
    for (const [bad, error] of [
      [Buffer.from([0xff]), /valid UTF-8/], [Buffer.concat([Buffer.from([239, 187, 191]), bytes]), /byte order mark/],
      [Buffer.from([0]), /NUL/], ['', /empty/], [' '.repeat(4097), /4,096 bytes/],
    ]) {
      writeFileSync(submission, bad);
      cannot(run(args), error);
    }
    writeFileSync(submission, bytes);
    cannot(run(args), /does not force/);
    writeFileSync(join(existing, 'c001.json'), 'malformed');
    cannot(run(args), /merged study c001.json/);
    rmSync(join(existing, 'c001.json'));
    const winning = { ...JSON.parse(readFileSync('studies/c034.json', 'utf8')), id: sample.id };
    const maximum = Buffer.from(JSON.stringify(winning).padEnd(4096, ' '));
    writeFileSync(submission, maximum);
    const accepted = run(args);
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
    assert.match(accepted.stdout, /^ACCEPTED: c004 \(mate in 2, 4 pieces, unique key\)/);
    assert.equal(JSON.parse(readFileSync(verdict, 'utf8')).stats.key, 'h8h2');
    assert.equal(final().status, 0);
    writeFileSync(join(existing, 'c001.json'), JSON.stringify({ ...winning, id: 'c001' }));
    cannot(run(args), /copy of studies\/c001/);
    rmSync(join(existing, 'c001.json'));
    writeFileSync(specFile, JSON.stringify({ item_id: 'c004', slot_path: 'studies/c004.json', spec: { ...spec, quality, max_pieces: 3 } }));
    cannot(run(args), /4 pieces.*3/);

    writeFileSync(gateFile, JSON.stringify({ kind: 'remove', path: 'studies/c004.json', item_id: 'c004' }));
    assert.match(run().stdout, /ACCEPTED: removal of studies\/c004.json/);
    assert.equal(final().status, 0);
    writeFileSync(gateFile, JSON.stringify({ kind: 'add', path: 'studies/c004.json', item_id: 'c004', file: '../other.json' }));
    cannot(run(args), /gate.json.*slot or submission/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
