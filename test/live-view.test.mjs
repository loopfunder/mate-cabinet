import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Cabinet, planReplay, pollCabinet } from '../src/live.js';

const {accept,remove,history} = JSON.parse(readFileSync(new URL('./fixtures/cabinet-activity.json',import.meta.url)));
const study = {id:'c004', title:'Published title', fen:'published position', author:'~author'};
const slot = {id:'c004',title:accept.title};
const empty = {entries:[],slots:[slot]}, built = {entries:[study],slots:[]};
const page = (live=[],events=[]) => ({cursor:String(events.at(-1)?.seq ?? 0),live,events});

test('live snapshots mark claims and checks, then release and rejection reopen the slot', () => {
  const world = new Cabinet(empty);
  for (const state of ['claimed','submitted','checked','agreeing']) {
    world.activity(page([{item_id:slot.id,state,handle:accept.handle,since:accept.at}]));
    assert.equal(world.marker(slot.id).state,state);
    assert.equal(world.marker(slot.id).handle,accept.handle);
  }
  for (const [i,kind] of ['released','rejected'].entries()) {
    world.activity(page([{item_id:slot.id,state:'claimed'}]));
    world.activity(page([],[{...accept,seq:i+1,kind}]));
    assert.equal(world.marker(slot.id),undefined);
  }
});

test('placement waits for published chess data and withdrawal masks a lagging index', () => {
  const world = new Cabinet(empty);
  world.activity(page([],[accept]));
  assert.equal(world.marker(slot.id).state,'accepted');
  assert.deepEqual(world.entries(),[]);
  world.publish(built);
  assert.deepEqual(world.entries(),[study]);
  assert.equal(world.arrivals.get(slot.id).handle,'~pilot-builder');
  world.activity(page([],[remove]));
  world.publish(built);
  assert.deepEqual(world.entries(),[]);
  world.activity(page([],[accept])); // overlapping old page
  assert.equal(world.marker(slot.id),undefined);
  world.publish(empty);
  world.publish(built,12345);
  assert.deepEqual(world.entries(),[study]);
  assert.equal(Date.parse(world.arrivals.get(slot.id).at),12345);
});

test('desk failure clears live markers, backs off and keeps refreshing published positions', async () => {
  const world = new Cabinet(empty);
  world.activity(page([{item_id:slot.id,state:'claimed'}]));
  let requests=0, reads=0;
  const options={readBoard:async()=>null,now:1000,readActivity:async()=>{requests++;throw Error('offline');},
    readIndex:async()=>{reads++;return built;}};
  await pollCabinet(world,options);
  await pollCabinet(world,{...options,now:16000});
  assert.equal(requests,1);
  assert.equal(reads,2);
  assert.equal(world.marker(slot.id),undefined);
  assert.deepEqual(world.entries(),[study]);
  await pollCabinet(world,{...options,now:32000,readIndex:async()=>{throw Error('offline');},
    readActivity:async()=>{requests++;return page();}});
  assert.equal(requests,2);
  assert.deepEqual(world.entries(),[study]);
});

test('replay leaves a removed occupant out, plays the refill as an arrival and restores the exact shelf', () => {
  const seed = {id:'c001',title:'Reference'};
  const latest = {...history.items[0],accepted_at:'2026-12-02T00:00:00Z',removed_at:null};
  const plan = planReplay([study,seed],{...history,items:[latest,...history.items]});
  assert.equal(plan.length,2);
  assert.deepEqual(plan.frame(0).entries,[]);
  assert.deepEqual(plan.frame(1).entries,[seed]);
  for (let i = 0; i <= plan.length; i++) {
    assert.deepEqual(plan.frame(i).outlines,[]);
    assert.equal(plan.frame(i).last?.row.removed_at ?? null,null);
  }
  assert.deepEqual(plan.frame(2).entries,[study,seed]);
  assert.equal(plan.frame(2).date,latest.accepted_at);
  assert.ok(plan.duration<=Math.min(40000,plan.length*250));
  assert.deepEqual(planReplay([study],null).frame(1).entries,[study]);
});

test('first activity page can include both a former removal and the acceptance already on the shelf', () => {
  const world = new Cabinet(built);
  world.activity(page([],[remove,{...accept,seq:90}]));
  world.publish(built);
  assert.deepEqual(world.entries(),[study]);
});

test('concurrent removal hides a stale incoming index even when the previous index was empty', async () => {
  const world = new Cabinet(empty);
  await pollCabinet(world,{readActivity:async()=>page([],[remove]),readIndex:async()=>built,readBoard:async()=>null});
  assert.deepEqual(world.entries(),[]);
  assert.deepEqual(world.slots(),[slot]);
});

test('cold withdrawal recovers the named public brief while Pages still carries the old position', async () => {
  const world = new Cabinet(built);
  const detail = {tier:'starter',effort:{minutes:5,model:'light',why:'Follow both replies.'},
    preview:'thumbs/slot-c004.svg',summary:'Compose the position.',needs:['Two replies']};
  let reads=0;
  const readBoard=async()=>{reads++;return {project:{slug:'mate-cabinet',state:'open'},items:[
    {item_id:'c004',slot_path:'studies/c004.json',title:slot.title,detail,state:'open'},
  ]};};
  await pollCabinet(world,{readActivity:async()=>page([],[remove]),readIndex:async()=>built,readBoard});
  assert.equal(reads,1);
  assert.deepEqual(world.slots(),[{...slot,detail}]);
  assert.deepEqual(world.entries(),[]);
});

test('the cabinet displays themed commissions and follows their live reservations', async () => {
  const { validBrief } = await import('../src/catalog.js');
  const { validSlot } = await import('../src/live.js');
  for (const id of ['c100','c299']) {
    const item = JSON.parse(readFileSync(new URL('../desk/items/c004.json', import.meta.url)));
    // Use a historical brief as a schema fixture so this also runs before item import.
    const brief = {id, title:item.title, detail:{...item.detail, preview:'thumbs/slot-'+id+'.svg'}};
    assert.ok(validBrief(brief), id + ' missing from the cabinet');
    const cabinet = new Cabinet({entries:[], slots:[brief]});
    cabinet.activity(page([{item_id:id, state:'claimed', handle:'~reader'}]));
    assert.equal(cabinet.marker(id)?.state, 'claimed');
    for (const blocked of ['c037', 'c099', 'c300']) assert.equal(validSlot(blocked), false);
    for (const reserved of ['c001', 'c034', 'c035', 'c036']) {
      assert.equal(validBrief({...brief,id:reserved,detail:{...brief.detail,preview:'thumbs/slot-'+reserved+'.svg'}}),false);
    }
  }
});
