import { loadIndex, validBrief } from './catalog.js';

export const project = 'mate-cabinet';
export const validSlot = id => typeof id === 'string' && /^c(?:00[1-9]|0[12]\d|03[0-6])$/.test(id);
const states = new Set(['claimed', 'submitted', 'checked', 'agreeing']);
export const validHandle = value => typeof value === 'string' && /^~?[a-z0-9][a-z0-9-]{0,38}$/i.test(value) ? value : '';
export const interval = 15000;

export async function readDesk(action, cursor, signal) {
  const url = new URL('https://loopfunder.com/api/desk');
  url.search = new URLSearchParams({action, project});
  if (cursor) url.searchParams.set('since', cursor);
  const timeout = AbortSignal.timeout(7000);
  const response = await fetch(url, {credentials:'omit', cache:'no-store',
    signal:signal ? AbortSignal.any([signal, timeout]) : timeout});
  if (!response.ok) throw Error('Desk unavailable');
  return response.json();
}

export class Cabinet {
  live = new Map();
  arrivals = new Map();
  removed = new Map();
  briefs = new Map();
  sequence = -1;
  failures = 0;
  retryAt = 0;
  briefRetryAt = 0;

  constructor(catalog) { this.publish(catalog); }

  publish(catalog, now = Date.now()) {
    const previous = new Map(this.catalog?.entries.map(e => [e.id, e]));
    const published = new Map(catalog.entries.map(e => [e.id, e]));
    for (const slot of catalog.slots) this.briefs.set(slot.id, slot);
    for (const id of previous.keys()) {
      if (!published.has(id) && !this.removed.has(id)) this.arrivals.delete(id);
    }
    for (const [id, fen] of this.removed) {
      const entry = published.get(id);
      if (!entry || (fen && entry.fen !== fen)) this.removed.delete(id);
      else if (!fen) this.removed.set(id,entry.fen);
    }
    for (const entry of catalog.entries) {
      if (this.catalog && !this.removed.has(entry.id) && !previous.has(entry.id) && !this.arrivals.has(entry.id)) {
        this.arrivals.set(entry.id, {handle:entry.author, at:new Date(now).toISOString()});
      }
    }
    this.catalog = catalog;
  }

  activity(page) {
    if (typeof page?.cursor !== 'string' || !Array.isArray(page.live) || !Array.isArray(page.events)) {
      throw Error('Missing activity');
    }
    const initial = this.cursor === undefined;
    this.cursor = page.cursor;
    this.live.clear();
    for (const row of page.live) {
      if (validSlot(row?.item_id) && states.has(row.state)) {
        this.live.set(row.item_id, {state:row.state, handle:validHandle(row.handle), at:row.since});
      }
    }
    for (const event of page.events) {
      if (!validSlot(event?.item_id) || !Number.isSafeInteger(event.seq) || event.seq <= this.sequence) continue;
      this.sequence = event.seq;
      if (event.kind === 'accepted') {
        // The initial history can span an older occupant and its replacement.
        if (initial) this.removed.delete(event.item_id);
        this.arrivals.set(event.item_id, {at:event.at, handle:validHandle(event.handle)});
      } else if (event.kind === 'removed') {
        this.arrivals.delete(event.item_id);
        const entry = this.catalog.entries.find(e => e.id === event.item_id);
        this.removed.set(event.item_id, entry?.fen ?? null);
      }
    }
  }

  entries() { return this.catalog.entries.filter(entry => !this.removed.has(entry.id)); }

  marker(id) {
    if (this.live.has(id)) return this.live.get(id);
    if (this.arrivals.has(id) && !this.entries().some(e => e.id === id)) {
      return {...this.arrivals.get(id), state:'accepted'};
    }
  }

  slots() {
    const slots = new Map(this.catalog.slots.map(slot => [slot.id,slot]));
    for (const id of this.removed.keys()) {
      if (this.briefs.has(id)) slots.set(id,this.briefs.get(id));
    }
    return [...slots.values()].sort((a,b) => a.id.localeCompare(b.id));
  }
}

// Read independently so a desk outage never suspends the Pages index.
// Apply a withdrawal to the old edition before installing a newer one.
export async function pollCabinet(world, {now = Date.now(), readIndex = loadIndex,
  readActivity = (cursor,signal) => readDesk('activity',cursor,signal),
  readBoard = signal => readDesk('board',null,signal), signal} = {}) {
  const due = now >= world.retryAt;
  const [activity, index] = await Promise.allSettled([
    due ? readActivity(world.cursor, signal) : null, readIndex(signal),
  ]);
  if (signal?.aborted) return;
  if (due) {
    try {
      if (activity.status !== 'fulfilled') throw Error('Unavailable');
      world.activity(activity.value);
      world.failures = world.retryAt = 0;
    } catch {
      world.live.clear();
      world.failures++;
      world.retryAt = now + interval * 2 ** Math.min(4, world.failures);
    }
  }
  if (index.status === 'fulfilled') world.publish(index.value, now);
  // On a cold visit the old index can list only the withdrawn study. Recover
  // its public brief until Pages publishes the reopened card and its sketch.
  const missing = [...world.removed.keys()].filter(id => !world.briefs.has(id) && Number(id.slice(1)) >= 4 && Number(id.slice(1)) <= 33);
  if (!missing.length || world.failures || now < world.briefRetryAt) return;
  world.briefRetryAt = now + 60000;
  try {
    const board = await readBoard(signal);
    if (signal?.aborted || board?.project?.slug !== project || !Array.isArray(board.items)) return;
    for (const {item_id:id,title,detail} of board.items) {
      const slot = {id,title,detail};
      if (missing.includes(id) && validBrief(slot)) world.briefs.set(id,slot);
    }
  } catch { /* The next published index also supplies the brief. */ }
}

export function planReplay(entries, timeline) {
  const steps = [], installed = new Set(), former = new Set();
  for (const row of timeline?.items ?? []) {
    if (!validSlot(row?.item_id) || !Number.isFinite(Date.parse(row.accepted_at))) continue;
    steps.push({row, date:row.accepted_at, time:Date.parse(row.accepted_at)});
    if (Number.isFinite(Date.parse(row.removed_at))) {
      steps.push({row, date:row.removed_at, time:Date.parse(row.removed_at), remove:true});
      former.add(row.item_id);
    } else installed.add(row.item_id);
  }
  for (const entry of entries) {
    if (!installed.has(entry.id)) steps.push({row:{item_id:entry.id, title:entry.title, handle:entry.author},
      date:null, time:former.has(entry.id) ? Infinity : -Infinity});
  }
  steps.sort((a,b) => a.time === b.time ? a.row.item_id.localeCompare(b.row.item_id) : a.time - b.time);
  const published = new Map(entries.map(e => [e.id,e]));
  return {
    length:steps.length, duration:Math.min(40000,steps.length*250),
    frame(position) {
      const stop = Math.max(0,Math.min(steps.length,Math.floor(position)));
      const visible = new Map();
      for (const {row,remove} of steps.slice(0,stop)) {
        if (!remove) visible.set(row.item_id,row);
        else if (visible.get(row.item_id) === row) visible.delete(row.item_id);
      }
      const last = steps[stop-1], end = stop === steps.length;
      const outlines = [...visible.values()].filter(row => row.removed_at || !published.has(row.item_id));
      return {end, last, date:last?.date,
        entries:end ? entries : entries.filter(e => visible.has(e.id) && !visible.get(e.id).removed_at),
        outlines:end ? [] : outlines};
    },
  };
}
