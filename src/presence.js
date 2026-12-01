import { project, validSlot, validHandle } from './live.js';

const bounded = n => Math.max(0, Math.min(.999,n));
const empty = () => ({count:null, peers:[]});

// Six rows of six permanent cabinet numbers, independent of responsive layout.
export function focusPoint(slot, x = .5, y = .5) {
  if (!validSlot(slot) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const index = Number(slot.slice(1)) - 1;
  return {slot, x:index % 6 + bounded(x), y:Math.floor(index / 6) + bounded(y)};
}

export function readVisitors(state) {
  if (!state?.enabled || !Array.isArray(state.visitors)) return empty();
  const peers = [];
  for (const peer of state.visitors.slice(0,50)) {
    if (!peer || peer.key === state.selfKey || !Number.isFinite(peer.x) || !Number.isFinite(peer.y)) continue;
    const col = Math.min(5,Math.max(0,Math.floor(peer.x)));
    const row = Math.min(5,Math.max(0,Math.floor(peer.y)));
    const id = validSlot(peer.slot) ? peer.slot : 'c'+String(1 + row*6 + col).padStart(3,'0');
    const origin = focusPoint(id,0,0);
    peers.push({id, x:bounded(peer.x-origin.x), y:bounded(peer.y-origin.y), label:validHandle(peer.handle) || 'a visitor'});
  }
  return {peers, count:Number.isSafeInteger(state.count) && state.count >= 0 ? state.count : null};
}

export function presenceChannel(update, load = () => import('https://loopfunder.com/js/world-presence.js')) {
  let generation = 0, channel, pending = Promise.resolve(), last = -Infinity, timer, point;
  function flush() {
    clearTimeout(timer);
    if (!point || !channel) return;
    last = performance.now();
    try { Promise.resolve(channel.move(point)).catch(()=>{}); } catch {}
    point = null;
  }
  return {
    enable(enabled) {
      const turn = ++generation;
      clearTimeout(timer);
      point = null;
      last = -Infinity;
      const prior = channel;
      channel = null;
      update(empty());
      pending = pending.then(async () => {
        try {
          await prior?.leave();
          if (!enabled || generation !== turn) return false;
          const mod = await load();
          if (generation !== turn) return false;
          const api = mod.createPresence?.() ?? mod;
          const session = await api.join(project,{onChange:state => {
            if (generation === turn) update(readVisitors(state));
          }});
          if (session === false || session?.active === false) return false;
          const joined = typeof session?.move === 'function' ? session : api;
          if (generation !== turn) { await joined.leave(); return false; }
          channel = joined;
          flush();
          return true;
        } catch { return false; }
      });
      return pending;
    },
    move(next) {
      if (!next) return;
      point = next;
      if (!channel) return;
      const wait = 200 - (performance.now()-last);
      if (wait <= 0) flush();
      else { clearTimeout(timer); timer=setTimeout(flush,wait); }
    },
  };
}
