import { parseFen, legalMoves, moveName, squareName, proveMate, play, inCheck } from './engine.js';

export const pieceNames = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const idPattern = /^c(?:00[1-9]|0[12][0-9]|03[0-6])(?![\s\S])/;
const authorPattern = /^(?:~?[a-z0-9][a-z0-9-]{0,38}|Cabinet editors)(?![\s\S])/;

export function parseCatalog(data) {
  if (data?.version !== 1 || !Array.isArray(data.studies) || data.studies.length > 36) {
    throw new Error('invalid cabinet index');
  }
  const seen = new Set();
  return data.studies.map((entry) => {
    if (!entry || typeof entry.id !== 'string' || !idPattern.test(entry.id) || seen.has(entry.id) ||
        typeof entry.title !== 'string' || typeof entry.author !== 'string' || !authorPattern.test(entry.author) ||
        ![2, 3].includes(entry.mate_in) || typeof entry.key !== 'string') {
      throw new Error('invalid study record');
    }
    const pos = parseFen(entry.fen);
    if (pos.turn !== 'w' || pos.kings.w === -1 || pos.kings.b === -1 ||
        pos.board.filter((p) => p !== '.').length !== entry.pieces) throw new Error('invalid study position');
    const moves = legalMoves(pos);
    if (!moves.some((move) => moveName(move) === entry.key)) throw new Error('invalid study key');
    seen.add(entry.id);
    return { ...entry, pos, moves };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

async function loadJson(relativePath, signal) {
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(new URL(relativePath, import.meta.url), {cache:'no-store',
    signal:signal ? AbortSignal.any([signal,timeout]) : timeout});
  if (!response.ok) throw new Error('could not load study data');
  return response.json();
}

export function validBrief(slot) {
  const detail = slot?.detail;
  return typeof slot?.id === 'string' && /^c(?:00[4-9]|0[12][0-9]|03[0-3])$/.test(slot.id) &&
    typeof slot.title === 'string' && typeof detail?.summary === 'string' &&
    detail.preview === `thumbs/slot-${slot.id}.svg` && ['starter','standard','showcase'].includes(detail.tier) &&
    Number.isInteger(detail.effort?.minutes) && detail.effort.minutes > 0 &&
    ['light','standard','heavy'].includes(detail.effort.model) && typeof detail.effort.why === 'string' &&
    Array.isArray(detail.needs) && detail.needs.every(line => typeof line === 'string');
}

export async function loadIndex(signal) {
  const data = await loadJson('../studies/index.json', signal);
  const entries = parseCatalog(data);
  entries.sort((a,b) => Number(b.tier === 'showcase') - Number(a.tier === 'showcase'));
  const occupied = new Set(entries.map(entry => entry.id));
  const slots = (data.slots ?? []).filter(slot => validBrief(slot) && !occupied.has(slot.id));
  return { entries, slots, preview: false };
}

export async function loadCatalog() {
  try {
    return await loadIndex();
  } catch {
    const ids = ['c001', 'c002', 'c003', 'c034', 'c035', 'c036'];
    const settled = await Promise.allSettled(ids.map(async (id, i) => {
      const study = await loadJson(`../studies/${id}.json`);
      const pos = parseFen(study.fen);
      const proof = proveMate(pos, study.mate_in);
      if (proof.reason !== 'unique') throw new Error('seed needs a unique key');
      return { ...study, tier: i < 3 ? 'archive' : ['starter', 'standard', 'showcase'][i-3], author: 'Cabinet editors', pieces: pos.board.filter((p) => p !== '.').length, key: proof.keys[0] };
    }));
    const seeds = settled.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
    if (!seeds.length) throw new Error('No reference studies could be loaded');
    return { entries: parseCatalog({ version: 1, studies: seeds }), slots: [], preview: true };
  }
}

export const movesFor = (entry, from, to) => entry.moves.filter((move) => move.from === from && (to === undefined || move.to === to));

export function tryMove(entry, move) {
  const name = moveName(move);
  return { correct: name === entry.key, name };
}

export function describeBoard(pos) {
  const groups = { White: [], Black: [] };
  for (const [sq, p] of pos.board.entries()) {
    if (p !== '.') groups[p === p.toUpperCase() ? 'White' : 'Black'].push(`${pieceNames[p.toLowerCase()]} ${squareName(sq)}`);
  }
  const rights = [
    [1, 'White kingside'], [2, 'White queenside'], [4, 'Black kingside'], [8, 'Black queenside'],
  ].filter(([bit]) => bit & pos.rights).map(([, label]) => label);
  return `White to move. White: ${groups.White.join(', ')}. Black: ${groups.Black.join(', ')}. Castling rights: ${rights.join(', ') || 'none'}. En passant target: ${pos.ep < 0 ? 'none' : squareName(pos.ep)}.`;
}

export function studyNotes(entry) {
  const key = entry.moves.find(move => moveName(move) === entry.key);
  const after = play(entry.pos, key);
  const replies = legalMoves(after).map(moveName);
  const moving = pieceNames[entry.pos.board[key.from].toLowerCase()];
  const kind = key.promotion ? `promotes a pawn to a ${pieceNames[key.promotion]}`
    : key.castle ? 'castles' : `moves the ${moving}`;
  const check = inCheck(after) ? 'gives check' : 'leaves Black out of check';
  const note = `White ${kind} from ${squareName(key.from)} to ${squareName(key.to)}. The key ${check}.`;
  const board = entry.pos.board;
  const material = side => Object.entries(pieceNames).flatMap(([p, label]) => {
    const n = board.filter(man => man === (side === 'w' ? p.toUpperCase() : p)).length;
    return n ? [n === 1 ? label : `${n} ${label}s`] : [];
  }).join(', ');
  return {note, replies, white: material('w'), black: material('b')};
}
