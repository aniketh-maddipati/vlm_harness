// The made-up shoot every candidate is judged against: what the grammar may name (days, cameras, lenses, Vision tags, words read).
export const SHOOT = {
  days: 3,
  bodies: ['ILCE-7M4', 'ILCE-7SM3', 'iPhone 15'],
  lenses: ['FE 24-70', 'FE 85'],
  sources: ['CARD A', 'CARD B'],
  tags: ['building', 'car', 'cityscape', 'cup', 'dish', 'dog', 'food', 'interior room', 'outdoor', 'people', 'river', 'sign', 'skyscraper', 'storefront', 'street', 'tree', 'water'],
  read: ['bund', 'exit', 'goodfellas', 'peace hotel']
};
// LuminaAsk.context() wants items; build a tiny set that yields exactly this context.
// LP_SHOOT=<dir>: the owner's own shoot instead (dates.json from exiftool, labels.json from Vision; the 4B index's tags
// from ~/LuminaEvidence/vision-router/tier3-4b.jsonl when present). Personal data: the dir lives in ~/LuminaEvidence.
import {readFileSync, existsSync} from 'node:fs';
function shootItems(dir) {
  const dates = JSON.parse(readFileSync(dir + '/dates.json', 'utf8')), labels = JSON.parse(readFileSync(dir + '/labels.json', 'utf8'));
  const ix = {}, f = (process.env.HOME || '') + '/LuminaEvidence/vision-router/tier3-4b.jsonl';
  if (existsSync(f)) for (const l of readFileSync(f, 'utf8').trim().split('\n')) { const r = JSON.parse(l); ix[r.file] = (r.tags || []).concat(r.subject ? [String(r.subject).toLowerCase()] : []); }
  return dates.map((d, id) => { const [y, mo, da, h, mi, se] = d.DateTimeOriginal.split(/[: ]/).map(Number), b = d.FileName.replace(/\.ARW$/i, '');
    return {id, date: new Date(y, mo - 1, da, h, mi, se).getTime(), kind: 'raw', body: 'ILCE-7M3', lens: '', src: 'card',
      tags: [...new Set([...(labels[d.FileName] || []), ...(ix['card-' + b + '.jpg'] || [])])], text: [], sharp: 0.5, sky: true, people: false, lum: 0.2, tall: false, retake: false, stack: null}; });
}
export function items() {
  if (process.env.LP_SHOOT) return shootItems(process.env.LP_SHOOT);
  const L = []; let id = 0;
  for (let d = 0; d < SHOOT.days; d++) for (let i = 0; i < 6; i++) {
    L.push({ id, date: new Date(2026, 2, 14 + d, 7 + i * 3, 5).getTime(), kind: 'raw', body: SHOOT.bodies[id % 3], lens: SHOOT.lenses[id % 2], src: SHOOT.sources[d < 2 ? 0 : 1],
      tags: [SHOOT.tags[id % SHOOT.tags.length]], text: id < SHOOT.read.length ? [SHOOT.read[id]] : [], sharp: 0.5, sky: true, people: true, lum: 0.3, tall: false, retake: false, stack: null });
    id++;
  }
  return L;
}
