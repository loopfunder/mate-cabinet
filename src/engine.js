// Orthodox chess, shared by the checker and visitor board. Squares run a1=0 to h8=63.
const FILES = 'abcdefgh';
const ORTHOGONAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const DIRECTIONS = [...ORTHOGONAL, ...DIAGONAL];
const CASTLES = [
  { flag: 1, mark: 'K', king: 4, rook: 7, via: 5, to: 6, empty: [5, 6], side: 'w' },
  { flag: 2, mark: 'Q', king: 4, rook: 0, via: 3, to: 2, empty: [1, 2, 3], side: 'w' },
  { flag: 4, mark: 'k', king: 60, rook: 63, via: 61, to: 62, empty: [61, 62], side: 'b' },
  { flag: 8, mark: 'q', king: 60, rook: 56, via: 59, to: 58, empty: [57, 58, 59], side: 'b' },
];
const opposite = (side) => side === 'w' ? 'b' : 'w';
const pieceOf = (side, upper) => side === 'w' ? upper : upper.toLowerCase();
export const shade = (sq) => ((sq & 7) + (sq >> 3)) & 1;
export const squareName = (sq) => FILES[sq & 7] + ((sq >> 3) + 1);
export const moveName = ({ from, to, promotion }) => squareName(from) + squareName(to) + (promotion ?? '');

function offset(sq, dx, dy) {
  const file = (sq & 7) + dx;
  const rank = (sq >> 3) + dy;
  return file >= 0 && file < 8 && rank >= 0 && rank < 8 ? rank * 8 + file : -1;
}

const table = (make) => Array.from({ length: 64 }, (_, sq) => make(sq));
const steps = (sq, vectors) => vectors.map(([dx, dy]) => offset(sq, dx, dy)).filter((to) => to >= 0);
const JUMPS = table((sq) => steps(sq, KNIGHT));
const NEIGHBORS = table((sq) => steps(sq, DIRECTIONS));
const PAWNS = {
  w: table((sq) => steps(sq, [[-1, 1], [1, 1]])),
  b: table((sq) => steps(sq, [[-1, -1], [1, -1]])),
};
const RAYS = table((sq) => DIRECTIONS.map(([dx, dy]) => {
  const ray = [];
  for (let next = offset(sq, dx, dy); next >= 0; next = offset(next, dx, dy)) ray.push(next);
  return ray;
}));

export function parseFen(fen) {
  if (typeof fen !== 'string' || fen.length > 128) throw new Error('fen must be a string of at most 128 characters');
  const fields = fen.split(' ');
  if (fields.length !== 6 || fields.some((field) => !field || /[^a-zA-Z0-9/-]/.test(field))) {
    throw new Error('fen needs six fields separated by single spaces');
  }
  const [placement, turn, rights, enPassant, half, full] = fields;
  const ranks = placement.split('/');
  if (ranks.length !== 8) throw new Error('fen must have eight ranks');
  const board = Array(64).fill('.');
  for (let i = 0; i < 8; i++) {
    if (/[^prnbqkPRNBQK1-8]/.test(ranks[i]) || /[1-8]{2}/.test(ranks[i])) {
      throw new Error('fen ranks need chess piece letters and single digits for empty runs');
    }
    let file = 0;
    for (const char of ranks[i]) {
      if (file >= 8) throw new Error('each fen rank must describe eight squares');
      if (char >= '1' && char <= '8') file += Number(char);
      else board[(7 - i) * 8 + file++] = char;
    }
    if (file !== 8) throw new Error('each fen rank must describe eight squares');
  }
  if (turn !== 'w' && turn !== 'b') throw new Error('fen side to move must be w or b');
  if (rights !== '-' && !/^K?Q?k?q?$/.test(rights)) throw new Error('fen castling field must be - or rights in KQkq order');
  if (enPassant !== '-' && !/^[a-h][36]$/.test(enPassant)) throw new Error('fen en passant field must be - or a square on rank 3 or 6');
  if (!/^(0|[1-9][0-9]{0,8})$/.test(half) || !/^[1-9][0-9]{0,8}$/.test(full)) {
    throw new Error('fen counters need a nonnegative halfmove and positive fullmove number of at most nine digits');
  }
  return {
    board, turn, rights: CASTLES.reduce((mask, c) => rights.includes(c.mark) ? mask | c.flag : mask, 0),
    ep: enPassant === '-' ? -1 : FILES.indexOf(enPassant[0]) + (Number(enPassant[1]) - 1) * 8,
    kings: { w: board.indexOf('K'), b: board.indexOf('k') }, half: Number(half), full: Number(full),
  };
}

function placementOf(board) {
  const rows = [];
  for (let rank = 7; rank >= 0; rank--) {
    rows.push(board.slice(rank * 8, rank * 8 + 8).join('').replace(/\.+/g, (run) => String(run.length)));
  }
  return rows.join('/');
}

const rightsName = (rights) => CASTLES.filter((c) => rights & c.flag).map((c) => c.mark).join('') || '-';
export function toFen({ board, turn, rights, ep, half, full }) {
  return `${placementOf(board)} ${turn} ${rightsName(rights)} ${ep < 0 ? '-' : squareName(ep)} ${half} ${full}`;
}

// Attacks are geometric, even from a pinned piece. Kings may never move into such attacks.
export function attackers(board, target, side, stopAt = 64) {
  let count = 0;
  const pawn = pieceOf(side, 'P'), knight = pieceOf(side, 'N'), king = pieceOf(side, 'K');
  const queen = pieceOf(side, 'Q'), rook = pieceOf(side, 'R'), bishop = pieceOf(side, 'B');
  for (const from of PAWNS[opposite(side)][target]) if (board[from] === pawn && ++count >= stopAt) return count;
  for (const from of JUMPS[target]) if (board[from] === knight && ++count >= stopAt) return count;
  for (const from of NEIGHBORS[target]) if (board[from] === king && ++count >= stopAt) return count;
  for (let i = 0; i < 8; i++) {
    for (const from of RAYS[target][i]) {
      const p = board[from];
      if (p === '.') continue;
      if ((p === queen || p === (i < 4 ? rook : bishop)) && ++count >= stopAt) return count;
      break;
    }
  }
  return count;
}

export function inCheck(pos, side = pos.turn) {
  return attackers(pos.board, pos.kings[side], opposite(side), 1) !== 0;
}

export function play(pos, { from, to, promotion, enPassant, castle }) {
  const { turn } = pos;
  const board = pos.board.slice();
  const moving = board[from], captured = board[to];
  const pawn = moving === pieceOf(turn, 'P');
  const king = moving === pieceOf(turn, 'K');
  const step = turn === 'w' ? 8 : -8;
  board[from] = '.';
  board[to] = promotion ? pieceOf(turn, promotion.toUpperCase()) : moving;
  if (enPassant) board[to - step] = '.';
  if (castle) {
    board[castle.via] = board[castle.rook];
    board[castle.rook] = '.';
  }
  let rights = pos.rights;
  if (rights) {
    for (const c of CASTLES) {
      if ((king && turn === c.side) || c.rook === from || c.rook === to) rights &= ~c.flag;
    }
  }
  return {
    board, rights, turn: opposite(turn),
    ep: pawn && to - from === 2 * step ? from + step : -1,
    kings: king ? { ...pos.kings, [turn]: to } : pos.kings,
    half: pawn || enPassant || captured !== '.' ? 0 : pos.half + 1,
    full: pos.full + (turn === 'b' ? 1 : 0),
  };
}

function* pseudoMoves(pos) {
  const { board, turn, rights, ep } = pos;
  const step = turn === 'w' ? 8 : -8;
  const home = turn === 'w' ? 1 : 6;
  const promotionRank = turn === 'w' ? 7 : 0;
  const enemyKing = pieceOf(opposite(turn), 'K');
  const enemyPawn = pieceOf(opposite(turn), 'P');
  const friendly = turn === 'w' ? (p) => p !== '.' && p < 'a' : (p) => p >= 'a';
  const canCapture = (p) => p !== '.' && p !== enemyKing && !friendly(p);
  function* pawnMove(from, to) {
    if ((to >> 3) === promotionRank) {
      for (const promotion of 'qrbn') yield { from, to, promotion };
    } else {
      yield { from, to };
    }
  }
  for (let from = 0; from < 64; from++) {
    const p = board[from];
    if (!friendly(p)) continue;
    switch (p.toUpperCase()) {
      case 'P': {
        const to = from + step;
        if (board[to] === '.') {
          yield* pawnMove(from, to);
          if ((from >> 3) === home && board[to + step] === '.') yield { from, to: to + step };
        }
        for (const target of PAWNS[turn][from]) {
          if (canCapture(board[target])) yield* pawnMove(from, target);
          else if (target === ep && board[target] === '.' && board[target - step] === enemyPawn) {
            yield { from, to: target, enPassant: true };
          }
        }
        break;
      }
      case 'N':
      case 'K': {
        const targets = p.toUpperCase() === 'N' ? JUMPS[from] : NEIGHBORS[from];
        for (const to of targets) {
          if (board[to] === '.' || canCapture(board[to])) yield { from, to };
        }
        break;
      }
      default: {
        const type = p.toUpperCase();
        const start = type === 'B' ? 4 : 0, end = type === 'R' ? 4 : 8;
        for (let d = start; d < end; d++) {
          for (const to of RAYS[from][d]) {
            if (board[to] === '.' || canCapture(board[to])) yield { from, to };
            if (board[to] !== '.') break;
          }
        }
      }
    }
  }
  for (const castle of CASTLES) {
    if (castle.side !== turn || !(rights & castle.flag)) continue;
    const { king, rook, to, empty } = castle;
    if (board[king] !== pieceOf(turn, 'K') || board[rook] !== pieceOf(turn, 'R') || empty.some((sq) => board[sq] !== '.')) continue;
    yield { from: king, to, castle };
  }
}

// At most 64 squares and eight seven-square rays per square for each call.
// Charge even pseudo-legal moves that turn out to leave a king in check.
function* successors(pos, charge) {
  for (const move of pseudoMoves(pos)) {
    charge?.();
    if (move.castle) {
      if (inCheck(pos)) continue;
      const transit = play(pos, { from: move.from, to: move.castle.via });
      if (inCheck(transit, pos.turn)) continue;
    }
    const next = play(pos, move);
    if (!inCheck(next, pos.turn)) yield [move, next];
  }
}

export const legalMoves = (pos) => Array.from(successors(pos), ([move]) => move);

export function canonicalKey(pos) {
  const { board, turn, rights, ep } = pos;
  const liveEp = ep >= 0 && legalMoves(pos).some((move) => move.enPassant) ? ep : -1;
  const key = `${placementOf(board)} ${turn} ${rightsName(rights)} ${liveEp}`;
  if (rights) return key;
  const mirror = table((sq) => board[sq ^ 7]);
  const reflected = `${placementOf(mirror)} ${turn} - ${liveEp < 0 ? -1 : liveEp ^ 7}`;
  return key < reflected ? key : reflected;
}

export const MAX_WORK = 1_000_000;
const exhausted = Symbol('mate search budget');

export function proveMate(pos, mateIn, { maxWork = MAX_WORK, analyse = false } = {}) {
  if (pos.turn !== 'w' || ![2, 3].includes(mateIn)) throw new Error('mate search requires White to move and depth 2 or 3');
  const limit = Number.isSafeInteger(maxWork) ? Math.min(MAX_WORK, Math.max(0, maxWork)) : MAX_WORK;
  let work = 0;
  const charge = () => {
    if (work >= limit) throw exhausted;
    work++;
  };
  function wins(state, plies) {
    charge();
    if (state.turn === 'w') {
      for (const [, next] of successors(state, charge)) if (wins(next, plies - 1)) return true;
      return false;
    }
    if (plies === 0 && !inCheck(state)) return false;
    let hasResponse = false;
    for (const [, next] of successors(state, charge)) {
      hasResponse = true;
      if (plies === 0 || !wins(next, plies - 1)) return false;
    }
    return hasResponse || inCheck(state); // With no reply, only checkmate succeeds.
  }

  try {
    const roots = Array.from(successors(pos, charge));
    const shorter = roots.filter(([, next]) => wins(next, 2 * mateIn - 4)).map(([move]) => moveName(move));
    if (shorter.length) return { reason: 'shorter', keys: shorter, work };
    const keys = [];
    for (const [move, next] of roots) {
      if (wins(next, 2 * mateIn - 2)) keys.push(moveName(move));
      // Two keys already disprove uniqueness.
      if (keys.length === 2) return { reason: 'multiple', keys, work };
    }
    if (!keys.length) return { reason: 'none', keys, work };
    if (!analyse) return { reason: 'unique', keys, work };
    const [, afterKey] = roots.find(([move]) => moveName(move) === keys[0]);
    const variations = [];
    for (const [defence, next] of successors(afterKey, charge)) {
      const answers = [];
      for (const [answer, following] of successors(next, charge)) {
        if (wins(following, 2 * mateIn - 4)) answers.push(moveName(answer));
      }
      variations.push({ defence: moveName(defence), answers });
    }
    return { reason: 'unique', keys, work, variations };
  } catch (error) {
    if (error !== exhausted) throw error;
    return { reason: 'budget', keys: [], work };
  }
}
