import test from 'node:test';
import assert from 'node:assert/strict';
import { presenceChannel, focusPoint, readVisitors } from '../src/presence.js';

test('project coordinates are portable between narrow and wide shelves and peers exclude self', () => {
  const point = focusPoint('c024', .25, .75);
  const peer = {key:'000000000001', ...point, handle:'guest'};
  const malformed = {key:'000000000003',x:NaN,y:Infinity};
  const own = {...peer,key:'000000000002'};
  const state = {enabled:true, count:3, selfKey:own.key, visitors:[peer,own,malformed]};
  assert.deepEqual(readVisitors(state).peers,[{id:'c024',x:.25,y:.75,label:'guest'}]);
  assert.deepEqual(readVisitors({...state,enabled:false}).peers,[]);
  assert.equal(readVisitors({...state,visitors:[{...peer,handle:'<img>',x:900,y:-300}]}).peers[0].label,'a visitor');
});

test('fake optional presence joins once, moves on focus and ignores callbacks after hiding', async () => {
  let opts, moves=[], leaves=0, last;
  const api = {async join(project,o){assert.equal(project,'mate-cabinet');opts=o;return {active:true};},
    move(p){moves.push(p);},leave(){leaves++;}};
  const channel = presenceChannel(state=>{last=state;}, async()=>api);
  await channel.enable(true);
  channel.move(focusPoint('c004'));
  assert.equal(moves[0].slot,'c004');
  opts.onChange({enabled:true,count:3,visitors:[]});
  assert.equal(last.count,3);
  await channel.enable(false);
  opts.onChange({enabled:true,count:10,visitors:[]});
  assert.equal(last.count,null);
  assert.equal(leaves,1);
  const offline = presenceChannel(()=>{},async()=>{throw Error('unavailable');});
  assert.equal(await offline.enable(true),false);
});
