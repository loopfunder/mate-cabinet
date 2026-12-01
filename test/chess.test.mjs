import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFen, legalMoves, inCheck, moveName, play, toFen, proveMate, canonicalKey } from '../src/engine.js';

const perft = (pos, depth) => depth === 1
  ? legalMoves(pos).length
  : legalMoves(pos).reduce((total, move) => total + perft(play(pos, move), depth - 1), 0);

for (const [name, fen, counts] of [
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', [20, 400, 8902, 197281]],
  ['Kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['Position 3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['Position 4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['Position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
]) {
  test(`published perft counts for ${name}`, () => {
    const pos = parseFen(fen);
    assert.deepEqual(counts.map((_, i) => perft(pos, i + 1)), counts);
  });
}

const names = (pos) => legalMoves(pos).map(moveName);
test('en passant can evade a pawn check but cannot uncover an attack on the capturing king', () => {
  const evasion = parseFen('7k/8/8/3pP3/4K3/8/8/8 w - d6 0 2');
  assert.equal(inCheck(evasion), true);
  assert.ok(names(evasion).includes('e5d6'));
  assert.ok(!names(parseFen('7k/8/8/r4pPK/8/8/8/8 w - f6 0 2')).includes('g5f6'));
  assert.ok(!names(parseFen('4r2k/8/8/3pP3/8/8/8/4K3 w - d6 0 2')).includes('e5d6'));
});

test('castling tests king start, transit and destination, and revokes rights on rook capture', () => {
  const free = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.ok(names(free).includes('e1g1'));
  assert.ok(names(free).includes('e1c1'));
  for (const row of ['k3r3', 'k4r2', 'k5r1']) {
    const attacked = parseFen(`${row}/8/8/8/8/8/8/4K2R w K - 0 1`);
    assert.ok(!names(attacked).includes('e1g1'), row);
  }
  const capture = legalMoves(free).find((m) => moveName(m) === 'a1a8');
  assert.equal(toFen(play(free, capture)), 'R3k2r/8/8/8/8/8/8/4K2R b Kk - 0 1');
  const castle = legalMoves(free).find((m) => moveName(m) === 'e1g1');
  assert.equal(toFen(play(free, castle)), 'r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1');
  assert.equal(toFen(free), 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
});

test('all four promotions are generated on advances and captures and a king cannot be captured', () => {
  const pos = parseFen('k6r/6P1/8/8/8/8/8/K7 w - - 0 1');
  assert.deepEqual(names(pos).filter((s) => s.startsWith('g7')).sort(),
    ['g7g8b', 'g7g8n', 'g7g8q', 'g7g8r', 'g7h8b', 'g7h8n', 'g7h8q', 'g7h8r']);
  assert.ok(!names(parseFen('k7/8/8/8/8/8/8/R6K w - - 0 1')).includes('a1a8'));
});

test('only positions without castling rights are mirrored, and only actionable en passant distinguishes a position', () => {
  const key = (fen) => canonicalKey(parseFen(fen));
  assert.equal(key('7k/8/8/3pP3/8/8/8/K7 w - d6 0 2'), key('k7/8/8/3Pp3/8/8/8/7K w - e6 0 9'));
  assert.notEqual(key('7k/8/8/3pP3/8/8/8/K7 w - d6 0 2'), key('7k/8/8/3pP3/8/8/8/K7 w - - 0 2'));
  assert.equal(key('4r2k/8/8/3pP3/8/8/8/4K3 w - d6 0 2'), key('4r2k/8/8/3pP3/8/8/8/4K3 w - - 41 50'));
  assert.notEqual(key('7k/8/8/8/8/8/8/R3K2R w K - 0 1'), key('7k/8/8/8/8/8/8/R3K2R w Q - 0 1'));
});

test('mate search distinguishes mate from stalemate and fails closed after the work budget', () => {
  const pos = parseFen('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1');
  const result = proveMate(pos, 2);
  assert.equal(result.reason, 'shorter');
  assert.ok(!result.keys.includes('f7e6'), 'a stalemate is not a winning key');
  assert.equal(proveMate(pos, 2, { maxWork: 1 }).reason, 'budget');
  assert.equal(proveMate(parseFen('7k/8/8/8/8/8/8/K7 w - - 0 1'), 2).reason, 'none');
});

test('Black can capture en passant after White doubles and the right expires after one move', () => {
  const start = parseFen('7k/8/8/8/3p4/8/4P3/K7 w - - 0 1');
  const playNamed = (pos, name) => {
    const candidate = legalMoves(pos).find((move) => moveName(move) === name);
    assert.ok(candidate, name);
    return play(pos, candidate);
  };
  const afterPush = playNamed(start, 'e2e4');
  assert.equal(toFen(afterPush), '7k/8/8/8/3pP3/8/8/K7 b - e3 0 1');
  assert.equal(toFen(playNamed(afterPush, 'd4e3')), '7k/8/8/8/8/4p3/8/K7 w - - 0 2');
  assert.equal(playNamed(afterPush, 'h8h7').ep, -1);
});

test('the king cannot step onto a square attacked by a pinned enemy knight', () => {
  const pinned = parseFen('4k3/4n3/8/8/5K2/8/8/4R3 w - - 0 1');
  assert.ok(!names(pinned).includes('f4f5'));
});
