#!/usr/bin/env node
// CI calls this from the trusted base checkout with fixed base paths.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { parseStrictJson } from './lib/strict-json.mjs';
import { finish, safeText, summary, decodeUtf8, readRegularBytes } from './lib/common.mjs';
import { attackers, inCheck, parseFen, canonicalKey, proveMate, shade, legalMoves, play } from '../../src/engine.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const MAX_BYTES = 4096;
import { STUDY_ID, STUDY_FILE, slotIds } from '../../src/study-slots.js';
export { STUDY_ID, STUDY_FILE };
const TITLE_DISALLOWED = /[^\p{L}\p{M}\p{N} &!'’(),?\-–—]/u;
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;
const stage = 'study';

export function validateSpec(spec, expanded = false) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return 'missing or invalid item spec';
  const allowed = expanded ? ['mate_in', 'max_pieces', 'quality', 'theme'] : ['mate_in', 'max_pieces', 'quality'];
  if (Object.keys(spec).some(k => !allowed.includes(k)) || !Object.hasOwn(spec, 'mate_in') || !Object.hasOwn(spec, 'max_pieces')) {
    return 'item spec must have exact keys mate_in, max_pieces and current quality limits';
  }
  if (spec.mate_in !== 2 && spec.mate_in !== 3) return 'item spec mate_in must be 2 or 3';
  if (!Number.isInteger(spec.max_pieces) || spec.max_pieces < 3 || spec.max_pieces > 32) {
    return 'item spec max_pieces must be an integer from 3 to 32';
  }
  if (Object.hasOwn(spec, 'quality')) {
    const limits = { min_pieces: [3, 32], min_replies: [1, 218], min_answers: [1, 2], min_distance: [1, 32] };
    if (!spec.quality || Object.keys(spec.quality).length !== 4) return 'invalid quality limits';
    for (const [key, [min, max]] of Object.entries(limits)) {
      const value = spec.quality[key];
      if (!Number.isInteger(value) || value < min || value > max) return 'invalid item quality limit ' + key;
    }
  }
  if (expanded) {
    const theme = spec.theme;
    const q = spec.quality;
    if (!theme || Object.keys(theme).sort().join(',') !== 'lead,material,replies' ||
        typeof theme.material !== 'string' || !/^[BNPQRbnpqr]{1,6}(?![\s\S])/.test(theme.material) ||
        theme.material !== [...theme.material].sort().join('') ||
        typeof theme.lead !== 'string' || !/^[KQBRNP](?![\s\S])/.test(theme.lead) ||
        (theme.lead !== 'K' && !theme.material.includes(theme.lead)) || !q ||
        !Number.isInteger(theme.replies) || theme.replies < q.min_replies || theme.replies > 218 ||
        theme.material.length + 2 < q.min_pieces || theme.material.length + 2 > spec.max_pieces) {
      return 'invalid or missing commission theme';
    }
    const tier = spec.mate_in === 3 ? 2 : spec.max_pieces === 4 ? 0 : 1;
    if (spec.max_pieces !== [4,6,8][tier] || q.min_pieces < [3,5,6][tier] ||
        q.min_replies < [2,3,3][tier] || q.min_distance < 2 || q.min_answers !== 2) {
      return 'commission theme requires the full tier limits';
    }
  }
  return null;
}

export function loadSpec(dir, id) {
  if (typeof id !== 'string' || !STUDY_ID.test(id)) throw new Error('item id must be c001 to c036 or c100 to c299');
  const name = `desk/items/${id}.json`;
  let raw;
  const file = join(dir, `${id}.json`);
  try {
    if (!lstatSync(file).isFile()) throw new Error('expected a regular item');
    raw = readRegularBytes(file, 65536, 'base item').toString('utf8');
  }
  catch { throw new Error(`no item spec could be read at ${name}`); }
  let item;
  try { item = JSON.parse(raw); }
  catch { throw new Error(`${name} is not valid JSON`); }
  if (item?.item_id !== id) throw new Error(`${name} item_id must match ${id}`);
  if (item.slot_path !== `studies/${id}.json`) throw new Error(`${name} has the wrong slot_path`);
  const error = validateSpec(item.spec, id >= 'c100');
  if (error) throw new Error(`${name}: ${error}`);
  if (!item.spec.quality) throw new Error(name + ' is missing its quality limits');
  return item.spec;
}

// Each surviving pawn needs a distinct starting file. Moving across a file costs a
// capture, and a pawn cannot have travelled farther sideways than it advanced.
function pawnOriginsFit(pawns, homeRank, captureLimit) {
  let costs = new Map([[0, 0]]);
  for (const sq of pawns) {
    const next = new Map();
    const advances = Math.abs((sq >> 3) - homeRank);
    for (const [used, cost] of costs) {
      for (let file = 0; file < 8; file++) {
        const flag = 1 << file;
        const shift = Math.abs((sq & 7) - file);
        const total = cost + shift;
        if (!(used & flag) && shift <= advances && total <= captureLimit) {
          const mask = used | flag;
          if (total < (next.get(mask) ?? Infinity)) next.set(mask, total);
        }
      }
    }
    if (!next.size) return false;
    costs = next;
  }
  return true;
}

function checkMaterial(board, list, otherCount, side) {
  const label = side === 'w' ? 'White' : 'Black';
  const squares = (p) => list.filter((sq) => board[sq].toUpperCase() === p);
  const pawns = squares('P');
  if (pawns.length > 8) throw new Error(`${label} has too many pawns (maximum 8)`);
  if (list.length > 16) throw new Error(`${label} has too many pieces (maximum 16)`);
  const bishops = squares('B');
  let promoted = 0;
  for (const [piece, original] of [['Q', 1], ['R', 2], ['N', 2]]) {
    promoted += Math.max(0, squares(piece).length - original);
  }
  for (const color of [0, 1]) promoted += Math.max(0, bishops.filter((sq) => shade(sq) === color).length - 1);
  if (promoted > 8 - pawns.length) throw new Error(`${label} needs more promotions than its missing pawns allow`);
  if (!pawnOriginsFit(pawns, side === 'w' ? 1 : 6, 16 - otherCount)) {
    throw new Error(`${label} pawn origins require impossible advances or too many captures`);
  }
}

// Check only the last move's geometry. A captured White piece can be
// represented by a knight: its identity does not affect attacks by Black
// before the move, and it is gone when Black's king safety is tested.
function explainsDoubleCheck(pos, black) {
  function canReplay(board, from, to, rights = pos.rights, ep = -1) {
    if (attackers(board, pos.kings.w, 'b', 1)) return false;
    const previous = { ...pos, board, turn: 'b', kings: { w: pos.kings.w, b: board.indexOf('k') }, rights, ep };
    return legalMoves(previous).some(move => {
      if (move.from !== from || move.to !== to) return false;
      const next = play(previous, move);
      return next.rights === pos.rights && next.board.every((piece, sq) => piece === pos.board[sq]);
    });
  }
  for (const to of black) {
    const piece = pos.board[to];
    const promoted = to < 8 && 'qrbn'.includes(piece);
    for (let from = 0; from < 64; from++) {
      if (pos.board[from] !== '.') continue;
      const board = pos.board.slice();
      for (const mover of promoted ? [piece, 'p'] : [piece]) {
        if (mover === 'p' && (from < 8 || from >= 56)) continue;
        board[from] = mover;
        for (const captured of ['.', 'N']) {
          board[to] = captured;
          if (canReplay(board, from, to)) return true;
        }
      }
      if (piece === 'p' && (to >> 3) === 2 && (from >> 3) === 3 &&
          Math.abs((from & 7) - (to & 7)) === 1 && pos.board[to + 8] === '.') {
        board[from] = 'p';
        board[to] = '.';
        board[to + 8] = 'P';
        if (canReplay(board, from, to, pos.rights, to)) return true;
      }
    }
  }
  for (const [flag, kingTo, rookTo, rookFrom] of [[4, 62, 61, 63], [8, 58, 59, 56]]) {
    if (pos.board[60] !== '.' || pos.board[rookFrom] !== '.' ||
        pos.board[kingTo] !== 'k' || pos.board[rookTo] !== 'r') continue;
    const board = pos.board.slice();
    board[60] = 'k';
    board[rookFrom] = 'r';
    board[kingTo] = board[rookTo] = '.';
    if (canReplay(board, 60, kingTo, pos.rights | flag)) return true;
  }
  return false;
}

function validateDiagram(pos) {
  const { board, kings, rights, ep, half } = pos;
  if (pos.turn !== 'w') throw new Error('the study must have White to move');
  const white = [], black = [];
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (p === '.') continue;
    (p < 'a' ? white : black).push(sq);
    if (p.toUpperCase() === 'P' && (sq < 8 || sq >= 56)) throw new Error('no pawns on rank 1 or 8');
  }
  if (white.filter((sq) => board[sq] === 'K').length !== 1 || black.filter((sq) => board[sq] === 'k').length !== 1) {
    throw new Error('each side must have exactly one king');
  }
  if (Math.abs((kings.w & 7) - (kings.b & 7)) <= 1 && Math.abs((kings.w >> 3) - (kings.b >> 3)) <= 1) {
    throw new Error('the kings cannot touch');
  }
  checkMaterial(board, white, black.length, 'w');
  checkMaterial(board, black, white.length, 'b');

  for (const [bit, mark, king, rook, k, r] of [
    [1, 'K', 4, 7, 'K', 'R'], [2, 'Q', 4, 0, 'K', 'R'],
    [4, 'k', 60, 63, 'k', 'r'], [8, 'q', 60, 56, 'k', 'r'],
  ]) {
    if ((rights & bit) && (board[king] !== k || board[rook] !== r)) {
      throw new Error(`castling right ${mark} requires its home king and rook`);
    }
  }
  if (inCheck(pos, 'b')) throw new Error('Black is already in check even though White is to move');
  const checks = attackers(board, kings.w, 'b', 3);
  if (checks >= 3) throw new Error('White cannot be in check by three or more pieces');
  if (checks === 2) {
    const jumpers = board.map((piece) => piece === 'p' || piece === 'n' ? piece : '.');
    if (attackers(jumpers, kings.w, 'b', 2) === 2) {
      throw new Error('White cannot be in check from two jumping attackers; one could not have been uncovered by the last move');
    }
    // A declared en passant target identifies the precise last move below.
    if (ep < 0 && !explainsDoubleCheck(pos, black)) {
      throw new Error('the double check cannot be explained by a single legal Black move');
    }
  }
  if (checks && (kings.w >> 3) === 5) {
    const homePawns = board.map((piece, sq) => (sq >> 3) === 6 && piece === 'p' ? piece : '.');
    if (attackers(homePawns, kings.w, 'b', 1)) {
      throw new Error('White cannot be in check from a black pawn on its starting rank');
    }
  }
  if (ep >= 0) {
    if (ep < 40 || ep > 47) throw new Error('en passant target must be on rank 6 when White moves next');
    if (half !== 0) throw new Error('an en passant target requires a zero halfmove clock');
    if (board[ep] !== '.' || board[ep + 8] !== '.' || board[ep - 8] !== 'p') {
      throw new Error('en passant target must follow a two-square black pawn move from rank 7');
    }
    const previous = board.slice();
    previous[ep - 8] = '.';
    previous[ep + 8] = 'p';
    // The declared last move fixes this pawn's original file. Account for
    // that occupied origin alongside the remaining black pawns.
    const previousPawns = black.filter(sq => board[sq] === 'p')
      .map(sq => sq === ep - 8 ? ep + 8 : sq);
    if (!pawnOriginsFit(previousPawns, 6, 16 - white.length)) {
      throw new Error('en passant previous position has impossible black pawn origins');
    }
    if (attackers(previous, kings.w, 'b', 1)) {
      throw new Error('the en passant previous position leaves White in check on Black’s turn');
    }
  }
  return white.length + black.length;
}

export function parseStudyData(text, { expectedId } = {}) {
  try {
    if (typeof text !== 'string') throw new Error('study file must be text');
    if (text.length > MAX_BYTES || Buffer.byteLength(text, 'utf8') > MAX_BYTES) throw new Error('study file exceeds 4,096 bytes');
    let study;
    try { study = parseStrictJson(text, { maxDepth: 3, maxLength: MAX_BYTES, integersOnly: true }); }
    catch (error) {
      const reason = error.message.startsWith('duplicate key ') ? 'duplicate key; write each field once' : error.message;
      throw new Error(`invalid study JSON: ${reason}`);
    }
    if (!study || typeof study !== 'object' || Array.isArray(study)) throw new Error('study file must be a JSON object');
    if (Object.keys(study).some((key) => !['id', 'title', 'mate_in', 'fen'].includes(key))) {
      throw new Error('use only id, title, mate_in, and fen; add no other fields');
    }
    if (typeof study.id !== 'string' || !STUDY_ID.test(study.id)) throw new Error('id must be c001 to c036 or c100 to c299');
    if (expectedId !== undefined && study.id !== expectedId) throw new Error(`id must match the slot ${expectedId}`);
    const { title } = study;
    if (typeof title !== 'string' || title !== title.trim() || [...title].length > 60 ||
        TITLE_DISALLOWED.test(title) || INVISIBLE.test(title) || !/[\p{L}\p{N}]/u.test(title)) {
      throw new Error('title needs 1 to 60 plain-text characters, a letter or number, no surrounding spaces, links or markup');
    }
    if (study.mate_in !== 2 && study.mate_in !== 3) throw new Error('mate_in must be the number 2 or 3');
    const position = parseFen(study.fen);
    const pieces = validateDiagram(position);
    return { ok: true, study, position, pieces, key: canonicalKey(position), errors: [] };
  } catch (error) {
    return { ok: false, errors: [safeText(error.message, 180)] };
  }
}

// Vote for translation offsets between matching men. For one orientation and
// one offset, each matching square contributes exactly one vote.
export function boardDistance(first, second) {
  const men = board => board.flatMap((p, i) => p === '.' ? [] : [{ p, x: i % 8, y: i >> 3 }]);
  const left = men(first);
  const right = men(second);
  let overlap = 0;
  for (const transpose of [false, true]) for (const flipX of [-1, 1]) for (const flipY of [-1, 1]) {
    const offsets = new Map();
    for (const a of left) for (const b of right) {
      if (a.p !== b.p) continue;
      const dx = a.x - flipX * (transpose ? b.y : b.x);
      const dy = a.y - flipY * (transpose ? b.x : b.y);
      const offset = dx + 32 * dy;
      const n = (offsets.get(offset) ?? 0) + 1;
      offsets.set(offset, n);
      overlap = Math.max(overlap, n);
    }
  }
  return Math.max(left.length, right.length) - overlap;
}

export function loadLegacy(specsDir) {
  return JSON.parse(readFileSync(join(specsDir, '..', 'legacy.json'), 'utf8'));
}

// Only the publishing caller supplies this base record. A fresh addition
// always reads the full limits, even if a former slot has been reopened.
export function historicalSpec(id, text, spec, legacy) {
  const digest = createHash('sha256').update(text).digest('hex');
  return legacy[id]?.sha256 === digest ? legacy[id].spec : spec;
}

function variationCount(variations) {
  const sets = variations.map(line => new Set(line.answers));
  for (let i = 0; i < sets.length; i++) {
    for (let j = 0; j < i; j++) {
      if (sets[i].isDisjointFrom(sets[j])) return 2;
    }
  }
  return 1;
}

// Already published, fully worked demonstrations. Keep the same two-edit
// originality floor against them even after their files leave the public tree.
const teachingBoards = [
  '1Q6/8/8/8/3K4/k1r5/8/8',
  '5Q2/7k/3n4/7K/5B2/8/1p6/8',
  '8/8/7b/8/3PQK1k/R3p3/2p5/8',
].map(placement => parseFen(placement + ' w - - 0 1').board);

export function checkStudy(text, { expectedId, spec, existing = [], maxWork } = {}) {
  const reject = (reason) => ({ ok: false, errors: [reason], stats: null });
  const parsed = parseStudyData(text, { expectedId });
  const specError = validateSpec(spec, (expectedId ?? parsed.study?.id) >= 'c100');
  if (specError) return reject(specError);
  if (!parsed.ok) return reject(parsed.errors[0]);
  const { study, position, pieces, key } = parsed;
  if (study.mate_in !== spec.mate_in) return reject(`this item requires mate in ${spec.mate_in}; set mate_in and compose for that length`);
  if (pieces > spec.max_pieces) return reject(`the board has ${pieces} pieces; this item allows at most ${spec.max_pieces}, including kings`);
  if (spec.quality && teachingBoards.some(board => boardDistance(position.board, board) < 2))
    return reject('the position is within one aligned piece edit of a published teaching diagram; compose a different position');
  const copy = existing.find((entry) => entry.key === key);
  if (copy) return reject(`this is a copy of studies/${safeText(copy.name, 30)} (possibly mirrored); compose a different position`);
  if (spec.theme) {
    const material = position.board.filter(p => !'.Kk'.includes(p)).sort().join('');
    if (material !== spec.theme.material) return reject('the material must match the commissioned ensemble');
  }

  const proof = proveMate(position, study.mate_in, { maxWork, analyse: Boolean(spec.quality) });
  switch (proof.reason) {
    case 'budget': return reject('too large to verify: use a simpler board with fewer legal replies');
    case 'shorter': return reject(`a shorter mate exists with ${proof.keys[0]}; add a defence or change the position`);
    case 'multiple': return reject(`multiple keys force mate: ${proof.keys.join(' and ')}; change the board so only one works`);
    case 'none': return reject(`White does not force mate in ${study.mate_in}; find a key that works against every defence`);
    case 'unique': {
      let measures = {};
      if (spec.quality) {
        const replies = proof.variations.length;
        const answers = variationCount(proof.variations);
        const minimum = spec.quality;
        if (spec.theme) {
          const key = proof.keys[0];
          const from = key.charCodeAt(0) - 97 + 8 * (Number(key[1]) - 1);
          if (position.board[from] !== spec.theme.lead) return reject('the key must use the commissioned piece');
          if (replies !== spec.theme.replies) return reject(`the key must leave exactly ${spec.theme.replies} legal replies`);
        }
        const requirements = [
          [pieces, minimum.min_pieces, 'men on the board'],
          [replies, minimum.min_replies, 'legal replies to the key'],
          [answers, minimum.min_answers, 'defences requiring different White answers'],
        ];
        for (const [value, limit, label] of requirements) {
          if (value < limit) return reject(`${value} ${label}, this slot needs at least ${limit} (short by ${limit - value})`);
        }
        for (const peer of existing) {
          const placement = peer.key.split(' ')[0];
          const distance = boardDistance(position.board, parseFen(placement + ' w - - 0 1').board);
          if (distance < minimum.min_distance) {
            return reject(`board distance ${distance} from ${safeText(peer.name, 30)}, this slot needs at least ${minimum.min_distance} (short by ${minimum.min_distance - distance})`);
          }
        }
        measures = { replies, answers, variations: proof.variations };
      }
      return {
        ok: true, errors: [], positionKey: key,
        stats: { mate_in: study.mate_in, pieces, key: proof.keys[0], work: proof.work, ...measures },
      };
    }
    default: throw new Error('unexpected mate verdict');
  }
}

// Read at most 4,097 bytes, also for direct local calls that bypass the gate.
function readStudy(file) {
  const bytes = readRegularBytes(file, MAX_BYTES, 'study file');
  if (!bytes.length) throw new Error('study file is empty');
  const decoded = decodeUtf8(bytes);
  if (decoded.reason) throw new Error(decoded.reason);
  return decoded.text;
}

export function loadExistingKeys(dir, { skipName } = {}) {
  // Probe every supported name, including the entire original catalogue.
  if (!statSync(dir).isDirectory()) throw new Error('existing studies path must be a directory');
  const entries = [];
  for (const id of slotIds) {
    const name = id + '.json';
    if (name === skipName) continue;
    try {
      const file = join(dir, name);
      const entry = lstatSync(file, {throwIfNoEntry: false});
      if (!entry) continue;
      if (!entry.isFile()) throw new Error('expected a regular study file');
      const result = parseStudyData(readStudy(file), { expectedId: id });
      if (!result.ok) throw new Error(result.errors[0]);
      entries.push({ name, key: result.key });
    } catch (error) {
      throw new Error(`could not validate merged study ${name}: ${error.message}`);
    }
  }
  return entries;
}

export function statsSummary(id, stats) {
  return stats ? `${id} (mate in ${stats.mate_in}, ${stats.pieces} pieces, unique key)` : id;
}

export function verdictFor(id, result) {
  return {
    stage, accepted: result.ok, item_id: id, reason: result.errors[0],
    summary: statsSummary(id, result.stats), stats: result.stats,
  };
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(['gate', 'out', 'id', 'existing', 'specs'].map((key) => [key, { type: 'string' }])),
  });
  const out = values.out ? resolve(values.out) : null;
  let file = positionals[0], id = values.id ?? basename(file ?? '', '.json');
  try {
    if (values.gate) {
      let gate;
      try { gate = JSON.parse(readFileSync(values.gate, 'utf8')); }
      catch { throw new Error('could not read valid gate.json'); }
      if (!['add', 'remove'].includes(gate?.kind)) throw new Error('gate.json has an unknown kind');
      id = gate.item_id;
      if (typeof id !== 'string' || !STUDY_ID.test(id) || gate.path !== `studies/${id}.json`) {
        throw new Error('gate.json names an invalid study slot or submission');
      }
      if (gate.kind === 'remove') {
        if (id >= 'c100') loadSpec(values.specs ?? join(ROOT, 'desk/items'), id);
        const what = `removal of ${gate.path} by the desk`;
        summary(`### desk-check: ${what} accepted`);
        process.exitCode = finish(out, { stage, kind: 'remove', accepted: true, item_id: id, summary: what });
        return;
      }
      if (gate.file !== 'submission.json') throw new Error('gate.json names an invalid study slot or submission');
      if (!values.existing) throw new Error('the study step needs --existing from the base checkout');
      if (!values.specs) throw new Error('the study step needs --specs from the base checkout');
      file = join(dirname(values.gate), gate.file);
    } else if (!file || positionals.length !== 1) {
      throw new Error('usage: node tools/desk-check/study.mjs <file.json> [--id c004] [--existing studies] [--specs desk/items]');
    }

    const spec = loadSpec(values.specs ?? join(ROOT, 'desk/items'), id);
    const dir = resolve(values.existing ?? join(ROOT, 'studies'));
    const skipName = !values.gate && resolve(file) === join(dir, basename(file)) ? basename(file) : undefined;
    const existing = loadExistingKeys(dir, { skipName });
    const result = checkStudy(readStudy(file), { expectedId: id, spec, existing });
    summary(result.ok
      ? `### desk-check: ${statsSummary(id, result.stats)} accepted\n\n${result.stats.work} units of proof work.`
      : `### desk-check: study rejected\n\n${safeText(result.errors[0])}`);
    process.exitCode = finish(out, verdictFor(id, result));
  } catch (error) {
    const reason = safeText(error.message);
    summary(`### desk-check: study rejected\n\n${reason}`);
    process.exitCode = finish(out, { stage, accepted: false, item_id: id, reason });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
