// Local front end for the same parser, base item, duplicate check and proof as CI.
import { join, basename } from 'node:path';
import { checkStudy, historicalSpec, loadLegacy, loadSpec, loadExistingKeys, verdictFor } from './study.mjs';

export async function runTemplateCheck({ text, itemId, path, root }, { publication = false } = {}) {
  try {
    const dir = join(root, 'desk', 'items');
    const current = loadSpec(dir, itemId);
    const spec = publication ? historicalSpec(itemId, text, current, loadLegacy(dir)) : current;
    const existing = loadExistingKeys(join(root, 'studies'), { skipName: basename(path) });
    return verdictFor(itemId, checkStudy(text, { expectedId: itemId, spec, existing }));
  } catch (error) {
    return verdictFor(itemId, { ok: false, errors: [error.message], stats: null });
  }
}
