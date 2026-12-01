// Render the actual cabinet under its Pages path. Only the public timeline
// may leave the fixture router. No presence session or lease is opened.
import { spawnSync } from 'node:child_process';
import { link, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, option, publishedPage, root, site } from './viewer-browser.mjs';

const shots = fileURLToPath(new URL('shots/',root));
await mkdir(shots,{recursive:true});
const replace = process.argv.includes('--replace');
if (!replace) {
  for (const name of ['replay.webm','replay.jpg']) {
    const exists = await lstat(join(shots,name)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (exists) throw Error('Existing export: '+name+'. Use --replace to regenerate.');
  }
}
const temp = await mkdtemp(join(shots,'.cabinet-replay-'));
let browser;
try {
  const fixture = option('--timeline');
  const timelineURL = 'https://loopfunder.com/api/desk?action=timeline&project=mate-cabinet';
  let timeline;
  if (fixture) timeline = JSON.parse(await readFile(fixture,'utf8'));
  else {
    const response = await fetch(timelineURL,{credentials:'omit',signal:AbortSignal.timeout(8000)});
    if (!response.ok) throw Error('Public timeline unavailable');
    timeline = await response.json();
  }
  if (timeline.project !== 'mate-cabinet' || !Array.isArray(timeline.items)) throw Error('Invalid cabinet history');
  browser = await launch();
  const page = await publishedPage(browser,{width:1280,height:800,
    intercept:async(route,url) => {
      if (url.href !== timelineURL) return false;
      await route.fulfill({json:timeline});
      return true;
    }});
  await page.goto(site+'?replay=1#cabinet');
  const scrub = page.locator('#scrub');
  await page.waitForFunction(()=>document.querySelector('#replay-date')?.textContent === 'Before the first placement');
  const steps=Number(await scrub.getAttribute('max'));
  // Keep the shelf at a fixed origin as its contents grow. Only the
  // camera framing changes; every recorded frame comes from the real UI.
  await page.addStyleTag({content:'#cabinet { min-height:100vh; }'});
  const duration = Math.min(40,steps*.25);
  const count = Math.min(steps,Math.ceil(duration*24));
  const frames = [];
  for (let i=0;i<=count;i++) {
    const step=count ? Math.round(i*steps/count) : 0;
    await scrub.evaluate((input,value)=>{
      input.value=value;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      document.querySelector('#cabinet').scrollIntoView({block:'start'});
    },step);
    await page.evaluate(()=>Promise.all([...document.querySelectorAll('#study-list img')].map(img=>img.decode())));
    const file = 'frame-'+String(i).padStart(3,'0')+'.jpg';
    await page.screenshot({path:join(temp,file),type:'jpeg',quality:90});
    frames.push("file '"+file+"'",'duration '+(i===count ? 1.5 : i===0 ? .6 : duration/count));
  }
  const poster = 'frame-'+String(count).padStart(3,'0')+'.jpg';
  frames.push("file '"+poster+"'");
  await writeFile(join(temp,'frames.txt'),frames.join('\n')+'\n');
  await browser.close();
  browser = null;
  const encoder = spawnSync('ffmpeg',['-cpucount','2','-filter_threads','1','-nostdin','-hide_banner','-loglevel','error','-f','concat','-safe','1',
    '-i','frames.txt','-vf','fps=24','-c:v','libvpx-vp9','-threads','2','-deadline','realtime','-cpu-used','6','-pix_fmt','yuv420p','-b:v','0','-crf','33','replay.webm'],
    {cwd:temp,encoding:'utf8'});
  if (encoder.error || encoder.status !== 0) throw encoder.error ?? Error(encoder.stderr);
  const publish = replace ? rename : link;
  await publish(join(temp,'replay.webm'),join(shots,'replay.webm'));
  await publish(join(temp,poster),join(shots,'replay.jpg'));
  console.log('Rendered '+steps+' replay steps to shots/replay.webm and shots/replay.jpg');
} finally {
  try { await browser?.close(); } finally { await rm(temp,{recursive:true,force:true}); }
}
