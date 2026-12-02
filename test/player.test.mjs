import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ui from '../src/catalog.js';

const fen = '1b6/Ppk5/8/1K6/1P6/3R4/8/8 w - - 0 1';
const study = { id: 'c003', title: 'A Knight at the Rim', author: '~curator', fen, mate_in: 3, pieces: 7, key: 'a7a8n' };
test('catalog validates the index, preserves authors and refuses malformed records', () => {
  const [entry] = ui.parseCatalog({ version: 1, studies: [study] });
  assert.equal(entry.author, '~curator');
  assert.equal(entry.pos.board.filter((p) => p !== '.').length, 7);
  for (const bad of [{ ...study, id: '../c003' }, { ...study, key: 'a7a8' }, { ...study, author: null }, { ...study, fen: 'invalid' }]) {
    assert.throws(() => ui.parseCatalog({ version: 1, studies: [bad] }));
  }
  assert.throws(() => ui.parseCatalog({ version: 1, studies: [study, study] }));
  assert.throws(() => ui.parseCatalog({ version: 2, studies: [] }));
});

test('promotion feedback distinguishes the four legal moves and their common destination', () => {
  const [entry] = ui.parseCatalog({ version: 1, studies: [study] });
  const candidate = ui.movesFor(entry, 48, 56);
  assert.equal(candidate.length, 4);
  assert.equal(ui.tryMove(entry, candidate.find((m) => m.promotion === 'n')).correct, true);
  assert.equal(ui.tryMove(entry, candidate.find((m) => m.promotion === 'q')).correct, false);
  assert.equal(ui.movesFor(entry, 48, 55).length, 0);
  assert.match(ui.describeBoard(entry.pos), /White:.*pawn a7.*Black:.*king c7/);
});

test('the static page connects the board, feedback and shelf without a CDN', () => {
  const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const html = read('index.html');
  assert.match(html, /name="viewport"/);
  assert.match(html, /id="board"[^>]*role="grid"/);
  assert.match(html, /id="feedback"[^>]*role="status"/);
  assert.match(html, /id="study-list"/);
  assert.ok(html.indexOf('id="study-heading"') < html.indexOf('id="board"'), 'the Tab order must reach the board after the heading');
  assert.match(html, /https:\/\/loopfunder\.com\/help-build\/mate-cabinet/);
  assert.ok(!/(?:src|href)="(?:https?:)?\/\/(?!loopfunder\.com\/help-build\/mate-cabinet)/.test(html));
  assert.ok(!/\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/.test(read('src/main.js')));
});

test('long contributor handles may wrap inside the study byline', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const byline = css.match(/\.byline\s*\{([^}]*)\}/)[1];
  assert.match(byline, /overflow-wrap:\s*anywhere/);
});

test('phone taps focus move feedback and keyboard moves focus the destination', async (t) => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const feedback = html.match(/<p id="feedback"[^>]*>/)[0];
  assert.match(feedback, /tabindex="-1"/);

  let focused;
  const created = [];
  const element = () => {
    const node = Object.assign(new EventTarget(), {
      dataset: {}, classList: { toggle() {} },
      children: [],
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      setAttribute() {},
      focus() { focused = this; },
    });
    created.push(node);
    return node;
  };
  const ids = new Map();
  const getElementById = (id) => {
    if (!ids.has(id)) ids.set(id, element());
    return ids.get(id);
  };
  Object.assign(globalThis, {
    document: { getElementById, createElement: element },
    location: { hash: '#c003' },
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: true }) }),
  });
  t.after(() => { delete globalThis.document; delete globalThis.location; delete globalThis.window; });
  const detail = {
    preview: 'thumbs/slot-c024.svg', tier: 'showcase',
    summary: 'Compose a mate in three around a knight flight.',
    effort: { minutes: 35, model: 'heavy', why: 'Trace every defence.' },
    needs: ['Show two continuations.'],
  };
  const slot = { id: 'c024', title: 'Knight flight', detail };
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    version: 1, studies: [study], slots: [slot],
  }));
  const { cabinet, drawCabinet } = await import('../src/main.js');
  cabinet.applyBoard({project:{slug:'mate-cabinet',state:'open'},items:[
    {item_id:'c024',slot_path:'studies/c024.json',state:'open'}]});
  drawCabinet();

  const [entry] = ui.parseCatalog({ version: 1, studies: [study] });
  assert.match(getElementById('key-note').textContent, /promotes a pawn to a knight from a7 to a8/);
  assert.match(getElementById('material-black').textContent, /bishop/);
  assert.ok(getElementById('reply-list').children.length);
  assert.equal(getElementById('analysis').open, false);
  const all = node => [node, ...node.children.flatMap(all)];
  const workshop = all(getElementById('slot-list'));
  for (const text of [detail.summary, detail.needs[0], detail.effort.why, '35 min · heavy effort', 'C024 · showcase']) {
    assert.ok(workshop.some(node => node.textContent === text), text);
  }
  assert.ok(workshop.some(node => node.src === detail.preview));
  assert.ok(workshop.some(node => node.textContent === 'Claim this spot' &&
    node.href === 'https://loopfunder.com/help-build/mate-cabinet?claim=c024'), 'claim opens the named composition slot');
  assert.ok(all(getElementById('study-list')).some(node => node.src === 'thumbs/c003.svg'));
  const move = entry.moves.find((candidate) => !candidate.promotion);
  const square = (sq) => created.find((node) => node.dataset.square === String(sq));
  const board = getElementById('board');
  for (const detail of [1, 0]) {
    for (const sq of [move.from, move.to]) {
      board.closest = () => square(sq);
      board.dispatchEvent(Object.assign(new Event('click'), { detail }));
    }
    assert.equal(focused, detail ? getElementById('feedback') : square(move.to));
  }
});

test('page assets and the missing-index fallback stay under the project directory', async (t) => {
  const page = new URL('https://example.test/cabinet/play/index.html#c003');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const [, relative] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = new URL(relative, page);
    if (url.origin === page.origin) assert.ok(url.pathname.startsWith('/cabinet/play/'), relative);
  }
  const studyDir = new URL('../studies/', import.meta.url);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL('.', url).href, studyDir.href);
    const file = url.pathname.split('/').at(-1);
    requests.push(file);
    if (file === 'index.json' || file === 'c035.json') return new Response(null, { status: 404 });
    return Response.json({ ...study, id: file.slice(0, -5) });
  });
  const catalog = await ui.loadCatalog();
  assert.equal(catalog.preview, true);
  assert.deepEqual(requests, ['index.json', 'c001.json', 'c002.json', 'c003.json', 'c034.json', 'c035.json', 'c036.json']);
  assert.deepEqual(catalog.entries.map((entry) => entry.id), ['c001', 'c002', 'c003', 'c034', 'c036']);
});
