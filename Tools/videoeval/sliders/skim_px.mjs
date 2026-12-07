// Skim's own look maths on a batch of pixels, for the slider calibration (Tools/videoeval/sliders/cal2.py).
// The page's LOOK-BEGIN … LOOK-END block (lkPx, lkSl3: what the shader LK_FS follows) is read out of the page
// and run as it is, so the numbers measure what Skim draws, not a copy of it.
//
//   node Tools/videoeval/sliders/skim_px.mjs job.json
//
// job.json: {in: "<codes.f32>", out: "<display.f32>", n: <pixels>, mode: 0|1|2, looks: [{…}, …]}
// in: float32 code values, n × RGB, as the camera wrote them (code / 1023, narrow range left as recorded).
// out: float32 display values (0…1, what the canvas shows), looks × n × RGB.
// mode (the Viewer's, gradeDraw): 1 S-Log3 → Rec.709 (lkSl3; Exposure is a shift of the code in the table, so the
// look runs with ev 0), 2 the other log profiles' filter (HLG, S-Log2: LK_FS mode 2), 0 as shot (Rec.709).
// Modes 0 and 2 see the browser's picture: narrow-range codes expanded to full range.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PAGE = path.resolve(HERE, '../../../design/handoff/lumina-skim/Lumina Skim v3.dc.html');

export function loadLook(page = PAGE) {
  const src = fs.readFileSync(page, 'utf8');
  const a = src.indexOf('// LOOK-BEGIN'), b = src.indexOf('// LOOK-END');
  if (!(a > 0 && b > a)) throw new Error('the page has no LOOK block');
  const ev = /static EV_CODE = ([^;]+);/.exec(src);
  if (!ev) throw new Error('the page has no EV_CODE');
  return new Function('class Component {\n' + src.slice(a, b) + '\n static EV_CODE = ' + ev[1] + ';\n}\nreturn Component;')();
}

// The picture the look starts from, per mode (LK_FS main, before tone).
export function display(C, code, mode, ev) {
  if (mode === 1) return C.lkSl3(code, ev ? ev * C.EV_CODE : 0);
  let c = code.map(v => Math.max(0, Math.min(1, (v * 1023 - 64) / 876)));
  if (mode === 2) {
    c = c.map(v => (v - 0.5) * 1.35 + 0.5);
    const y = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    c = c.map(v => Math.max(0, Math.min(1, (y + (v - y) * 1.45) * 0.96)));
  }
  return c;
}

export function run(job, C = loadLook()) {
  const inp = new Float32Array(fs.readFileSync(job.in).buffer.slice(0));
  const n = job.n, out = new Float32Array(job.looks.length * n * 3);
  job.looks.forEach((L, li) => {
    const ev = C.lkGet(L, 'ev'), look = job.mode === 1 ? {...L, ev: 0} : L, u = C.lkU(look);
    for (let i = 0; i < n; i++) {
      const o = C.lkPx(display(C, [inp[i * 3], inp[i * 3 + 1], inp[i * 3 + 2]], job.mode, ev), u), k = (li * n + i) * 3;
      out[k] = o[0]; out[k + 1] = o[1]; out[k + 2] = o[2];
    }
  });
  fs.writeFileSync(job.out, Buffer.from(out.buffer));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const C = loadLook();
  for (const j of Array.isArray(jobs) ? jobs : [jobs]) run(j, C);
}
