// Optional browser interactions. No network request escapes the fixture routes.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launch, publishedPage, root, site } from './viewer-browser.mjs';

const baseline = JSON.parse(await readFile(new URL('studies/index.json',root)));
const {accept,remove,history} = JSON.parse(await readFile(new URL('test/fixtures/cabinet-activity.json',root)));
// Only the routed QA index is modified. Keep the exercised slot open in the
// initial fixture even if the real published cabinet later fills it.
if (!baseline.slots.some(slot => slot.id === 'c004')) {
  const {item_id:id,title,detail} = JSON.parse(await readFile(new URL('desk/items/c004.json',root)));
  baseline.studies = baseline.studies.filter(study => study.id !== id);
  baseline.slots.push({id,title,detail});
}
const fakeModule = `
export function join(project,opts) {
  window.presenceJoins=(window.presenceJoins||0)+1;
  opts.onChange({enabled:true,count:2,selfKey:'first',visitors:[
    {key:'first',x:0,y:0,slot:'c001'},
    {key:'other',x:3.5,y:.5,slot:'c004',handle:'guest'}]});
  return {active:true};
}
export function move(point){window.lastPoint=point;}
export function leave(){window.presenceLeaves=(window.presenceLeaves||0)+1;}
`;
for (const width of [375,1440]) {
  const browser = await launch();
  try {
    let data = structuredClone(baseline), live = [], events = [], offline=false;
    let historyReads=0, deskReads=0, indexReads=0, mergedSlot;
    const cursors=[], errors=[], requests=[];
    const page = await publishedPage(browser,{width,height:width===375?812:900,
      intercept:async(route,url) => {
        requests.push(url.href);
        if (url.origin === 'https://loopfunder.com' && url.pathname === '/api/desk') {
          assert.equal(url.searchParams.get('project'),'mate-cabinet');
          if (url.searchParams.get('action') === 'timeline') {
            historyReads++;
            await route.fulfill({json:history});
          } else if (url.searchParams.get('action') === 'board') {
            await route.fulfill({json:{project:{slug:'mate-cabinet',state:'open'},items:baseline.slots.map(slot=>({
              item_id:slot.id,slot_path:'studies/'+slot.id+'.json',state:slot.id===mergedSlot?'merged':'open'}))}});
          } else {
            assert.equal(url.searchParams.get('action'),'activity');
            deskReads++;
            cursors.push(url.searchParams.get('since'));
            if (offline) await route.abort();
            else await route.fulfill({json:{now:'2026-12-02T00:00:00Z',cursor:String(events.at(-1)?.seq??0),live,events}});
          }
        } else if (url.pathname === '/js/world-presence.js') {
          await route.fulfill({contentType:'text/javascript',body:fakeModule});
        } else if (url.href === site+'thumbs/c004.svg' && data.studies.some(s=>s.id==='c004')) {
          await route.fulfill({contentType:'image/svg+xml',body:await readFile(new URL('thumbs/'+baseline.studies[0].id+'.svg',root))});
        } else if (url.href === site+'studies/index.json') {
          indexReads++;
          await route.fulfill({json:data});
        } else return false;
        return true;
      }});
    page.on('pageerror',e => errors.push(e.message));
    page.setDefaultTimeout(20000);
    await page.clock.install({time:new Date('2026-12-02T00:00:00Z')});
    await page.goto(site+'#cabinet');
    const wait = (fn,arg) => page.waitForFunction(fn,arg,{polling:'raf',timeout:20000});
    await page.locator('#c004 summary').first().waitFor();
    assert.equal(await page.locator('.study-link').count(),baseline.studies.length);
    assert.equal(await page.getByText('Claim this spot',{exact:true}).count(),baseline.slots.length);
    console.log(width+' px: published shelf loaded');
    const summary = page.locator('#c004 .slot-card-head');
    await summary.evaluate(el=>el.focus({preventScroll:true}));
    await page.keyboard.press('Enter');
    const card = page.locator('#c004');
    assert.match(await card.innerText(),/5 min · light effort/);
    assert.equal(await card.getByRole('link',{name:'Claim this spot'}).getAttribute('href'),
      'https://loopfunder.com/help-build/mate-cabinet?claim=c004');
    assert.ok(await card.getByText(/How it works/).isVisible());
    const allClaims = await page.locator('.slot-add').evaluateAll(links => links.map(a=>[a.closest('[data-slot]').dataset.slot,a.href]));
    for (const [id,url] of allClaims) assert.equal(url,'https://loopfunder.com/help-build/mate-cabinet?claim='+id);
    assert.equal(await page.evaluate(()=>window.presenceJoins||0),0);
    await page.getByRole('button',{name:'Show visitors'}).click();
    await page.getByText('2 people here').waitFor();
    assert.equal(await card.getByRole('img',{name:'guest at c004'}).count(),1);
    await summary.evaluate(el=>el.focus({preventScroll:true}));
    await wait(()=>window.lastPoint?.slot==='c004');
    await page.getByRole('button',{name:'Hide visitors'}).click();
    await wait(()=>window.presenceLeaves===1);
    assert.equal(await page.locator('.visitor-dot').count(),0);

    console.log(width+' px: keyboard claim and presence passed');
    const tick = async (until,arg,ms = 15050) => {
      await page.clock.fastForward(ms);
      await wait(until,arg);
    };
    const other = baseline.slots.find(slot => slot.id !== 'c004');
    assert.ok(other, 'the workshop fixture needs an unrelated commission');
    await summary.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    mergedSlot = other.id;
    await tick(id => !document.getElementById(id), other.id, 65000);
    assert.ok(await card.locator('.slot-add').evaluate(a => document.activeElement === a), 'an unrelated merge preserves an available claim');
    assert.ok(await card.locator('.slot-needs').evaluate(el => el.open), 'the composition requirements stay open');
    await page.keyboard.press('Shift+Tab');
    mergedSlot = null;
    await tick(id => Boolean(document.getElementById(id)), other.id, 65000);
    assert.ok(await card.locator('.slot-needs summary').evaluate(s => document.activeElement === s), 'an unrelated addition preserves the requirements summary');
    await page.keyboard.press('Enter');
    assert.ok(await card.locator('.slot-needs').evaluate(el => !el.open), 'Enter toggles the focused requirements');
    for (const [index,kind] of ['released','rejected'].entries()) {
      await summary.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      assert.ok(await card.locator('.slot-add').evaluate(a=>document.activeElement===a));
      live=[{item_id:'c004',handle:accept.handle,state:'claimed',since:accept.at}];
      await tick(()=>document.querySelector('#c004 .slot-card').dataset.state==='claimed');
      assert.ok(await summary.evaluate(s=>document.activeElement===s),'claim removal returns focus to its own summary');
      live=[]; events=[{...accept,kind,seq:index+1}];
      await tick(()=>document.querySelector('#c004 .slot-card').dataset.state==='open');
      assert.ok(await card.getByRole('link',{name:'Claim this spot'}).isVisible());
      assert.ok(await summary.evaluate(s=>document.activeElement===s),'release preserves keyboard focus');
    }
    for (const state of ['claimed','submitted','checked','agreeing']) {
      live=[{item_id:'c004',handle:accept.handle,state,since:accept.at}];
      await tick(s => document.querySelector('#c004 .slot-card').dataset.state === s,state);
      assert.equal(await card.getByRole('link',{name:'Claim this spot'}).count(),0);
      assert.match(await page.locator('#activity-list').innerText(),/~pilot-builder/);
      assert.equal(await card.locator('.slot-card').evaluate(el=>getComputedStyle(el).animationName),'none');
    }
    live=[]; events=[accept];
    await tick(()=>document.querySelector('#c004 .slot-card')?.dataset.state==='accepted');
    assert.equal(await page.locator('.study-link[href="#c004"]').count(),0);
    const newStudy={...data.studies[0],id:'c004',author:'~pilot-builder',title:'Published test position'};
    data.studies.push(newStudy); data.slots=data.slots.filter(s=>s.id!=='c004');
    await tick(()=>!!document.querySelector('.study-link[href="#c004"]'));
    await page.locator('.study-link[href="#c004"]').click();
    assert.equal(await page.locator('#study-heading').textContent(),'Published test position');
    assert.equal(await page.locator('#board [data-square]').count(),64);
    events=[remove];
    await tick(()=>!document.querySelector('.study-link[href="#c004"]'));
    assert.notEqual(await page.locator('#study-heading').textContent(),'Published test position');
    data=structuredClone(baseline);
    await tick(()=>document.querySelector('#c004 .slot-card')?.dataset.state==='open');
    assert.ok(cursors.includes('58'));

    const liveIds=()=>page.locator('.study-link').evaluateAll(links=>links.map(a=>a.hash));
    const ids=await liveIds();
    await page.locator('.study-link[href="#c003"]').click();
    const selected=await page.locator('#study-id').textContent();
    await page.locator('#board [data-square="48"]').click();
    const solverMessage=await page.locator('#feedback').textContent();
    await page.getByRole('link',{name:'Replay',exact:true}).click();
    await page.locator('#scrub:enabled').waitFor();
    assert.equal(await page.locator('.study-link').count(),0);
    assert.ok(await page.locator('#study').isHidden());
    const scrub = page.locator('#scrub');
    await scrub.evaluate(el=>el.focus({preventScroll:true}));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('End');
    assert.deepEqual(await liveIds(),ids);
    assert.equal(await page.locator('#study-id').textContent(),selected,'final frame restores the live playing table');
    assert.equal(await page.locator('#feedback').textContent(),solverMessage);
    await page.keyboard.press('ArrowLeft');
    assert.equal(await page.locator('.historical[data-slot="c004"]').count(),1);
    assert.match(await page.locator('#replay-date').innerText(),/2026/);
    assert.match(await page.locator('#replay-event').innerText(),/Placed by ~pilot-builder/);
    await page.keyboard.press('Home');
    for (const speed of ['4','16','1']) await page.selectOption('#speed',speed);
    await page.getByRole('button',{name:'Play',exact:true}).click();
    await page.getByRole('button',{name:'Pause',exact:true}).click();
    await page.getByRole('button',{name:'Return to live'}).click();
    assert.deepEqual(await liveIds(),ids);
    assert.ok(!new URL(page.url()).searchParams.has('replay'));
    await page.getByRole('link',{name:'Replay',exact:true}).click();
    await page.locator('#scrub:enabled').waitFor();
    assert.equal(historyReads,1);
    await page.getByRole('button',{name:'Return to live'}).click();

    offline=true;
    const before=deskReads;
    await page.clock.fastForward(15100);
    await wait(()=>document.querySelector('#replay-link') && !document.querySelector('#replay-link').hidden);
    await page.waitForTimeout(100);
    const afterFailure=deskReads, indexBefore=indexReads;
    assert.ok(afterFailure>before);
    data.studies.push(newStudy); data.slots=data.slots.filter(s=>s.id!=='c004');
    await tick(()=>!!document.querySelector('.study-link[href="#c004"]'));
    assert.ok(indexReads>indexBefore);
    assert.equal(deskReads,afterFailure);
    // Hidden tabs make no requests. Resume immediately even after desk failure.
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const stopped=[indexReads,deskReads];
    await page.clock.fastForward(65000);
    assert.deepEqual([indexReads,deskReads],stopped);
    offline=false;
    await page.evaluate(()=>{
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(100);
    assert.ok(indexReads>stopped[0]);
    data=structuredClone(baseline);
    // A fresh deep link should open with the controls in view.
    await page.goto(site+'?replay=1');
    await page.locator('#scrub:enabled').waitFor();
    assert.equal(await page.locator('.study-link').count(),0);
    assert.ok(await page.locator('#scrub').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),
      'direct replay opens on the controls');
    await page.getByRole('button',{name:'Return to live'}).click();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.getByText('2 people here').waitFor();
    const joins=await page.evaluate(()=>window.presenceJoins);
    assert.ok(joins>0);
    await page.getByRole('link',{name:'Replay',exact:true}).click();
    await page.getByRole('button',{name:'Pause',exact:true}).waitFor();
    await page.clock.fastForward(5000);
    await page.getByRole('button',{name:'Play again'}).waitFor();
    assert.deepEqual(await liveIds(),ids);
    await page.getByRole('button',{name:'Return to live'}).click();
    const allCards=await page.locator('.slot-card').evaluateAll(cards=>cards.map(c=>({
      id:c.parentElement.dataset.slot,tier:c.querySelector('.card-meta').textContent,
      effort:c.querySelector('.effort').textContent,preview:c.querySelector('img').getAttribute('src')
    })));
    for (const c of allCards) {
      const detail=baseline.slots.find(s=>s.id===c.id).detail;
      assert.ok(c.tier.endsWith(detail.tier));
      assert.equal(c.effort,detail.effort.minutes+' min · '+detail.effort.model+' effort');
      assert.equal(c.preview,detail.preview);
    }
    const copy=await page.locator('main').textContent();
    assert.doesNotMatch(copy,/!|\b(?:token|sokoban|prizes?|money|OpenAI|Anthropic|Claude|Gemini|GPT-\d+)\b/i);
    const overflow = await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
    assert.equal(overflow,false,'no horizontal overflow at '+width);
    assert.deepEqual(errors,[]);
    assert.ok(requests.every(u=>u.startsWith(site) || u.startsWith('https://loopfunder.com/')));
    console.log(width+' px: claims, presence, live states, arrival, removal, offline refresh, replay controls and real board passed');
  } finally { await browser.close(); }
}
