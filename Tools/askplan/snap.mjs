// Reads the page's sample shoot headless and writes the world the checker and the eval run on:
//   ~/LuminaEvidence/ask-planner/world-sample.json (raw page records; the fixture signals are added by world.build at load).
// node Tools/askplan/snap.mjs [out.json]
import os from 'os'; import path from 'path'; import fs from 'fs';
import { pw, open, LOGIC, deadline } from '../../Tests/web/lib.mjs';
import { snapshot, build } from './world.mjs';
import { card } from './card.mjs';
deadline('askplan-snap', 120);
const out = process.argv[2] || path.join(os.homedir(), 'LuminaEvidence/ask-planner/world-sample.json');
const { raw, errors } = await snapshot({ pw, open, LOGIC });
if (errors.length) { console.error('page errors', errors); process.exit(1); }
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(raw));
const W = build(raw), c = card(W);
console.log(Object.keys(W.P).length + ' photos · ' + Object.keys(W.rows).length + ' rows · ' + Object.keys(W.stacks).length + ' stacks · ' + Object.keys(W.G).length + ' regions · people ' + JSON.stringify(W.people));
console.log('card ' + c.tokens + ' tokens\n' + c.text);
process.exit(0);
