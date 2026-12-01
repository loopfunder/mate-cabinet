import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStrictJson } from '../tools/desk-check/lib/strict-json.mjs';
import { checkStudy, parseStudyData } from '../tools/desk-check/study.mjs';

const seeds = ['c001', 'c002', 'c003'].map(id =>
  JSON.parse(readFileSync(new URL('../studies/' + id + '.json', import.meta.url))));
const text = (fields = {}) => JSON.stringify({ ...seeds[0], ...fields });
const parse = (fields) => parseStudyData(text(fields));
const expectOk = result => assert.equal(result.ok, true, result.errors.join(' '));
const expectError = (result, pattern) => {
  assert.equal(result.ok, false);
  assert.match(result.errors[0], pattern);
};

test('numeric representations must denote the exact target, including at 64 characters', () => {
  for (const target of [2, 3]) {
    const exact = target + '.' + '0'.repeat(62);
    const readNumber = token => parseStudyData(text().replace('"mate_in":2', '"mate_in":' + token));
    for (const token of [String(target), exact, target + '0e-1', '0.00' + target + 'e+3']) {
      const parsed = readNumber(token);
      expectOk(parsed);
      assert.equal(parsed.study.mate_in, target);
    }
    expectError(readNumber(exact + '0'), /JSON/);
    // Adjacent decimal values at the maximum precision must receive distinct judgements.
    expectError(readNumber(exact.slice(0, -1) + '1'), /number|mate_in/);
    expectError(readNumber((target - 1) + '.' + '9'.repeat(62)), /number|mate_in/);
  }
});

test('an en passant predecessor must admit the same pawn-origin accounting as a submitted board', () => {
  const fields = ' w - c6 0 2';
  for (const [home, allowed] of [['pp6', false], ['p7', true], ['1p6', true]]) {
    const board = '7k/' + home + '/1p6/2p5/8/8/8/4K3';
    expectOk(parse({ fen: board + ' w - - 0 2' }));
    const parsed = parse({ fen: board + fields });
    if (allowed) expectOk(parsed);
    else expectError(parsed, /pawn origins/);
  }
});

test('study identifiers and every required field are checked independently', () => {
  for (const id of ['c001', 'c036']) expectOk(parse({ id }));
  for (const id of ['c000', 'c037', null, 'C001']) expectError(parse({ id }), /id/);
  expectError(parseStudyData(text(), { expectedId: 'c002' }), /match/);
  for (const field of Object.keys(seeds[0])) expectError(parse({ [field]: undefined }), new RegExp(field));
});

test('UTF-8 byte and Unicode title limits apply independently', () => {
  const title = '𐐀'.repeat(60);
  for (const value of ['7', '𐐀', 'Á', "A & ! ' ’ ( ) , ? - – —", title]) expectOk(parse({ title: value }));
  for (const value of [title + 'A', '–', ' A', 'A ', 'A\tB', 'A\uFE0F', 'A\u200B', 'A\u00A0B']) {
    expectError(parse({ title: value }), /title/);
  }
  const source = text({ title });
  for (const bytes of [4095, 4096, 4097]) {
    const result = parseStudyData(source + ' '.repeat(bytes - Buffer.byteLength(source)));
    if (bytes <= 4096) expectOk(result);
    else expectError(result, /4,096 bytes/);
  }
});

test('strict JSON depth, whitespace, keys, and finite-number boundaries', () => {
  const read = source => parseStrictJson(source, { maxDepth: 3 });
  assert.deepEqual(read(' \r\n\t{"a":[{}]}  '), { a: [{}] });
  assert.throws(() => read('{"a":[[{}]]}'), /nesting/);
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    assert.throws(() => read(JSON.stringify({ [key]: 0 })), /forbidden key/);
  }
  assert.throws(() => read('{"id":2,"\\u0069d":3}'), /duplicate key/);
  assert.equal(read('1e308'), 1e308);
  assert.throws(() => read('1e309'), /out of range/);
  assert.throws(() => read('[]\u00A0'), /trailing characters/);
});

test('orthodox board limits admit ordinary positions including at every castling-right subset', () => {
  const home = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  for (let mask = 0; mask < 16; mask++) {
    const rights = [...'KQkq'].filter((_, i) => (mask & (1 << i)) !== 0).join('') || '-';
    const result = parse({ fen: home + ' w ' + rights + ' - 999999999 999999999' });
    expectOk(result);
    assert.equal(result.pieces, 32);
  }
  for (const clock of ['1000000000 1', '0 1000000000', '01 1', '0 01', '-1 1', '0 0']) {
    expectError(parse({ fen: home + ' w - - ' + clock }), /counters/);
  }
  // Each extra bishop of the same square colour costs a promoted pawn.
  expectOk(parse({ fen: '6k1/8/8/8/8/2B5/PPPPPPP1/K1B5 w - - 0 2' }));
  expectError(parse({ fen: '6k1/8/8/8/8/2B5/PPPPPPPP/K1B5 w - - 0 2' }), /promotions/);
  for (const [pawn, target] of [['p7', 'a6'], ['7p', 'h6']]) {
    expectOk(parse({ fen: '5k2/8/8/' + pawn + '/8/8/8/3K4 w - ' + target + ' 0 2' }));
  }
  expectOk(parse({ fen: '7k/8/8/8/4K2r/8/5n2/8 w - - 0 2' })); // rook and knight double check
});

test('the proof accepts each seed at its exact piece and work limit', () => {
  for (const study of seeds) {
    const input = JSON.stringify(study);
    const { pieces } = parseStudyData(input);
    const spec = { mate_in: study.mate_in, max_pieces: pieces };
    const options = { expectedId: study.id, spec };
    const checked = checkStudy(input, options);
    expectOk(checked);
    expectOk(checkStudy(input, { ...options, maxWork: checked.stats.work }));
    expectError(checkStudy(input, { ...options, maxWork: checked.stats.work - 1 }), /too large to verify/);
    expectError(checkStudy(input, { ...options, spec: { ...spec, max_pieces: pieces - 1 } }), /pieces/);
  }
});

test('an eight-piece mate in three fits the last open slot at both size limits', () => {
  const { spec } = JSON.parse(readFileSync(new URL('../desk/items/c033.json', import.meta.url)));
  const source = text({
    id: 'c033', title: 'Last file', mate_in: 3, fen: '8/8/7b/8/3PQK1k/R3p3/2p5/8 w - - 0 1',
  }).padEnd(4096, ' ');
  const result = checkStudy(source, { expectedId: 'c033', spec });
  expectOk(result);
  assert.equal(result.stats.pieces, spec.max_pieces);
  assert.equal(result.stats.mate_in, spec.mate_in);
});

test('each merged seed keeps its copy identity under file reflection and metadata changes', () => {
  for (const study of seeds) {
    const original = parseStudyData(JSON.stringify(study));
    const [ranks] = study.fen.split(' ');
    const mirror = ranks.split('/').map(rank => [...rank].reverse().join('')).join('/');
    const entry = { name: study.id + '.json', key: original.key };
    const submission = text({ id: 'c033', title: 'Reflection', mate_in: study.mate_in, fen: mirror + ' w - - 0 999999999' });
    expectError(checkStudy(submission, {
      expectedId: 'c033', spec: { mate_in: study.mate_in, max_pieces: 8 }, existing: [entry],
    }), /copy/);
  }
});

test('a double check must be consistent with a single legal black move', () => {
  // A bishop moving off the e-file gives check and uncovers the e8 rook.
  expectOk(parse({ fen: '4r2k/8/8/5b2/4K3/8/8/8 w - - 0 2' }));
  // En passant can uncover two lines without either checking slider moving.
  expectOk(parse({ fen: '2r4k/8/8/4b3/8/2Kp4/8/8 w - - 0 2' }));
  // A promotion capture from b2 opens the rank and gives knight check.
  expectOk(parse({ fen: '7k/8/8/8/8/8/r1K5/n7 w - - 0 2' }));
  for (const placement of [
    '7k/8/8/8/r3K2r/8/8/8',    // sliders on opposite rays
    '7k/8/8/4r3/4K3/5b2/8/8',  // neither adjacent attack could be uncovered
  ]) expectError(parse({ fen: placement + ' w - - 0 2' }), /double check/);
});
