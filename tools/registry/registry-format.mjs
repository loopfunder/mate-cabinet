#!/usr/bin/env node
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Build a static index from trusted, merged studies and their adding commits.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STUDY_FILE, checkStudy, loadSpec } from '../desk-check/study.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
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
  return addedCredit("studies/" + file, cwd);
}

export function main() {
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
