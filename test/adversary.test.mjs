import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStudy } from '../tools/desk-check/study.mjs';

// Independent retrograde tablebase for KQK and KRK. Square 0 is a8.
// Only the final comparison calls the checker. No production FEN parsing,
// move generation, check detection, proof budget or search code is reused.
const squares = Array.from({ length: 64 }, (_, i) => i);
const file = s => s % 8;
const row = s => Math.floor(s / 8);
const neighbors = squares.map(s => squares.filter(t =>
  t !== s && Math.max(Math.abs(file(s) - file(t)), Math.abs(row(s) - row(t))) === 1));
const touching = (s, t) => s === t || neighbors[s].includes(t);
const name = s => 'abcdefgh'[file(s)] + (8 - row(s));
const encode = (white, major, black) => 4096 * white + 64 * major + black;
function decode(code) {
  return [Math.floor(code / 4096), Math.floor(code / 64) % 64, code % 64];
}

// List the intervening squares for each possible unobstructed slider move.
function geometry(piece) {
  return squares.map(s => squares.map(t => {
    const dx = file(t) - file(s), dy = row(t) - row(s);
    if (s === t || (dx && dy && (piece === 'R' || Math.abs(dx) !== Math.abs(dy)))) return null;
    const step = Math.sign(dx) + 8 * Math.sign(dy);
    const between = [];
    for (let i = s + step; i !== t; i += step) between.push(i);
    return between;
  }));
}

function tablebase(piece) {
  const path = geometry(piece);
  function attacks(major, target, white) {
    const line = path[major][target];
    return line !== null && !line.includes(white);
  }
  // The defending king can always draw by legally capturing the last major
  // piece. Use a sentinel for that outcome instead of adding bare kings.
  function replies(white, major, black) {
    const result = [];
    for (const t of neighbors[black]) {
      if (touching(t, white)) continue;
      if (t === major) result.push(-1);
      else if (!attacks(major, t, white)) result.push(encode(white, major, t));
    }
    return result;
  }

  function whiteMoves(white, major, black, visit) {
    for (const t of neighbors[white]) {
      if (t !== major && !touching(t, black)) visit(t, major, name(white) + name(t));
    }
    for (let t = 0; t < 64; t++) {
      if (t === black || t === white) continue;
      const line = path[major][t];
      if (line && !line.includes(white) && !line.includes(black)) visit(white, t, name(major) + name(t));
    }
  }

  // Seed all actual checkmates with Black to move. Then alternate a union
  // of White predecessors and an intersection over all legal Black replies.
  const blackDistance = new Map(), whiteDistance = new Map();
  let frontier = [];
  for (const white of squares) for (const major of squares) for (const black of squares) {
    if (major === white || major === black || touching(white, black)) continue;
    if (attacks(major, black, white) && replies(white, major, black).length === 0) {
      const code = encode(white, major, black);
      frontier.push(code);
      blackDistance.set(code, 0);
    }
  }
  for (let distance = 1; distance <= 2; distance++) {
    const candidates = new Set();
    for (const code of frontier) {
      const [white, major, black] = decode(code);
      // A king or major-piece move is reversible on these three-man boards.
      whiteMoves(white, major, black, (w, m) => {
        if (attacks(m, black, w)) return; // Black cannot have ended its turn in check.
        const predecessor = encode(w, m, black);
        if (whiteDistance.has(predecessor)) return;
        whiteDistance.set(predecessor, distance);
        for (const b of neighbors[black]) {
          if (b !== m && !touching(w, b)) candidates.add(encode(w, m, b));
        }
      });
    }
    frontier = [];
    for (const code of candidates) {
      if (blackDistance.has(code)) continue;
      const next = replies(...decode(code));
      if (next.length && next.every(t => whiteDistance.has(t))) {
        blackDistance.set(code, distance);
        frontier.push(code);
      }
    }
  }

  return function lookup(white, major, black, target) {
    if (white === major || black === major || touching(white, black) || attacks(major, black, white)) return null;
    const shortest = [], within = [];
    whiteMoves(white, major, black, (w, m, move) => {
      const turns = 1 + (blackDistance.get(encode(w, m, black)) ?? Infinity);
      if (turns < target) shortest.push(move);
      if (turns <= target) within.push(move);
    });
    if (shortest.length) return { reason: 'shorter', keys: shortest };
    return { reason: ['none', 'unique'][within.length] ?? 'multiple', keys: within };
  };
}

function fenFor(white, major, black, piece) {
  const cells = Array(64).fill('.');
  cells[white] = 'K';
  cells[major] = piece;
  cells[black] = 'k';
  const ranks = Array.from({ length: 8 }, (_, i) =>
    cells.slice(i * 8, i * 8 + 8).join('').replace(/\.+/g, s => String(s.length)));
  return ranks.join('/') + ' w - - 0 1';
}

for (const piece of ['R', 'Q']) {
  test(`independent ${piece === 'R' ? 'rook' : 'queen'} tablebase agrees on 320 generated diagrams`, () => {
    const lookup = tablebase(piece);
    // A fixed permutation of every three-square tuple. Fill equal quotas for
    // both depths and all four verdicts so a blanket rejection cannot pass.
    const counts = new Map();
    const positions = new Set();
    for (let i = 0; i < 64 ** 3 && positions.size < 320; i++) {
      const code = (839 * i + 7151) % (64 ** 3);
      const [white, major, black] = decode(code);
      for (const target of [2, 3]) {
        const answer = lookup(white, major, black, target);
        if (!answer) continue;
        const bucket = target + answer.reason;
        if ((counts.get(bucket) ?? 0) === 40) continue;
        const fen = fenFor(white, major, black, piece);
        const id = target === 2 ? 'c004' : 'c024';
        const study = JSON.stringify({ id, title: 'Endgame', mate_in: target, fen });
        const actual = checkStudy(study, { expectedId: id, spec: { mate_in: target, max_pieces: target === 2 ? 4 : 8 } });
        assert.equal(actual.ok, answer.reason === 'unique', fen + ' ' + actual.errors.join(' '));
        if (actual.ok) assert.deepEqual([actual.stats.key], answer.keys, fen);
        else {
          const diagnostic = actual.errors[0];
          const expected = { none: /does not force/, multiple: /multiple keys/, shorter: /shorter mate/ };
          assert.match(diagnostic, expected[answer.reason], fen);
          const reportedKeys = diagnostic.match(/[a-h][1-8][a-h][1-8]/g) ?? [];
          assert.equal(reportedKeys.length, { none: 0, shorter: 1, multiple: 2 }[answer.reason]);
          for (const key of reportedKeys) assert.ok(answer.keys.includes(key), fen + ' ' + key);
        }
        positions.add(code);
        counts.set(bucket, 1 + (counts.get(bucket) ?? 0));
        break; // Each board is judged only once.
      }
    }
    assert.equal(counts.size, 8);
    assert.equal(positions.size, 320);
  });
}
