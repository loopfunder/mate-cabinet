import { planReplay, readDesk, project, validHandle, contributorName } from './live.js';

const $ = id => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});

export function replayControls({entries, byline, draw, changeMode, reduced}) {
  const range = $('scrub'), play = $('play');
  let active = false, running = false, position = 0, generation = 0, frameId;
  let plan, historyRequest, source, elapsed, previous;

  function pause() {
    running = false;
    cancelAnimationFrame(frameId);
    play.textContent = plan && position === plan.length ? 'Play again' : 'Play';
  }
  function seek(step, animate = false) {
    position = step;
    const frame = plan.frame(step), last = frame.last;
    draw(frame, last && !last.remove ? last.row.item_id : undefined, animate);
    range.value = step;
    const total = frame.entries.length + frame.outlines.length;
    $('replay-count').textContent = `${total} ${total === 1 ? 'study' : 'studies'}`;
    $('replay-date').textContent = frame.date ? dateFormat.format(new Date(frame.date))+' UTC' :
      step ? 'Date unrecorded' : 'Before the first placement';
    const author = last?.row.handle === 'Cabinet editors' ? last.row.handle : validHandle(last?.row.handle);
    const exhibit = last && !last.row.removed_at && frame.entries.find(entry => entry.id === last.row.item_id);
    const credit = exhibit ? byline(exhibit,last.date ? author : undefined) : contributorName(author,author);
    const placed = credit ? 'Placed by '+credit : 'Placed';
    const event = last ? [last.row.title || last.row.item_id, last.remove ? 'Removed' : placed].join(' · ') : '';
    const note = source?.truncated ? 'Partial history' : !source ? 'Published order only' : '';
    $('replay-event').textContent = [event, frame.end ? 'Present cabinet' : '', note].filter(Boolean).join(' · ');
    range.setAttribute('aria-valuetext',[$('replay-date').textContent,$('replay-count').textContent,$('replay-event').textContent].join(', '));
  }
  function tick(now) {
    if (!running) return;
    elapsed += Math.max(0,now-previous) * Number($('speed').value);
    previous = now;
    const next = Math.min(plan.length,Math.floor(elapsed * plan.length / plan.duration));
    if (next !== position) seek(next,true);
    if (next === plan.length) pause();
    else frameId = requestAnimationFrame(tick);
  }
  function start() {
    if (!plan?.length) return;
    if (position === plan.length) seek(0);
    elapsed = position * plan.duration / plan.length;
    previous = performance.now();
    running = true;
    play.textContent = 'Pause';
    frameId = requestAnimationFrame(tick);
  }
  async function setMode(next, focus) {
    if (next === active) return;
    const turn = ++generation;
    active = next;
    plan = null;
    pause();
    $('replay-panel').hidden = $('back-live').hidden = !active;
    $('replay-link').hidden = $('happening').hidden = $('visitors').hidden = active;
    $('cabinet-heading').textContent = active ? 'Mate Cabinet replay' : 'Study index';
    changeMode(active);
    if (focus) $(active ? 'back-live' : 'replay-link').focus();
    if (!active) return;
    range.disabled = play.disabled = true;
    $('replay-date').textContent = 'Opening history…';
    $('replay-count').textContent = $('replay-event').textContent = '';
    draw({entries:[],outlines:[]},undefined,false);
    historyRequest ??= readDesk('timeline').then(data => data?.project === project && Array.isArray(data.items) ? data : null).catch(()=>null);
    source = await historyRequest;
    if (turn !== generation) return;
    plan = planReplay(entries(),source);
    range.max = plan.length;
    range.disabled = play.disabled = !plan.length;
    seek(0);
    if (!reduced.matches && !document.hidden) start();
  }

  const sync = (focus=false) => setMode(new URLSearchParams(location.search).get('replay') === '1',focus);
  function navigate(next) {
    const url = new URL(location.href);
    if (next) url.searchParams.set('replay','1');
    else url.searchParams.delete('replay');
    history.pushState(null,'',url);
    void sync(true);
  }
  $('replay-link').onclick = event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(true);
  };
  $('back-live').onclick = () => navigate(false);
  play.onclick = () => running ? pause() : start();
  range.oninput = () => { seek(range.valueAsNumber); pause(); };
  window.addEventListener('popstate',() => sync(true));
  document.addEventListener('visibilitychange',() => { if (document.hidden) pause(); });
  reduced.addEventListener('change',() => { if (reduced.matches) pause(); });
  return {sync, get active() { return active; }};
}
