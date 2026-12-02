import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const page = new URL('../index.html', import.meta.url);
const html = readFileSync(page, 'utf8');

test('the share preview references a shipped picture of the site under 400 KB', () => {
  const image = html.match(/property="og:image" content="(\.\/(?:src|shots)\/[^"]+\.jpg)"/)?.[1];
  assert.ok(image, 'missing project-relative preview image');
  assert.ok(statSync(new URL(image, page)).size <= 400_000);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
});

test('the active study offers a copy action and an accessible manual fallback', () => {
  assert.match(html, /<button[^>]+id="copy-link"[^>]*>Copy link<\/button>/);
  assert.match(html, /<input[^>]+id="share-url"[^>]+readonly/);
});
