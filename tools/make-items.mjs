#!/usr/bin/env node
import { readFileSync, mkdirSync, lstatSync, linkSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildAllItems } from './desk-check/make-items.mjs';
import { ensemblePlate } from './make-thumbs.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const themes = JSON.parse(readFileSync(new URL('study-themes.json', import.meta.url)));
const tiers = new Map(buildAllItems().slice(3,33).map(item => [item.detail.tier, item]));
const names = {K:'king', Q:'queen', R:'rook', B:'bishop', N:'knight', P:'pawn'};
function list(material) {
  const pieces = [...new Set(material)].map(p => {
    const count = material.split(p).length - 1;
    const name = names[p.toUpperCase()];
    return count === 1 ? 'a ' + name : count + ' ' + name + 's';
  });
  return pieces.length ? pieces.join(' and ') : 'no extra material';
}

export function buildItems(count) {
  if (!Number.isInteger(count) || count < 0 || count > themes.length) throw Error('count must be 0 to 200');
  return themes.slice(0,count).map(([tier, material, lead, replies], i) => {
    const id = 'c' + (100 + i);
    const slot = `studies/${id}.json`;
    const base = tiers.get(tier);
    const white = material.replace(/[a-z]/g, '');
    const black = material.replace(/[A-Z]/g, '');
    const forces = `Beside the kings, give White ${list(white)} and Black ${list(black)}.`;
    const key = `Make the ${names[lead]} play the unique key and leave exactly ${replies} legal Black replies.`;
    const title = `${white || 'K'} against ${black.toUpperCase() || 'K'} · ${names[lead]} key in ${base.spec.mate_in} · ${replies} replies`;
    const summary = `${forces} ${key} Find two defences that force a change in White’s continuation.`;
    const needs = [...base.detail.needs, forces, key];
    const acceptance = `One legal ${tier} study at ${slot}, within 4,096 bytes. ${needs.join(' ')}`;
    return {
      item_id: id, title, brief: `${summary}\n\n${acceptance}\n\nRun node tools/desk-check/local.mjs ${slot}. Submit only that file with the title ${id}. The cabinet credits the composer beside the playable study. See docs/FORMAT.md.`,
      acceptance, slot_path: slot, check_kind: 'auto', points: base.points, depends_on: [],
      spec: {...base.spec, theme: {material, lead, replies}},
      detail: {summary, tier, effort: base.detail.effort, preview: `thumbs/slot-${id}.svg`, needs},
    };
  });
}

function installDirectory(dir) {
  mkdirSync(dir, {recursive:true});
  if (!lstatSync(dir).isDirectory() || realpathSync(dir) !== dir) throw Error('use a regular output directory');
}

function matches(file, bytes) {
  const found = lstatSync(file, {throwIfNoEntry:false});
  if (!found) return false;
  if (!found.isFile() || found.size !== bytes.length || !readFileSync(file).equals(bytes)) {
    throw Error('output conflict at ' + file);
  }
  return true;
}

function writeBatch(output, items) {
  const dir = resolve(output);
  const path = relative(root, dir);
  const insideProject = !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep);
  if (insideProject && !['scratch','witnesses'].includes(path.split(sep)[0])) {
    throw Error('use a separate temporary output root');
  }
  installDirectory(dir);
  for (const sub of ['desk','desk/items','thumbs']) installDirectory(join(dir,sub));
  const files = items.flatMap(item => [
    [join(dir,'desk/items',item.item_id + '.json'), Buffer.from(JSON.stringify(item,null,2) + '\n')],
    [join(dir,item.detail.preview), Buffer.from(ensemblePlate(item))],
  ]).filter(([file, bytes]) => !matches(file, bytes));
  // An exclusive hard link exposes a complete file, including on concurrent
  // identical runs. Never truncate a file belonging to the caller.
  const temp = mkdtempSync(join(dir,'.cabinet-'));
  try {
    for (const [i,[file,bytes]] of files.entries()) {
      const staged = join(temp,String(i));
      writeFileSync(staged,bytes,{flag:'wx'});
      try { linkSync(staged,file); }
      catch (error) { if (error.code !== 'EEXIST' || !matches(file,bytes)) throw error; }
    }
  } finally {
    rmSync(temp,{recursive:true,force:true});
  }
}

if (import.meta.main) {
  try {
    const {values} = parseArgs({options:{count:{type:'string'},out:{type:'string'}}});
    if (!values.out || !/^(?:0|[1-9][0-9]{0,2})$/.test(values.count ?? '')) {
      throw Error('usage: node tools/make-items.mjs --count N --out TEMPORARY_DIRECTORY');
    }
    const items = buildItems(Number(values.count));
    writeBatch(values.out, items);
    console.log(`Verified ${items.length} commissions and previews in ${resolve(values.out)}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
