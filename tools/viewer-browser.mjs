// Development only. Serve just the Pages asset paths to a fresh headless context.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

export const root = new URL('../',import.meta.url);
export const site = 'https://cabinet.test/mate-cabinet/';
export const option = name => {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at+1];
};

export async function launch() {
  const require = createRequire(import.meta.url);
  const { chromium } = require(option('--playwright') || 'playwright');
  return chromium.launch({headless:true, executablePath:option('--chromium'),
    args:process.argv.includes('--single-process') ? ['--single-process','--in-process-gpu','--disable-gpu'] : []});
}

export async function publishedPage(browser, {width=1440,height=900, reducedMotion='reduce', intercept} = {}) {
  const context = await browser.newContext({viewport:{width,height}, reducedMotion,serviceWorkers:'block'});
  await context.route('**/*',async route => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET') return route.abort();
    if (await intercept?.(route,url)) return;
    if (!url.href.startsWith(site)) return route.abort();
    const file = url.pathname.slice(new URL(site).pathname.length) || 'index.html';
    if (!/^(index\.html|src\/[\w-]+\.(?:js|css|jpg|svg)|studies\/(?:index|c\d{3})\.json|thumbs\/(?:slot-)?c\d{3}\.svg|LICENSE(?:-STUDIES)?|NOTICE)$/.test(file)) {
      return route.fulfill({status:404,body:'Missing from Pages'});
    }
    const types = {html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',jpg:'image/jpeg',svg:'image/svg+xml'};
    try {
      await route.fulfill({body:await readFile(new URL(file,root)),contentType:types[file.split('.').at(-1)] || 'text/plain'});
    } catch { await route.fulfill({status:404,body:'Missing asset'}); }
  });
  return context.newPage();
}
