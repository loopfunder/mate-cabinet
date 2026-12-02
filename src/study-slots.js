const numberPattern = '(?:00[1-9]|0[12][0-9]|03[0-6]|[12][0-9]{2})';
export const STUDY_ID = new RegExp('^c' + numberPattern + '(?![\\s\\S])');
export const STUDY_FILE = new RegExp('^c' + numberPattern + '\\.json(?![\\s\\S])');
export const slotIds = Object.freeze(Array.from({length: 299}, (_, i) =>
  'c' + String(i + 1).padStart(3, '0')).filter(id => STUDY_ID.test(id)));

const reservedStudies = new Set(['c001','c002','c003','c034','c035','c036']);
export function isCommissionedSlot(id) {
  return typeof id === 'string' && STUDY_ID.test(id) && !reservedStudies.has(id);
}
