// Independent square-by-square geometry and numerical minimax. No production
// move generation, attack, state-transition or mate-search helpers in the oracle.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { checkStudy } from '../tools/desk-check/study.mjs';
import { parseFen, legalMoves, moveName } from '../src/engine.js';

const onBoard = (p) => p >= 0 && p < 64;
const file = (sq) => sq % 8;
const rank = (sq) => Math.floor(sq / 8);
const square = (sq) => 'abcdefgh'[file(sq)] + (rank(sq) + 1);
const upper = (p) => p.toUpperCase();
const isWhite = (p) => p !== '.' && p === upper(p);
const own = (p, white) => p !== '.' && isWhite(p) === white;

function layout(fen) {
  const [rows, side, rights, target] = fen.split(' ');
  const board = rows.split('/').reverse().join('').replace(/[1-8]/g, (n) => '.'.repeat(Number(n))).split('');
  return { board, white: side === 'w', rights, ep: target === '-' ? -1 : 'abcdefgh'.indexOf(target[0]) + (Number(target[1]) - 1) * 8 };
}

function boardFen(board) {
  const ranks = [];
  for (let i = 56; i >= 0; i -= 8) {
    ranks.push(board.slice(i, i + 8).join('').replace(/\.+/g, (run) => String(run.length)));
  }
  return ranks.join('/') + ' w - - 0 1';
}

// Test one source/destination pair by coordinate deltas, then inspect
// intervening squares only for a slider. Pawn pushes are handled separately.
function attacks(board, from, to) {
  if (from === to) return false;
  const p = board[from];
  const dx = file(to) - file(from), dy = rank(to) - rank(from);
  const x = Math.abs(dx), y = Math.abs(dy);
  switch (upper(p)) {
    case 'P': return x === 1 && dy === (isWhite(p) ? 1 : -1);
    case 'K': return Math.max(x, y) === 1;
    case 'N': return x * y === 2;
    case 'B': if (x !== y) return false; break;
    case 'R': if (x !== 0 && y !== 0) return false; break;
    case 'Q': if (x !== y && x !== 0 && y !== 0) return false; break;
    default: return false;
  }
  const step = Math.sign(dx) + 8 * Math.sign(dy);
  for (let sq = from + step; sq !== to; sq += step) if (board[sq] !== '.') return false;
  return true;
}

function checked(board, white) {
  const king = board.indexOf(white ? 'K' : 'k');
  return board.some((p, from) => own(p, !white) && attacks(board, from, king));
}

function referenceMoves({ board, white, rights, ep }) {
  const out = [];
  const step = white ? 8 : -8;
  for (let from = 0; from < 64; from++) {
    const piece = board[from];
    if (!own(piece, white)) continue;
    const type = upper(piece);
    for (let to = 0; to < 64; to++) {
      const target = board[to];
      if (own(target, white) || upper(target) === 'K') continue;
      let valid = attacks(board, from, to);
      let captured = to, rook = -1, rookTo = -1, nextEp = -1;
      if (type === 'P') {
        if (valid && target === '.') {
          valid = to === ep && board[to - step] === (white ? 'p' : 'P');
          captured = to - step;
        } else if (!valid && target === '.') {
          valid = to === from + step;
          if (rank(from) === (white ? 1 : 6) && to === from + 2 * step && board[from + step] === '.') {
            valid = true;
            nextEp = from + step;
          }
        }
      } else if (type === 'K' && from === (white ? 4 : 60) && rank(from) === rank(to) && Math.abs(to - from) === 2) {
        const short = to > from;
        const flag = short ? 'K' : 'Q';
        rook = (short ? 7 : 0) + (white ? 0 : 56);
        rookTo = (short ? 1 : -1) + from;
        if (rights.includes(white ? flag : flag.toLowerCase()) && board[rook] === (white ? 'R' : 'r') &&
            board[rookTo] === '.' && target === '.' && (short || board[rook + 1] === '.') && !checked(board, white)) {
          const transit = board.slice();
          transit[from] = '.';
          transit[rookTo] = piece;
          valid = !checked(transit, white);
        }
      }
      if (!valid) continue;
      const promote = type === 'P' && rank(to) === (white ? 7 : 0);
      for (const promotion of promote ? ['q', 'r', 'b', 'n'] : ['']) {
        const next = board.slice();
        next[from] = '.';
        next[captured] = '.';
        next[to] = promote ? (white ? upper(promotion) : promotion) : piece;
        if (rook >= 0) {
          next[rookTo] = next[rook];
          next[rook] = '.';
        }
        if (checked(next, white)) continue;
        let nextRights = rights;
        if (type === 'K') nextRights = nextRights.replace(white ? /[KQ]/g : /[kq]/g, '');
        for (const [sq, flag] of [[0, 'Q'], [7, 'K'], [56, 'q'], [63, 'k']]) {
          if (sq === from || sq === to) nextRights = nextRights.replace(flag, '');
        }
        out.push({ board: next, white: !white, rights: nextRights, ep: nextEp, name: square(from) + square(to) + promotion });
      }
    }
  }
  return out;
}

function reference(fen, depth) {
  const origin = layout(fen), memo = new Map();
  function distance(pos, remaining) {
    if (remaining < 0 || (!remaining && (pos.white || !checked(pos.board, false)))) return Infinity;
    const record = `${pos.board.join('')} ${pos.white} ${pos.rights} ${pos.ep} ${remaining}`;
    if (memo.has(record)) return memo.get(record);
    const moves = referenceMoves(pos);
    let result = Infinity;
    if (!moves.length) result = !pos.white && checked(pos.board, false) ? 0 : Infinity;
    else if (remaining) {
      for (const next of moves) {
        const value = 1 + distance(next, remaining - 1);
        result = pos.white ? Math.min(result, value) : Math.max(result === Infinity ? 0 : result, value);
        if (!pos.white && value === Infinity) break;
        if (pos.white && result === 1) break;
      }
    }
    memo.set(record, result);
    return result;
  }
  const root = referenceMoves(origin);
  const outcomes = root.map((pos) => ({ name: pos.name, distance: 1 + distance(pos, 2 * depth - 2) }));
  const best = Math.min(...outcomes.map((o) => o.distance));
  const keys = outcomes.filter((o) => o.distance === best && Number.isFinite(best)).map((o) => o.name).sort();
  return { moves: root.map((state) => state.name).sort(), keys, shortest: (best + 1) / 2 };
}

function compare(study) {
  const expected = reference(study.fen, study.mate_in);
  const actual = checkStudy(JSON.stringify(study), {
    expectedId: study.id, spec: { mate_in: study.mate_in, max_pieces: 8 },
  });
  const where = study.fen;
  assert.deepEqual(legalMoves(parseFen(study.fen)).map(moveName).sort(), expected.moves, where);
  if (expected.shortest === Infinity) {
    assert.match(actual.errors[0] ?? '', /does not force/i, where);
    return 'none';
  }
  if (expected.shortest < study.mate_in) {
    assert.match(actual.errors[0] ?? '', /shorter mate/, where);
    return 'shorter';
  }
  if (expected.keys.length !== 1) {
    assert.match(actual.errors[0] ?? '', /multiple keys/, JSON.stringify(expected) + ' ' + where);
    return 'multiple';
  }
  assert.equal(actual.ok, true, `${where}: ${actual.errors}`);
  assert.equal(actual.stats.key, expected.keys[0], where);
  return 'unique';
}

test('numerical minimax agrees with the check on 360 deterministic sparse cases', () => {
  let state = 720670;
  const pick = (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** 32 * n);
  };
  const outcomes = new Set(), seen = new Set();
  for (let attempt = 0; attempt < 3000 && seen.size < 360; attempt++) {
    const board = Array(64).fill('.');
    const bk = pick(2) ? pick(8) : 56 + pick(8);
    board[bk] = 'k';
    const near = board.map((_, sq) => sq).filter((sq) => {
      const d = Math.max(Math.abs(file(sq) - file(bk)), Math.abs(rank(sq) - rank(bk)));
      return d >= 2 && d <= 3;
    });
    board[near[pick(near.length)]] = 'K';
    const material = ['Q', 'R', 'QP', 'Rp', 'RB', 'N', 'P', 'Qp', 'Rr', 'NP'][pick(10)];
    for (const p of material) {
      const available = board.map((piece, sq) => piece === '.' && (upper(p) !== 'P' || (onBoard(sq + 8) && onBoard(sq - 8))) ? sq : -1)
        .filter((sq) => sq >= 0);
      board[available[pick(available.length)]] = p;
    }
    if (checked(board, false)) continue;
    const fen = boardFen(board);
    if (seen.has(fen)) continue;
    const mate_in = seen.size % 12 === 0 ? 3 : 2;
    seen.add(fen);
    outcomes.add(compare({ id: 'c004', title: 'Generated study', fen, mate_in }));
  }
  assert.equal(seen.size, 360);
  assert.deepEqual([...outcomes].sort(), ['multiple', 'none', 'shorter', 'unique']);
});

test('independent moves and minimax cover seeds, castling, en passant and underpromotion inputs', () => {
  for (const id of ['c001', 'c002', 'c003']) {
    const study = JSON.parse(readFileSync(new URL(`../studies/${id}.json`, import.meta.url), 'utf8'));
    assert.equal(compare(study), 'unique', id);
  }
  for (const fen of [
    'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1',
    '7k/8/8/3pP3/4K3/8/8/8 w - d6 0 2',
    '7k/8/8/r4pPK/8/8/8/8 w - f6 0 2',
    'k6r/6P1/8/8/8/8/8/K7 w - - 0 1',
  ]) compare({ id: 'c004', title: 'Rule cross-check', fen, mate_in: 2 });
});
