import { cabinet, drawCabinet, markerLabel, selectedStudy, saveTable } from './main.js';
import { interval, pollCabinet } from './live.js';
import { replayControls } from './replay.js';
import { focusPoint, presenceChannel } from './presence.js';

const $ = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function relative(at) {
  const seconds = Math.max(0,(Date.now()-Date.parse(at))/1000);
  if (!Number.isFinite(seconds)) return 'Date unrecorded';
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return Math.floor(seconds/60)+' min ago';
  if (seconds < 86400) return Math.floor(seconds/3600)+' h ago';
  return Math.floor(seconds/86400)+' d ago';
}

function happening() {
  let previous = new Map(), previousText;
  return () => {
    const published = cabinet.entries();
    const rows = [];
    for (const slot of cabinet.slots()) {
      const row = cabinet.marker(slot.id);
      if (row) rows.push({id:slot.id,title:slot.title,status:markerLabel(row),at:row.at});
    }
    const arrivals = published.map(entry => {
      const arrival = cabinet.arrivals.get(entry.id);
      return {id:entry.id,title:entry.title,status:'Placed by '+cabinet.byline(entry),at:arrival?.at};
    });
    arrivals.sort((a,b) => (Date.parse(b.at)||0) - (Date.parse(a.at)||0));
    rows.push(...arrivals.slice(0,5));
    const changes = [];
    const next = new Map();
    const lines = rows.map(row => {
      const label = row.title+' · '+row.status;
      next.set(row.id,label);
      if (previous.get(row.id) !== label) changes.push(label);
      return label+' · '+relative(row.at);
    });
    for (const id of previous.keys()) {
      if (!next.has(id) && cabinet.canClaim(id)) {
        changes.push(id.toUpperCase()+' · Slot reopened');
      }
    }
    if (!lines.length) lines.push('Waiting for the first placement.');
    if (lines.join('\n') !== previousText) {
      $('activity-list').replaceChildren(...lines.map(line => {
        const li = document.createElement('li');
        li.textContent = line;
        return li;
      }));
      previousText = lines.join('\n');
    }
    if (changes.length) $('activity-changes').textContent = changes.join('. ');
    previous = next;
  };
}

function mount() {
  const strip = happening();
  let visitorsWanted = !reduced.matches, enabled, active = false, away = false;
  let state = {peers:[],count:null}, request, timer, savedTable, presenceRevision = 0;
  function paintVisitors() {
    for (const dot of document.querySelectorAll('.visitor-dot')) dot.remove();
    $('people-count').textContent = state.count === null ? '' : state.count+(state.count === 1 ? ' person here' : ' people here');
    for (const peer of state.peers) {
      const slot = document.querySelector(`[data-slot="${peer.id}"]`);
      if (!slot) continue;
      const dot = document.createElement('span');
      dot.className = 'visitor-dot';
      dot.setAttribute('role','img');
      dot.setAttribute('aria-label',peer.label+' at '+peer.id);
      dot.title = peer.label;
      dot.style.left = (5+peer.x*90)+'%';
      dot.style.top = (5+peer.y*90)+'%';
      slot.append(dot);
    }
  }
  const visitors = presenceChannel(next => { state=next; paintVisitors(); });
  function syncVisitors() {
    const next = visitorsWanted && !active && !document.hidden && !away;
    if (enabled === next) return;
    enabled = next;
    const revision = ++presenceRevision;
    const button = $('visitors');
    button.setAttribute('aria-pressed',String(next));
    button.textContent = next ? 'Hide visitors' : 'Show visitors';
    void visitors.enable(next).then(ok => {
      if (next && revision === presenceRevision && !ok) {
        visitorsWanted = false;
        syncVisitors();
      }
    });
  }
  function reportPoint(event) {
    if (!enabled) return;
    const slot = event.target.closest('[data-slot]');
    const target = slot ?? event.target.closest('#board');
    if (!target) return;
    const id = slot?.dataset.slot ?? selectedStudy();
    if (event.type === 'focusin') visitors.move(focusPoint(id));
    else {
      const rect = target.getBoundingClientRect();
      visitors.move(focusPoint(id,(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height));
    }
  }
  document.addEventListener('pointermove',reportPoint,{passive:true});
  document.addEventListener('focusin',reportPoint);
  $('visitors').onclick = () => { visitorsWanted = !visitorsWanted; syncVisitors(); };
  reduced.addEventListener('change',() => { visitorsWanted = !reduced.matches; syncVisitors(); });

  async function refresh() {
    if (request || active || document.hidden || away) return;
    const batch = new AbortController();
    request = batch;
    const start = Date.now();
    try {
      await pollCabinet(cabinet,{signal:batch.signal, onChange:drawCabinet});
      if (batch.signal.aborted) return;
      drawCabinet();
      strip();
      paintVisitors();
    } finally {
      if (request === batch) {
        request = null;
        timer = setTimeout(refresh,Math.max(0,interval-(Date.now()-start)));
      }
    }
  }
  function sync() {
    clearTimeout(timer);
    if (active || document.hidden || away) { request?.abort(); request = null; }
    else void refresh();
    syncVisitors();
  }
  const replay = replayControls({entries:() => cabinet.entries(),byline:(entry,handle) => cabinet.byline(entry,handle),reduced,
    draw(frame, preferred, animate) {
      drawCabinet(frame, frame.end ? savedTable.id : preferred, animate);
      if (frame.end) savedTable.restore();
    },
    changeMode(next) {
      active = next;
      if (active) savedTable = saveTable();
      else {
        drawCabinet(null,savedTable.id,false);
        savedTable.restore();
        strip();
      }
      sync();
    }});
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('pagehide',() => { away=true; sync(); });
  window.addEventListener('pageshow',() => { if (away) { away=false; sync(); } });
  strip();
  void replay.sync();
  sync();
}

if (cabinet) mount();
else document.querySelector('.cabinet-tools').hidden = true;
