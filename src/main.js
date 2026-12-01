import { shade, squareName, inCheck } from './engine.js';
import { describeBoard, loadCatalog, movesFor, pieceNames, tryMove, studyNotes } from './catalog.js';

const byId = (id) => document.getElementById(id);
const board = byId('board');
const promotion = byId('promotion');
const feedback = byId('feedback');
const shelf = byId('study-list');
const loadStatus = byId('load-status');
const figures = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟︎' };
const isWhite = (p) => p !== '.' && p === p.toUpperCase();

let entries = [], current, selected = null, last = null, cursor = 0;
let squares = [];
const links = new Map();

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}

function glyph(piece) {
  if (piece === '.') return null;
  const el = element('span', isWhite(piece) ? 'piece white' : 'piece black', figures[piece.toLowerCase()]);
  el.setAttribute('aria-hidden', 'true');
  return el;
}

function thumbnail(path, className = 'thumbnail') {
  const img = element('img', className);
  img.src = path;
  img.alt = '';
  img.loading = 'lazy';
  img.width = 160;
  img.height = 174;
  return img;
}

function paintWorkshop(slots) {
  if (!slots.length) return;
  byId('workshop').hidden = false;
  byId('slot-count').textContent = `${slots.length} open`;
  for (const tier of ['starter', 'standard', 'showcase']) {
    const section = element('details', 'slot-tier');
    const cohort = slots.filter(slot => slot.detail.tier === tier);
    if (!cohort.length) continue;
    section.append(element('summary', '', `${tier[0].toUpperCase() + tier.slice(1)} · ${cohort.length} slots`));
    section.open = tier === 'starter';
    const cards = element('ul', 'slot-list');
    for (const { id, title, detail } of cohort) {
      const card = element('li', 'slot-card');
      const header = element('div', 'slot-card-head');
      const heading = element('div');
      heading.append(element('p', 'card-meta', `${id.toUpperCase()} · ${tier}`), element('h3', '', title));
      header.append(thumbnail(detail.preview, 'slot-plate'), heading);
      card.append(header, element('p', 'slot-summary', detail.summary),
        element('strong', 'effort', `${detail.effort.minutes} min · ${detail.effort.model} model`),
        element('p', 'effort-why', detail.effort.why));
      const spec = element('details', 'slot-needs');
      spec.append(element('summary', '', 'Composition requirements'));
      const needs = element('ul');
      for (const line of detail.needs) needs.append(element('li', '', line));
      spec.append(needs);
      const add = element('a', 'slot-add', 'Add this piece with your own agent');
      add.href = 'https://loopfunder.com/help-build/mate-cabinet';
      card.append(spec, add);
      cards.append(card);
    }
    section.append(cards);
    byId('slot-list').append(section);
  }
}

function paintShelf() {
  for (const entry of entries) {
    const li = element('li');
    const a = element('a', 'study-link');
    a.href = `#${entry.id}`;
    links.set(entry.id, a);
    const details = element('span', 'card-details');
    details.append(
      element('span', 'card-meta', `${entry.id} · ${entry.tier ?? 'study'}`),
      element('strong', 'card-title', entry.title),
      element('span', 'card-author', `By ${entry.author}`),
      element('span', 'card-numbers', `Mate in ${entry.mate_in} · ${entry.pieces} pieces`),
    );
    const arrow = element('span', 'card-arrow', '↗');
    arrow.setAttribute('aria-hidden', 'true');
    a.append(thumbnail(`thumbs/${entry.id}.svg`), details, arrow);
    li.append(a);
    shelf.append(li);
    a.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (location.hash !== a.hash) history.pushState(null, '', a.hash);
      showStudy(entry);
      byId('study-heading').focus();
      byId('study').scrollIntoView({ block: 'start' });
    });
  }
  byId('study-count').textContent = `${entries.length} ${entries.length === 1 ? 'study' : 'studies'}`;
}

function setCursor(square, focus = false) {
  squares[cursor]?.setAttribute('tabindex', '-1');
  cursor = square;
  squares[cursor]?.setAttribute('tabindex', '0');
  if (focus) squares[cursor]?.focus();
}

function redrawSelection() {
  const targets = new Set(selected === null ? [] : movesFor(current, selected).map((m) => m.to));
  for (const [sq, button] of squares.entries()) {
    const text = button.dataset.description;
    button.classList.toggle('selected', sq === selected);
    button.classList.toggle('target', targets.has(sq));
    button.classList.toggle('played', last !== null && (last.from === sq || last.to === sq));
    button.setAttribute('aria-label', targets.has(sq) ? `${text}, legal destination` : text);
    button.setAttribute('aria-pressed', sq === selected ? 'true' : 'false');
  }
}

function say(text, tone = '') {
  feedback.textContent = text;
  feedback.dataset.tone = tone;
}

function clearPromotion() {
  promotion.hidden = true;
  promotion.replaceChildren();
}

function submitMove(move, pointerClick) {
  clearPromotion();
  const result = tryMove(current, move);
  selected = null;
  last = move;
  redrawSelection();
  const action = `${squareName(move.from)} to ${squareName(move.to)}${move.promotion ? `, promotes to ${pieceNames[move.promotion]}` : ''}`;
  say(result.correct
    ? `${action} is the key. White can force mate in ${current.mate_in}.`
    : `${action} is legal. Try a different move to force mate in ${current.mate_in}.`,
  result.correct ? 'success' : 'retry');
  const focusFeedback = pointerClick && window.matchMedia('(max-width: 740px)').matches;
  setCursor(move.to, !focusFeedback);
  if (focusFeedback) feedback.focus();
}

function selectSquare(sq, pointerClick) {
  setCursor(sq);
  clearPromotion();
  if (selected === sq) {
    selected = null;
    say('Selection cleared. White to move.');
  } else if (isWhite(current.pos.board[sq])) {
    last = null;
    selected = sq;
    const moves = movesFor(current, sq);
    say(moves.length ? `${squareName(sq)} selected. Choose a destination.` : `No legal move from ${squareName(sq)}. Choose another White piece.`);
  } else if (selected !== null) {
    const moves = movesFor(current, selected, sq);
    if (moves.length === 1) {
      submitMove(moves[0], pointerClick);
      return;
    }
    if (moves.length > 1) {
      for (const move of moves) {
        const button = element('button', 'outline-button', pieceNames[move.promotion]);
        button.type = 'button';
        button.addEventListener('click', (event) => submitMove(move, event.detail > 0));
        promotion.append(button);
      }
      promotion.hidden = false;
      promotion.querySelector('button').focus();
      say('Choose a promotion piece.');
    } else {
      say(`${squareName(sq)} is an illegal destination. Choose a marked square.`, 'retry');
    }
  } else {
    say('Select a White piece first.');
  }
  redrawSelection();
}

function paintBoard(pos) {
  board.replaceChildren();
  squares = [];
  for (let r = 7; r >= 0; r--) {
    const row = element('div', 'board-row');
    row.setAttribute('role', 'row');
    for (let f = 0; f < 8; f++) {
      const sq = r * 8 + f;
      const p = pos.board[sq];
      const cell = element('div', 'cell');
      cell.setAttribute('role', 'gridcell');
      const button = element('button', `square ${shade(sq) ? 'light' : 'dark'}`);
      button.type = 'button';
      button.dataset.square = String(sq);
      button.dataset.description = `${squareName(sq)}, ${p === '.' ? 'empty' : `${isWhite(p) ? 'White' : 'Black'} ${pieceNames[p.toLowerCase()]}`}`;
      button.tabIndex = -1;
      const piece = glyph(p);
      if (piece) button.append(piece);
      if (f === 0) button.append(element('span', 'axis rank', String(r + 1)));
      if (r === 0) button.append(element('span', 'axis file', squareName(sq)[0]));
      cell.append(button);
      row.append(cell);
      squares[sq] = button;
    }
    board.append(row);
  }
}

function reset() {
  clearPromotion();
  selected = null;
  last = null;
  redrawSelection();
  setCursor(current.moves[0].from);
  say(inCheck(current.pos) ? 'White to move and in check.' : 'White to move.');
}

function showStudy(entry) {
  if (current?.id === entry.id) return;
  links.get(current?.id)?.removeAttribute('aria-current');
  current = entry;
  links.get(entry.id)?.setAttribute('aria-current', 'true');
  document.title = `${entry.title} · Mate Cabinet`;
  byId('study-id').textContent = entry.id.toUpperCase();
  byId('study-source').href = `./studies/${entry.id}.json`;
  byId('copy-link').textContent = 'Copy link';
  byId('share-url').hidden = true;
  byId('share-status').textContent = '';
  byId('study-heading').textContent = entry.title;
  byId('stipulation').textContent = `Mate in ${entry.mate_in}`;
  byId('author').textContent = `By ${entry.author}`;
  byId('pieces').textContent = `${entry.pieces} pieces`;
  byId('board-description').textContent = describeBoard(entry.pos);
  const notes = studyNotes(entry);
  byId('material-white').textContent = notes.white;
  byId('material-black').textContent = notes.black;
  byId('study-choices').textContent = `White has ${entry.moves.length} legal first moves. Only one forces mate in ${entry.mate_in}.`;
  byId('analysis').open = false;
  byId('key-note').textContent = notes.note;
  byId('replies-label').textContent = `Black has ${notes.replies.length} legal ${notes.replies.length === 1 ? 'reply' : 'replies'} after the key.`;
  const ledger = byId('reply-list');
  ledger.replaceChildren();
  for (const reply of notes.replies) {
    const variation = entry.variations?.find(line => line.defence === reply);
    const line = variation?.answers?.length ? `${reply} → ${variation.answers.join(' or ')}` : reply;
    ledger.append(element('li', '', line));
  }
  byId('reply-guide').hidden = !entry.variations?.length;
  paintBoard(entry.pos);
  reset();
  byId('study').hidden = false;
}

function followHash() {
  const id = location.hash.slice(1);
  const entry = entries.find((candidate) => candidate.id === id);
  if (entry) showStudy(entry);
  else if (!current || id === '') showStudy(entries.find(e => e.id === 'c036') ?? entries.find(e => e.tier === 'showcase') ?? entries[0]);
}

board.addEventListener('click', (event) => {
  const button = event.target.closest('[data-square]');
  if (button) selectSquare(Number(button.dataset.square), event.detail > 0);
});
board.addEventListener('focusin', (event) => {
  const value = event.target.dataset.square;
  if (value !== undefined) setCursor(Number(value));
});
board.addEventListener('keydown', (event) => {
  let next = cursor;
  if (event.key === 'ArrowLeft' && (cursor & 7) > 0) next--;
  else if (event.key === 'ArrowRight' && (cursor & 7) < 7) next++;
  else if (event.key === 'ArrowUp' && cursor < 56) next += 8;
  else if (event.key === 'ArrowDown' && cursor >= 8) next -= 8;
  else if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  setCursor(next, true);
});
byId('study').addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || selected === null) return;
  event.preventDefault();
  const focus = selected;
  reset();
  setCursor(focus, true);
});
byId('reset').addEventListener('click', () => {
  reset();
  setCursor(cursor, true);
});

byId('copy-link').addEventListener('click', async () => {
  const entry = current;
  const url = new URL(`#${entry.id}`, location.href).href;
  try {
    await navigator.clipboard.writeText(url);
    if (entry !== current) return;
    byId('copy-link').textContent = 'Link copied';
    byId('share-url').hidden = true;
    byId('share-status').textContent = `Copied the link to ${entry.title}.`;
  } catch {
    if (entry !== current) return;
    const field = byId('share-url');
    field.value = url;
    field.hidden = false;
    field.focus();
    field.select();
    byId('share-status').textContent = 'Automatic copying is unavailable. Copy the selected study link.';
  }
});

try {
  const catalog = await loadCatalog();
  entries = catalog.entries;
  entries.sort((a, b) => Number(b.tier === 'showcase') - Number(a.tier === 'showcase'));
  paintShelf();
  paintWorkshop(catalog.slots);
  if (entries.length) {
    followHash();
    window.addEventListener('hashchange', followHash);
    window.addEventListener('popstate', followHash);
  }
  loadStatus.dataset.state = catalog.preview ? 'preview' : 'ready';
  loadStatus.textContent = catalog.preview ? 'The full index is unavailable. Showing the available reference studies.' : entries.length ? '' : 'The shelves are empty. The first checked study will appear here, ready to play.';
  loadStatus.hidden = !loadStatus.textContent;
} catch {
  loadStatus.replaceChildren(element('strong', '', 'The cabinet could not be opened.'), element('p', '', 'Your connection may have been interrupted.'));
  const retry = element('a', '', 'Try loading again');
  retry.href = location.href;
  retry.addEventListener('click', (event) => { event.preventDefault(); location.reload(); });
  loadStatus.append(retry);
}
