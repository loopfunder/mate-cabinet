#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const tiers = [
  { title: 'A warm-up', points: 10, spec: { mate_in: 2, max_pieces: 4 } },
  { title: 'A developed study', points: 20, spec: { mate_in: 2, max_pieces: 6 } },
  { title: 'A longer study', points: 30, spec: { mate_in: 3, max_pieces: 8 } },
];

export function buildAllItems() {
  return Array.from({ length: 33 }, (_, i) => {
    const id = `c${String(i + 1).padStart(3, '0')}`;
    const { title, points, spec } = tiers[i < 3 ? i : Math.floor((i - 3) / 10)];
    const slot = `studies/${id}.json`;
    const command = `node tools/desk-check/local.mjs ${slot}`;
    return {
      item_id: id,
      title,
      brief: [
        `Compose an original orthodox chess position for ${slot}. White must force mate in exactly ${spec.mate_in} moves with only one legal first move that works.`,
        `Use at most ${spec.max_pieces} pieces including both kings. A good start is to put the black king near an edge and build a position that requires White to take away its last flight square before delivering mate.`,
        'Use the four fields in docs/FORMAT.md. Try the included composition tool with your own seed, then choose a position with an instructive key and check all the defences.',
        `Run ${command}, then open a pull request titled ${id} that adds only ${slot}.`,
      ].join('\n\n'),
      acceptance: `One JSON file at ${slot}, up to 4,096 bytes, following docs/FORMAT.md. It passes face legality and the ${spec.max_pieces}-piece cap. The shortest forced mate is exactly ${spec.mate_in}, with one key. It is distinct from merged studies. The local command prints ACCEPTED.`,
      slot_path: slot,
      check_kind: 'auto',
      points,
      depends_on: [],
      spec: { ...spec },
    };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = new URL('../../desk/items/', import.meta.url);
  mkdirSync(directory, { recursive: true });
  const items = buildAllItems();
  for (const item of items) {
    writeFileSync(new URL(`${item.item_id}.json`, directory), `${JSON.stringify(item, null, 2)}\n`);
  }
  console.log(`Wrote ${items.length} work items.`);
}
