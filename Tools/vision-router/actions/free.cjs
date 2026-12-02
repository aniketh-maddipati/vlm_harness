// The free text of an ask, Immich-style: what is left once the grammar's own words (verbs, filters, arrangements,
// filler) are taken out. That text goes to the embedding search; the grammar keeps the rest.
//   node free.cjs <lumina-ask.js> <asks.json>  → {id: free text}
const path = require('path'), fs = require('fs');
const A = require(path.resolve(process.argv[2]));
const base = A.context([{ id: 0, kind: 'photo', date: 1, tags: [], text: [] }]);
const known = w => { try { return A.parse(w + ' ', base).st.unknown.length === 0; } catch (_) { return false; } };
const free = q => q.replace(/[’']/g, "'").replace(/[^A-Za-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean).filter(w => !known(w.toLowerCase())).join(' ');
module.exports = { free };
if (require.main === module) { const out = {}; for (const a of JSON.parse(fs.readFileSync(process.argv[3], 'utf8'))) out[a.id] = free(a.ask); console.log(JSON.stringify(out, null, 1)); }
