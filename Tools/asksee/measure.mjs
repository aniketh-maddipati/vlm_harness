// The page's own LuminaMeasure.see over a folder of embedded previews, in headless Chromium (drawImage + getImageData, as the page does).
// node Tools/asksee/measure.mjs <dir with .jpg> [more dirs…] --out file.json [--exif exif.csv]
// exif.csv (exiftool -csv -ISO -Orientation -n): previews are turned upright first (6 / 8 / 3), ISO is copied beside the numbers.
import fs from 'fs';
import path from 'path';
import { pw } from '../../Tests/web/lib.mjs';
const args = process.argv.slice(2), dirs = [], opt = {};
for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) opt[args[i].slice(2)] = args[++i]; else dirs.push(args[i]); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const MEASURE = fs.readFileSync(path.join(ROOT, 'design/handoff/lumina-cull/lumina-measure.js'), 'utf8');
const exif = {};
if (opt.exif) for (const line of fs.readFileSync(opt.exif, 'utf8').split('\n').slice(1)) { const [f, iso, ori] = line.split(','); if (f) exif[path.basename(f).replace(/\.\w+$/, '')] = { iso: +iso || null, ori: +ori || 1 }; }
const files = dirs.flatMap(d => fs.readdirSync(d).filter(f => /\.jpe?g$/i.test(f)).sort().map(f => path.join(d, f)));
const browser = await pw.chromium.launch();
const page = await browser.newPage();
await page.route('http://see.local/**', r => { const u = decodeURIComponent(new URL(r.request().url()).pathname.slice(1)); r.fulfill(u === 'index.html' ? { body: '<html><body></body></html>', contentType: 'text/html' } : { path: '/' + u, contentType: 'image/jpeg' }); });
await page.goto('http://see.local/index.html');
await page.addScriptTag({ content: MEASURE });
const out = {};
for (const f of files) {
  const stem = path.basename(f).replace(/\.\w+$/, ''), e = exif[stem] || { ori: 1, iso: null };
  const r = await page.evaluate(async ({ src, ori }) => {
    const im = new Image(); im.src = src; await im.decode();
    let el = im;
    if (ori === 6 || ori === 8 || ori === 3) { const c = document.createElement('canvas'), q = ori !== 3; c.width = q ? im.naturalHeight : im.naturalWidth; c.height = q ? im.naturalWidth : im.naturalHeight; const x = c.getContext('2d');
      x.translate(c.width / 2, c.height / 2); x.rotate(ori === 6 ? Math.PI / 2 : ori === 8 ? -Math.PI / 2 : Math.PI); x.drawImage(im, -im.naturalWidth / 2, -im.naturalHeight / 2); el = c; }
    const t0 = performance.now(), m = LuminaMeasure.see(el); m.ms = Math.round(performance.now() - t0); return m;
  }, { src: 'http://see.local' + encodeURI(f), ori: e.ori });
  out[path.basename(path.dirname(f)) + '/' + stem] = { ...r, iso: e.iso };
}
await browser.close();
fs.writeFileSync(opt.out || '/dev/stdout', JSON.stringify(out, null, 1));
console.error(`measured ${files.length}`);
