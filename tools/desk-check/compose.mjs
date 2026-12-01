#!/usr/bin/env node
// A local starting point for composing a fresh position. Writes nothing and
// prints one candidate as JSON on stdout. The checker owns the actual verdict.
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { checkStudy, loadSpec, loadExistingKeys } from './study.mjs';
import { parseFen, toFen } from '../../src/engine.js';

const templates = {
  3: ['Q', 'R'],
  4: ['Qp', 'Rp', 'QP', 'RP', 'QN', 'QB', 'RN', 'Qr', 'Qb', 'Rb'],
  5: ['BNp', 'RRp', 'Qpp', 'RBp', 'RNP', 'QNP', 'Qbp', 'BNP'],
  6: ['RBpp', 'RNpP', 'QRpp', 'QBnp', 'QNPp', 'RBPp', 'QRpP'],
  7: ['RBNpp', 'QBNpp', 'RRPpp', 'QRPbp', 'QBnpp', 'RBNbP'],
  8: ['RBNppP', 'QRNppP', 'QBNpPp', 'RRPppp', 'QRPbpp', 'QBnpPP'],
};
const edge = Array.from({ length: 64 }, (_, sq) => sq).filter((sq) => sq < 8 || sq >= 56 || [0, 7].includes(sq & 7));
const distance = (a, b) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));

export function* findStudies({ id, spec, seed, existing, tries = 2000, pieces = spec.max_pieces }) {
  let state = seed >>> 0;
  const pick = (count) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** 32 * count);
  };
  if (!Object.hasOwn(templates, pieces) || pieces > spec.max_pieces) throw new Error('piece count must be 3 to the item limit');
  const available = templates[pieces];
  for (let attempt = 0; attempt < tries; attempt++) {
    const setup = available[pick(available.length)];
    const board = Array(64).fill('.');
    const black = edge[pick(edge.length)];
    board[black] = 'k';
    const whiteSquares = Array.from({ length: 64 }, (_, sq) => sq).filter((sq) => [2, 3].includes(distance(sq, black)));
    board[whiteSquares[pick(whiteSquares.length)]] = 'K';
    for (const p of setup) {
      const pool = [];
      for (let sq = 0; sq < 64; sq++) {
        if (board[sq] !== '.' || (p.toUpperCase() === 'P' && (sq < 8 || sq >= 56))) continue;
        pool.push(sq);
      }
      board[pool[pick(pool.length)]] = p;
    }
    const initial = parseFen('8/8/8/8/8/8/8/8 w - - 0 1');
    const study = { id, title: 'Untitled study', mate_in: spec.mate_in, fen: toFen({ ...initial, board }) };
    const result = checkStudy(JSON.stringify(study), { expectedId: id, spec, existing });
    if (result.ok) yield { study, stats: result.stats, attempts: attempt + 1 };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { positionals: [id], values } = parseArgs({
      allowPositionals: true,
      options: { seed: { type: 'string' }, pieces: { type: 'string' } },
    });
    if (!/^[0-9]+$/.test(values.seed ?? '') || Number(values.seed) > 0xffffffff) {
      throw new Error('usage: node tools/desk-check/compose.mjs c004 --seed <32-bit whole number> [--pieces 3]');
    }
    const base = fileURLToPath(new URL('../../', import.meta.url));
    const spec = loadSpec(resolve(base, 'desk/items'), id);
    const existing = loadExistingKeys(resolve(base, 'studies'));
    const first = findStudies({ id, spec, seed: Number(values.seed), existing,
      pieces: values.pieces === undefined ? spec.max_pieces : Number(values.pieces) }).next();
    if (first.done) throw new Error('no study found in 2,000 attempts; try another seed or a smaller piece count');
    console.log(JSON.stringify(first.value.study, null, 2));
    console.error(`Found after ${first.value.attempts} attempts. Give it an original title before submitting.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
