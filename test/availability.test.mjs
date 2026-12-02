import assert from 'node:assert/strict';
import test from 'node:test';
import { Cabinet, pollCabinet, contributorName } from '../src/live.js';
const ids = ['c004','c100','c299'];
const catalog = {entries:[],slots:ids.map(id => ({id}))};
const snapshot = states => ({project:{slug:'mate-cabinet',state:'open'},items:states.map(([id,state]) =>
  ({item_id:id,slot_path:'studies/'+id+'.json',state}))});

test('claim availability follows the board across import, stale data, closures and service loss',async()=>{
  const world=new Cabinet(catalog);
  let calls=0, board=snapshot([['c004','open']]);
  const poll=now=>pollCabinet(world,{now,readActivity:async()=>({cursor:'0',live:[],events:[]}),readIndex:async()=>catalog,
    readBoard:async()=>{calls++;return board}});
  assert.equal(world.canClaim('c100'), false);
  await poll(1000);
  assert.deepEqual(ids.map(id=>world.canClaim(id)), [true,false,false]);
  board=snapshot([['c004','claimed'],['c100','open'],['c299','open']]);
  await poll(2000);
  assert.equal(calls,1);
  await poll(62000);
  assert.deepEqual(ids.map(id=>world.canClaim(id)), [false,true,true]);
  world.activity({cursor:'2',live:[{item_id:'c100',state:'submitted'}],events:[]});
  assert.equal(world.canClaim('c100'),false);
  board.project.state='closed';await poll(123000);
  assert.ok(ids.every(id=>!world.canClaim(id)));
  board=null;await poll(184000);
  assert.ok(ids.every(id=>!world.canClaim(id)));
});
test('only confirmed GitHub identities receive the @ prefix',()=>{
  assert.equal(contributorName('sample','sample'),'@sample');
  assert.equal(contributorName('writer','sample'),'writer');
  assert.equal(contributorName('~desk-name'),'~desk-name');
  assert.equal(contributorName('Cabinet editors','Cabinet editors'),'Cabinet editors');
});

test('activity outage and backoff preserve a claim over a cached open board until a successful release', async () => {
  const world = new Cabinet(catalog);
  const live = [{item_id:'c299',state:'claimed',handle:'~reader'}];
  let rows = [], boardReads = 0;
  const poll = now => pollCabinet(world, {now, readIndex:async()=>catalog,
    readBoard:async()=>{ boardReads++; return snapshot([['c299','open']]); },
    readActivity:async()=>{ if (!rows) throw Error('503'); return {cursor:'1',events:[],live:rows}; }});
  await poll(0);
  assert.ok(world.canClaim('c299'));
  rows = live;
  await poll(15000);
  assert.equal(world.canClaim('c299'),false);
  rows = null;
  for (const now of [30000,45000]) {
    await poll(now);
    assert.equal(world.canClaim('c299'),false);
    assert.equal(world.marker('c299')?.handle,'~reader');
  }
  assert.equal(boardReads,1);
  rows = [];
  await poll(60000);
  assert.ok(world.canClaim('c299'));
});

test('a failed board read retires the offer but keeps the known brief for the focused reader',async()=>{
  const world=new Cabinet(catalog);
  const poll=(now,readBoard)=>pollCabinet(world,{now,readBoard,
    readIndex:async()=>catalog,readActivity:async()=>({cursor:'0',live:[],events:[]})});
  await poll(0,async()=>snapshot([['c299','open']]));
  await poll(60000,async()=>{throw Error('503')});
  assert.equal(world.canClaim('c299'),false);
  assert.deepEqual(world.listedSlots().map(s=>s.id),['c299']);
  await poll(120000,async()=>snapshot([]));
  assert.deepEqual(world.listedSlots(),[]);
});
