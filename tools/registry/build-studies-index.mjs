#!/usr/bin/env node
// Build a static index from trusted, merged studies and their adding commits.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STUDY_FILE, checkStudy, loadSpec } from '../desk-check/study.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NOREPLY_RE = /^(?:[0-9]+\+)?([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})@users\.noreply\.github\.com$/i;
const DESK_APP_RE = /^\d+\+loopfunder-desk\[bot\]@users\.noreply\.github\.com$/;
const BUILDER_LINE_RE = /^Builder: ~([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})$/;

export function handleFrom({ email, name }) {
  const m = NOREPLY_RE.exec(email ?? '');
  if (m) return m[1].toLowerCase();
  if (typeof name === 'string' && HANDLE_RE.test(name)) return name.toLowerCase();
  return null;
}

export function authorFrom({ email, name, message }) {
  if (DESK_APP_RE.test(email ?? '')) {
    for (const line of String(message ?? '').split(/\r?\n/)) {
      const m = BUILDER_LINE_RE.exec(line);
      if (m) return `~${m[1].toLowerCase()}`;
    }
  }
  return handleFrom({ email, name });
}

// git log output, one record per adding commit ("e-mail NUL name NUL message RS"), newest first
// (--topo-order: a commit is listed before its ancestors whatever its date says). The commit that
// added the file as it exists now is the first record.
export function parseLog(out) {
  const records = String(out).split('\x1e').map((r) => r.replace(/^\n/, '')).filter((r) => r.trim());
  const newest = records[0];
  if (!newest) return {};
  const [email, name, message] = newest.split('\0');
  return { email, name, message };
}

export function buildStudiesIndex(entries, specFor) {
  const studies = [], skipped = [];
  const existing = [];
  for (const e of [...entries].sort((a, b) => a.file.localeCompare(b.file))) {
    const id = e.file.replace(/\.json$/, '');
    try {
      const result = checkStudy(e.text, { expectedId: id, spec: specFor(id), existing });
      if (!result.ok) throw new Error(result.errors[0]);
      const { title, fen } = JSON.parse(e.text);
      const { mate_in, pieces, key } = result.stats;
      studies.push({ id, title, author: authorFrom(e) ?? (/^c00[1-3]$/.test(id) ? 'Cabinet editors' : 'unknown'), fen, mate_in, pieces, key });
      existing.push({ name: e.file, key: result.positionKey });
    } catch (error) {
      skipped.push({ file: e.file, reason: error.message });
    }
  }
  return { index: { version: 1, generated_by: 'tools/registry/build-studies-index.mjs', studies }, skipped };
}

export function addedBy(file, cwd = ROOT) {
  try {
    return parseLog(execFileSync('git', ['log', '--topo-order', '--diff-filter=A', '--format=%ae%x00%an%x00%B%x1e', '--', `studies/${file}`], { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString());
  } catch {
    return {};
  }
}

function main() {
  const dir = join(ROOT, 'studies');
  const noGit = process.argv.includes('--local');
  const entries = readdirSync(dir).filter((file) => STUDY_FILE.test(file)).map((file) => ({
    file, text: readFileSync(join(dir, file), 'utf8'), ...(noGit ? {} : addedBy(file)),
  }));
  const { index, skipped } = buildStudiesIndex(entries, (id) => loadSpec(join(ROOT, 'desk/items'), id));
  if (skipped.length) {
    for (const { file, reason } of skipped) console.error(`Invalid merged study ${file}: ${reason}`);
    process.exitCode = 1;
    return;
  }
  const target = join(dir, 'index.json');
  const next = `${JSON.stringify(index, null, 2)}\n`;
  let prior;
  try { prior = readFileSync(target, 'utf8'); } catch {}
  if (process.argv.includes('--check') && prior !== next) {
    console.error('studies/index.json is out of date');
    process.exitCode = 1;
  } else {
    if (prior !== next) writeFileSync(target, next);
    console.log(`studies/index.json contains ${index.studies.length} studies`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
