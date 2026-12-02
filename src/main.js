import { shade, squareName, inCheck } from './engine.js';
import { describeBoard, loadCatalog, movesFor, pieceNames, tryMove, studyNotes } from './catalog.js';

import { Cabinet } from './live.js';
import { countLine, countParts } from './count-line.js';

export let cabinet;
export const selectedStudy = () => current?.id;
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

let slotSignature;
const slotNodes = new Map();
const tiers = new Map();

export function markerLabel(row) {
  if (!row) return 'Open';
  if (row.state === 'unavailable') return 'Unavailable on the desk';
  if (row.state === 'accepted') return 'Accepted · awaiting publication';
  if (row.state === 'claimed') return row.handle?.startsWith('~') ? `Claimed by ${row.handle}` : 'Claimed';
  return row.handle?.startsWith('~') ? `Being checked · ${row.handle}` : 'Being checked';
}

function paintWorkshop(slots, show) {
  byId('workshop').hidden = !show || !slots.length;
  if (!show) return;
  const signature = JSON.stringify([slots,[...cabinet.removed.keys()]]);
  if (signature !== slotSignature) {
    slotSignature = signature;
    const expanded = new Set([...slotNodes].filter(([,n]) => n.card.open).map(([id]) => id));
    const expandedNeeds = new Set([...slotNodes].filter(([,n]) => n.spec.open).map(([id]) => id));
    const openTiers = new Map([...tiers].map(([name,section]) => [name,section.open]));
    slotNodes.clear();
    tiers.clear();
    byId('slot-list').replaceChildren();
    for (const tier of ['starter', 'standard', 'showcase']) {
      const cohort = slots.filter(slot => slot.detail.tier === tier);
      if (!cohort.length) continue;
      const section = element('details', 'slot-tier');
      tiers.set(tier, section);
      section.dataset.tier = tier;
      section.append(element('summary', '', `${tier[0].toUpperCase() + tier.slice(1)} · ${cohort.length} slots`));
      section.open = openTiers.get(tier) ?? tier === 'starter';
      const cards = element('ul', 'slot-list');
      for (const {id,title,detail} of cohort) {
        const item = element('li');
        item.dataset.slot = id;
        item.id = id;
        const card = element('details', 'slot-card');
        card.open = expanded.has(id);
        const header = element('summary', 'slot-card-head');
        const heading = element('span');
        const status = element('span','slot-state');
        heading.append(element('span','card-meta', `${id.toUpperCase()} · ${tier}`),
          element('strong','card-title',title), status);
        const preview = cabinet.removed.has(id) ? './src/mark.svg' : detail.preview;
        header.append(thumbnail(preview, 'slot-plate'), heading);
        const effort = detail.effort;
        card.append(header, element('p', 'slot-summary', detail.summary),
          element('strong', 'effort', `${effort.minutes} min · ${effort.model} effort`),
          element('p', 'effort-why', effort.why));
        const spec = element('details', 'slot-needs');
        spec.open = expandedNeeds.has(id);
        spec.append(element('summary', '', 'Composition requirements'));
        const needs = element('ul');
        for (const line of detail.needs) needs.append(element('li', '', line));
        spec.append(needs);
        const how = element('p', 'how', 'How it works · Reserve this study, then give the brief to your agent to compose and check the position. Your name appears beside the playable study.');
        const add = element('a', 'slot-add', 'Claim this spot');
        card.append(spec, how, add);
        item.append(card);
        cards.append(item);
        slotNodes.set(id,{card,header,status,how,add,section,spec});
      }
      section.append(cards);
      byId('slot-list').append(section);
    }
  }
  let open = 0;
  for (const [id,{card,header,status,how,add}] of slotNodes) {
    const claimable = cabinet.canClaim(id);
    const row = cabinet.marker(id) ?? (claimable ? null : {state:'unavailable'});
    const label = markerLabel(row);
    if (label !== status.textContent) status.textContent = label;
    card.dataset.state = row?.state ?? 'open';
    header.title = label;
    if (!claimable && document.activeElement === add) header.focus({preventScroll:true});
    how.hidden = add.hidden = Boolean(row);
    if (claimable) {
      add.href = 'https://loopfunder.com/help-build/mate-cabinet?claim=' + id;
      open++;
    } else add.removeAttribute('href');
  }
  byId('slot-count').textContent = `${open} open`;
}

function paintShelf(outlines, arrivals, landings) {
  shelf.replaceChildren();
  links.clear();
  for (const entry of entries) {
    const li = element('li');
    const a = element('a', 'study-link');
    a.href = `#${entry.id}`;
    li.dataset.slot = entry.id;
    if (landings.has(entry.id)) li.className = 'arriving';
    if (current?.id === entry.id) a.setAttribute('aria-current','true');
    links.set(entry.id, a);
    const details = element('span', 'card-details');
    details.append(
      element('span', 'card-meta', `${entry.id} · ${entry.tier ?? 'study'}`),
      element('strong', 'card-title', entry.title),
      element('span', 'card-author', `By ${cabinet.byline(entry)}`),
      element('span', 'card-numbers', `Mate in ${entry.mate_in} · ${entry.pieces} pieces`),
    );
    const arrow = element('span', 'card-arrow', '↗');
    arrow.setAttribute('aria-hidden', 'true');
    const arrival = arrivals.get(entry.id);
    if (arrival) details.append(element('span', 'arrival-note', `Placed by ${cabinet.byline(entry)}`));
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
  for (const row of outlines) {
    const item = element('li','historical');
    item.dataset.slot = row.item_id;
    item.append(element('strong','card-title',row.title || row.item_id),
      element('span','card-meta',`${row.item_id} · Historical position`));
    shelf.append(item);
  }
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
  if (current === entry) return;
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
  byId('author').textContent = `By ${cabinet.byline(entry)}`;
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

// Replay uses the same playing table. Keep the solver's place when it returns.
export function saveTable() {
  const entry = current;
  const moveState = {selected, last, cursor, text:feedback.textContent, tone:feedback.dataset.tone,
    notes:byId('analysis').open, choices:[...promotion.children]};
  return {
    id:entry?.id,
    restore() {
      if (!entry || current?.id !== entry.id || current.fen !== entry.fen) return;
      selected = moveState.selected;
      last = moveState.last;
      redrawSelection();
      setCursor(moveState.cursor);
      say(moveState.text,moveState.tone);
      byId('analysis').open = moveState.notes;
      promotion.replaceChildren(...moveState.choices);
      promotion.hidden = !moveState.choices.length;
    },
  };
}

function openSlot({card,section,header}, focusHeader) {
  card.open = section.open = true;
  if (focusHeader) header.focus();
}

let pendingSlot;
function followHash() {
  const id = location.hash.slice(1);
  const entry = entries.find((candidate) => candidate.id === id);
  const slot = slotNodes.get(id);
  pendingSlot = entry || slot ? null : id;
  if (entry) showStudy(entry);
  else if (slot) openSlot(slot, true);
  else if (entries.length && (!current || id === '')) showStudy(entries.find(e => e.id === 'c036') ?? entries.find(e => e.tier === 'showcase') ?? entries[0]);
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

let shelfSignature;
let previousIds = new Set();

// One count line from the desk board (read with the activity); without it, only
// the built part shows. During a replay the shelf shows its own running total.
const words = {built_one:'study', built_many:'studies', item_one:'study slot', item_many:'study slots'};
const founders = new Set(['c001','c002','c003','c034','c035','c036']);
// The hero figure shows real built studies: contributors' newest first, then founding showcases.
let leadSignature;
function paintLead(visible) {
  const rank = {showcase:0, standard:1, starter:2, archive:3};
  const shown = [...visible].sort((a,b) => Number(founders.has(a.id)) - Number(founders.has(b.id)) ||
    (founders.has(a.id) ? (rank[a.tier] ?? 4) - (rank[b.tier] ?? 4) : 0) || b.id.localeCompare(a.id)).slice(0,6);
  const signature = JSON.stringify(shown.map(e => [e.id,e.title]));
  if (signature === leadSignature) return;
  leadSignature = signature;
  byId('lead-studies').replaceChildren(...shown.map(entry => {
    const li = element('li');
    const a = element('a');
    a.href = `#${entry.id}`;
    a.title = `${entry.id.toUpperCase()} · ${entry.title}`;
    const img = thumbnail(`thumbs/${entry.id}.svg`);
    img.loading = 'eager';
    img.alt = `${entry.title}, ${entry.id.toUpperCase()}`;
    a.append(img);
    li.append(a);
    return li;
  }));
}
function showCount(frame, visible, outlines) {
  const total = visible.length + outlines.length;
  byId('study-count').textContent = frame && !frame.end
    ? `${total} ${total === 1 ? 'study' : 'studies'}`
    : countLine(countParts(visible.map(e => e.id), cabinet.board ?? null, founders), words);
}

export function drawCabinet(frame = null, preferred, animate = true) {
  const visible = frame?.entries ?? cabinet.entries();
  const outlines = frame?.outlines ?? [];
  const arrivals = !frame || frame.end ? cabinet.arrivals : new Map();
  const signature = JSON.stringify([visible.map(({pos,moves,...study}) => study), outlines, [...arrivals]]);
  const focus = document.activeElement;
  const focusId = focus?.closest('[data-slot]')?.dataset.slot;
  const oldSlot = slotNodes.get(focusId);
  const tierFocus = focus?.matches('.slot-tier > summary') && focus.parentElement.dataset.tier;
  if (shelfSignature !== signature) {
    const landings = new Set(visible.filter(e => animate && shelfSignature && !previousIds.has(e.id)).map(e => e.id));
    previousIds = new Set(visible.map(e => e.id));
    shelfSignature = signature;
    entries = visible;
    paintShelf(outlines, arrivals, landings);
  }
  paintWorkshop(cabinet.listedSlots(), !frame || frame.end);
  showCount(frame, visible, outlines);
  if (!frame || frame.end) paintLead(visible);
  if (pendingSlot && pendingSlot === location.hash.slice(1) && slotNodes.has(pendingSlot)) {
    // A late board response can reveal the destination after the visitor has tabbed away.
    openSlot(slotNodes.get(pendingSlot), focus === document.body);
    pendingSlot = null;
  }
  const chosen = entries.find(e => e.id === preferred) ?? entries.find(e => e.id === current?.id) ??
    entries.find(e => e.id === location.hash.slice(1)) ?? entries.find(e => e.tier === 'showcase') ?? entries[0];
  if (chosen) {
    if (JSON.stringify(current) !== JSON.stringify(chosen)) showStudy(chosen);
    else {
      byId('author').textContent = 'By ' + cabinet.byline(chosen);
    }
  } else {
    current = null;
    byId('study').hidden = true;
    document.title = 'Mate Cabinet';
  }
  // A refresh may rebuild the workshop while a visitor is reading or about to claim.
  // Return to the same control when it still exists and the action remains available.
  if (focus && !focus.isConnected && document.activeElement === document.body) {
    let replacement;
    if (focusId) {
      const slot = slotNodes.get(focusId);
      replacement = links.get(focusId) ?? slot?.header;
      if (slot && focus === oldSlot?.add && !slot.add.hidden && slot.add.hasAttribute('href')) {
        replacement = slot.add;
      } else if (slot && focus === oldSlot?.spec.firstElementChild) {
        replacement = slot.spec.firstElementChild;
      }
    } else if (tierFocus) {
      replacement = tiers.get(tierFocus)?.firstElementChild;
    }
    if (focusId || tierFocus) (replacement ?? byId('replay-link')).focus({preventScroll:true});
  }
  loadStatus.dataset.state = cabinet.catalog.preview ? 'preview' : 'ready';
  loadStatus.textContent = frame && !entries.length ? 'No playable position at this point in the replay.' :
    cabinet.catalog.preview ? 'The full index is unavailable. Showing the available reference studies.' :
    entries.length ? '' : 'The shelves are empty. The first checked study will appear here, ready to play.';
  loadStatus.hidden = !loadStatus.textContent;
}

try {
  cabinet = new Cabinet(await loadCatalog());
  pendingSlot = location.hash.slice(1);
  drawCabinet(null, pendingSlot, false);
  window.addEventListener('hashchange', followHash);
  window.addEventListener('popstate', followHash);
} catch {
  loadStatus.replaceChildren(element('strong', '', 'The cabinet could not be opened.'), element('p', '', 'Your connection may have been interrupted.'));
  const retry = element('a', '', 'Try loading again');
  retry.href = location.href;
  retry.addEventListener('click', (event) => { event.preventDefault(); location.reload(); });
  loadStatus.append(retry);
}
