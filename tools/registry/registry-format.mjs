#!/usr/bin/env node
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Build a static index from trusted, merged studies and their adding commits.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFen, proveMate } from '../../src/engine.js';
import { STUDY_FILE, checkStudy, loadSpec, historicalSpec, loadLegacy } from '../desk-check/study.mjs';

import { writePlates, readItems, reserved } from '../make-thumbs.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
}

export function buildStudiesIndex(entries, specFor, legacy = {}) {
  const studies = [], skipped = [];
  const existing = [];
  for (const e of [...entries].sort((a, b) => a.file.localeCompare(b.file))) {
    const id = e.file.replace(/\.json$/, '');
    try {
      const assigned = specFor(id);
      const spec = historicalSpec(id, e.text, assigned, legacy);
      const result = checkStudy(e.text, { expectedId: id, spec, existing });
      if (!result.ok) throw new Error(result.errors[0]);
      const { title, fen } = JSON.parse(e.text);
      const { mate_in, pieces, key } = result.stats;
      const archived = spec !== assigned;
      const fallbackCredit = reserved.has(id) ? 'Cabinet editors' : 'unknown';
      const author = authorFrom(e);
      const entry = { id, title, author: author ?? fallbackCredit, fen, mate_in, pieces, key };
      if (author && e.commit) entry.addedIn = e.commit;
      let variations = result.stats.variations;
      if (archived) {
        entry.tier = 'archive';
        // Richer commentary is optional for diagrams admitted under the old proof budget.
        variations = proveMate(parseFen(fen), mate_in, { analyse: true }).variations;
      }
      if (variations) entry.variations = variations;
      studies.push(entry);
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
  const itemDir = join(ROOT, 'desk/items');
  const legacy = loadLegacy(itemDir);
  const { index, skipped } = buildStudiesIndex(entries, id => loadSpec(itemDir, id), legacy);
  if (skipped.length) {
    for (const { file, reason } of skipped) console.error(`Invalid merged study ${file}: ${reason}`);
    process.exitCode = 1;
    return;
  }
  const items = readItems();
  const occupied = new Map(index.studies.map(study => [study.id, study]));
  index.slots = [];
  for (const item of items) {
    const study = occupied.get(item.item_id);
    if (study) study.tier ??= item.detail.tier;
    else if (!reserved.has(item.item_id)) index.slots.push({id: item.item_id, title: item.title, detail: item.detail});
  }
  writePlates(join(ROOT, 'thumbs'), items, index.studies, { check: process.argv.includes('--check') });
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
