// Scripts/peek.sh's check before a page edit goes into the running Lumina Dev: each page opens headless and draws its
// first screen with no page error. Seconds, not a suite: Scripts/land.sh still runs those.
//   node Tests/web/peek-check.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pw, open, Bridge, ORIGIN, deadline } from './lib.mjs';

deadline('peek-check.mjs', 40);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-peek-')), browser = await pw.chromium.launch();
let bad = 0;
const tell = (what, drawn, errors) => { if (drawn && !errors.length) return; bad = 1; console.error(`peek-check: ${what}${drawn ? '' : ' drew nothing'}${errors.length ? ' · ' + String(errors[0]).split('\n').slice(0, 3).join(' ') : ''}`); };
const A = await open(browser, new Bridge(tmp), { app: true, ready: false });
const sees = (p, sel) => p.waitForSelector(sel, { timeout: 8000 }).then(() => true, () => false);
tell('Photos', await sees(A.page, '[data-lumina="open-folder"]'), A.errors);
A.errors.length = 0;
await A.page.goto(ORIGIN + '/' + encodeURIComponent('Lumina Skim v3.dc.html'));
tell('Video', await sees(A.page, '[data-lumina="topbar"]'), A.errors.filter(e => !/net::|Failed to load/.test(e)));
await browser.close(); fs.rmSync(tmp, { recursive: true, force: true });
process.exit(bad);
