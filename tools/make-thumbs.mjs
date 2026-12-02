// Static cabinet plates. The little silhouettes are local vector drawings so the
// board still reads correctly on a device without a chess font.
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFen, squareName } from '../src/engine.js';
import { slotHints } from './desk-check/make-items.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
export const reserved = new Set(JSON.parse(readFileSync(join(root, 'desk/kit.json'), 'utf8')).seedIds);
const outlines = {
  k: '<path d="M8 1v4m-2-2h4M5 6q-5-3-3 2l3 4h6l3-4q2-5-3-2Q8 3 5 6Zm0 7h6l1 2H4Z"/>',
  q: '<path d="M2 4l4 3 2-5 2 5 4-3-3 8H5Zm3 9h6l1 2H4Z"/><circle cx="2" cy="3" r="1"/><circle cx="14" cy="3" r="1"/>',
  r: '<path d="M2 2h3v2h2V2h2v2h2V2h3v5l-3 2v3l2 3H3l2-3V9L2 7Z"/>',
  b: '<path d="M8 2Q2 7 5 10l1 2h4l1-2q3-3-3-8ZM5 13h6l2 2H3Z"/><path d="m9 5-2 3" fill="none"/>',
  n: '<path d="m5 2 3 1 2-2 1 4q3 3 2 8l1 2H3l1-3q4-2 5-6L6 9l-4 1-1-2 4-5Z"/><circle cx="6.5" cy="5" r=".5"/>',
  p: '<path d="M6 7a3 3 0 1 1 4 0q2 2 0 4l3 4H3l3-4q-2-2 0-4Z"/>',
};
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<','&lt;').replaceAll('>', '&gt;');
// A printer's specimen of the commissioned ensemble, with the lead shown in
// a medallion. The arrangement is typography and carries no board coordinates.
export function ensemblePlate(item) {
  const {material, lead, replies} = item.spec.theme;
  const caption = item.detail.tier.toUpperCase();
  const pieces = [...material].map((p, i) => {
    const x = 80 + (i - (material.length - 1) / 2) * 20;
    return `<g transform="translate(${x-8} 115)" fill="${p === p.toUpperCase() ? '#fff5db' : '#567764'}" stroke="#263c31">${outlines[p.toLowerCase()]}</g>`;
  });
  const marks = Array.from({length: replies}, (_, i) =>
    `<path transform="rotate(${360 * i / replies} 80 60)" d="M80 17v5"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="174" viewBox="0 0 160 174">
<title>${escape(item.title)}</title><desc>Material study for ${item.item_id}. The medallion shows the piece that plays the key.</desc>
<rect width="160" height="174" rx="3" fill="#273e32"/><rect x="7" y="7" width="146" height="140" fill="#e8ddbd"/>
<g stroke="#a08a5e" fill="none"><path d="M14 16h40m52 0h40M14 106h132"/><circle cx="80" cy="60" r="38"/><circle cx="80" cy="60" r="34"/>${marks.join('')}</g>
<g transform="translate(56 36) scale(3)" fill="#fff8e9" stroke="#354737" stroke-linejoin="round">${outlines[lead.toLowerCase()]}</g>
<g stroke-linejoin="round">${pieces.join('')}</g>
<g font-family="monospace" font-size="10" fill="#fff6dd"><text x="8" y="165">${caption}</text><text x="152" y="165" text-anchor="end">${replies} REPLIES</text></g></svg>\n`;
}

function plate(item, study) {
  const id = item.item_id;
  if (!study && item.spec.theme) return ensemblePlate(item);
  const placement = study
    ? parseFen(study.fen).board.flatMap((piece, sq) => piece === '.' ? [] : [piece + squareName(sq)])
    : slotHints[id];
  if (!placement?.length) throw new Error('Missing composition sketch for ' + id);
  const caption = study ? 'MATE IN ' + item.spec.mate_in : item.detail.tier.toUpperCase();
  const pieces = placement.map(([piece,file,rank]) => {
    const x = 8 + (file.charCodeAt(0) - 97) * 18;
    const y = 8 + (8 - Number(rank)) * 18;
    const white = piece === piece.toUpperCase();
    return `<g data-square="${file}${rank}" data-piece="${piece}" transform="translate(${x+1} ${y+1})" fill="${white ? '#fffbed' : '#20382e'}" stroke="${white ? '#273b30' : '#11261b'}">${outlines[piece.toLowerCase()]}</g>`;
  });
  const title = study ? study.title : 'Composition sketch';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="174" viewBox="0 0 160 174">
<title>${escape(title)} · ${id.toUpperCase()}</title>
<desc>${study ? 'Starting position' : 'Suggested piece placement'} with White at the bottom. ${placement.join(', ')}.</desc>
<defs><pattern id="board" x="8" y="8" width="36" height="36" patternUnits="userSpaceOnUse"><rect width="36" height="36" fill="${study ? '#f3ead3' : '#f2ebd9'}"/><path d="M18 0h18v18H18zM0 18h18v18H0z" fill="${study ? '#9dac96' : '#c1c5af'}"/></pattern></defs>
<rect width="160" height="174" rx="3" fill="#273e32"/>
<rect x="8" y="8" width="144" height="144" fill="url(#board)"/>
<g stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" opacity="${study ? 1 : 0.76}">${pieces.join('')}</g>
<g fill="#fff6dd" font-family="monospace" font-size="11"><text x="8" y="167">${id.toUpperCase()}</text><text x="152" y="167" text-anchor="end">${caption}</text></g>
</svg>\n`;
}

export function writePlates(dir, items, studies, { check = false } = {}) {
  if (!check) mkdirSync(dir, { recursive: true });
  const byId = new Map(studies.map(study => [study.id, study]));
  const wanted = new Map();
  for (const item of items) {
    const id = item.item_id;
    const study = byId.get(id);
    if (!study && reserved.has(id)) continue;
    const svg = plate(item, study);
    if (study) wanted.set(id + '.svg', svg);
    if (!study || item.detail.preview === `thumbs/slot-${id}.svg`) wanted.set('slot-' + id + '.svg', svg);
  }
  for (const [name, svg] of wanted) {
    const path = join(dir, name);
    if (existsSync(path) && readFileSync(path, 'utf8') === svg) continue;
    if (check) throw new Error(name + ' is out of date');
    writeFileSync(path, svg);
  }
  for (const file of readdirSync(dir)) {
    if (!/^(?:slot-)?c\d{3}\.svg$/.test(file) || wanted.has(file)) continue;
    if (check) throw new Error(file + ' is out of date');
    unlinkSync(join(dir, file));
  }
}

export function readItems() {
  const dir = join(root, 'desk/items');
  return readdirSync(dir).filter(file => /^c\d{3}\.json$/.test(file)).sort()
    .map(file => JSON.parse(readFileSync(join(dir,file), 'utf8')));
}

if (import.meta.main) {
  const items = readItems();
  const studies = items.flatMap(item => {
    const file = join(root, 'studies', basename(item.slot_path));
    return existsSync(file) ? [JSON.parse(readFileSync(file, 'utf8'))] : [];
  });
  writePlates(join(root, 'thumbs'), items, studies, {check: process.argv.includes('--check')});
}
