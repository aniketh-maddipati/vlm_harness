// The made-up shoot every candidate is judged against: what the grammar may name (days, cameras, lenses, Vision tags, words read).
export const SHOOT = {
  days: 3,
  bodies: ['ILCE-7M4', 'ILCE-7SM3', 'iPhone 15'],
  lenses: ['FE 24-70', 'FE 85'],
  sources: ['CARD A', 'CARD B'],
  tags: ['building', 'car', 'cityscape', 'cup', 'dish', 'dog', 'food', 'interior room', 'outdoor', 'people', 'river', 'sign', 'skyscraper', 'storefront', 'street', 'tree', 'water'],
  read: ['bund', 'exit', 'goodfellas', 'peace hotel']
};
// LuminaAsk.context() wants items; build a tiny set that yields exactly this context
export function items() {
  const L = []; let id = 0;
  for (let d = 0; d < SHOOT.days; d++) for (let i = 0; i < 6; i++) {
    L.push({ id, date: new Date(2026, 2, 14 + d, 7 + i * 3, 5).getTime(), kind: 'raw', body: SHOOT.bodies[id % 3], lens: SHOOT.lenses[id % 2], src: SHOOT.sources[d < 2 ? 0 : 1],
      tags: [SHOOT.tags[id % SHOOT.tags.length]], text: id < SHOOT.read.length ? [SHOOT.read[id]] : [], sharp: 0.5, sky: true, people: true, lum: 0.3, tall: false, retake: false, stack: null });
    id++;
  }
  return L;
}
