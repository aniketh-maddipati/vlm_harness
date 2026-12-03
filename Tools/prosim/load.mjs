// prosim: one shoot from ~/LuminaEvidence/culleval/shoots.json → what the page's own core makes of it
// (rows, stacks, picks, flags) + the photographer's real keeps, matched by culleval's own matcher.
// Reads only (RAW heads, exiftool). Imports Tools/culleval (Gemini's), never edits it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { run } from '../culleval/lib/core.mjs';
import { measureAll, keyOf } from '../culleval/lib/measure.mjs';
import { seconds, truthGroups, matchExports } from '../culleval/lib/truth.mjs';

export const home = p => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
export const EV = home('~/LuminaEvidence/prosim');
const EXIFTOOL = fs.existsSync('/usr/local/bin/exiftool') ? '/usr/local/bin/exiftool' : fs.existsSync('/opt/homebrew/bin/exiftool') ? '/opt/homebrew/bin/exiftool' : 'exiftool';
const TAGS = ['DateTimeOriginal', 'ReleaseMode2', 'SequenceImageNumber', 'SequenceLength', 'ShutterCount', 'ExposureTime', 'FNumber', 'ISO', 'FocalLength', 'Orientation', 'LensModel', 'Model'];
const walk = (dir, re) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.name.startsWith('.') ? [] : e.isDirectory() ? walk(path.join(dir, e.name), re) : re.test(e.name) ? [path.join(dir, e.name)] : []).sort();

function exif(files) {
  const file = path.join(EV, 'cache/exif.json'); let cache = {};
  try { cache = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) {}
  const keys = new Map(files.map(f => [f, keyOf(f)])), todo = files.filter(f => !cache[keys.get(f)]);
  if (todo.length) {
    const args = path.join(EV, 'cache/args.txt'); fs.writeFileSync(args, todo.join('\n') + '\n');
    let out; try { out = execFileSync(EXIFTOOL, ['-fast', '-q', '-json', '-n', ...TAGS.map(t => '-' + t), '-@', args], { maxBuffer: 1 << 30 }); } catch (e) { out = e.stdout; if (!out || !out.length) throw e; }
    for (const r of JSON.parse(out.toString())) cache[keys.get(r.SourceFile)] = r;
    fs.rmSync(args); fs.writeFileSync(file, JSON.stringify(cache));
  }
  return new Map(files.map(f => [f, cache[keys.get(f)] || {}]));
}

const day = d => (d || '').slice(0, 10).replace(/:/g, '-');
const stamp = d => (d || '').replace(/^(\d{4}):(\d{2}):/, '$1-$2-');

// → { id, list, core, kept:Set, scope:Set, truth:{scene,repeat}, ex:Map, rowOf, stacks }
export async function loadShoot(id, { config = '~/LuminaEvidence/culleval/shoots.json', log = s => console.error(s) } = {}) {
  const sh = JSON.parse(fs.readFileSync(home(config), 'utf8')).shoots.find(s => s.id === id);
  if (!sh) throw new Error('no shoot ' + id);
  const dir = home(sh.raws); if (!fs.existsSync(dir)) throw new Error('not mounted: ' + dir);
  const inShoot = d => !(sh.dates && !sh.dates.includes(day(d))) && !(sh.datesExclude && sh.datesExclude.includes(day(d))) && !(sh.from && stamp(d) < sh.from) && !(sh.to && stamp(d) > sh.to);
  const all = walk(dir, /\.arw$/i), ex = exif(all), seen = new Set();
  const files = all.filter(f => { const e = ex.get(f); if (!inShoot(e.DateTimeOriginal)) return false; const k = e.ShutterCount != null ? 's' + e.ShutterCount : f; if (seen.has(k)) return false; seen.add(k); return true; });
  const measured = await measureAll(files, path.join(EV, 'cache/measure.json'), { jobs: 4, log });
  const list = files.map(f => measured.get(f)).filter(p => p && !p.err), ids = list.map(p => p.path);
  const frames = ids.map(f => { const e = ex.get(f); return { id: f, name: path.basename(f), date: e.DateTimeOriginal, t: seconds(e.DateTimeOriginal), seq: e.SequenceImageNumber ?? null, shutter: e.ShutterCount ?? null, lens: e.LensModel || '', fl: e.FocalLength || 0, orient: e.Orientation || 1, exp: e.ExposureTime, fnum: e.FNumber, iso: e.ISO, body: e.Model || '' }; });
  const truth = truthGroups(frames), core = run(list);
  const listed = (sh.keeps || []).flatMap(f => JSON.parse(fs.readFileSync(home(f), 'utf8')).exports);
  const own = path.join(home('~/LuminaEvidence/culleval/keeps'), id + '.json');
  const exps = [...(fs.existsSync(own) ? JSON.parse(fs.readFileSync(own, 'utf8')).exports : []), ...listed].filter(e => inShoot(e.date));
  const m = matchExports(frames, exps);
  return { id, list, ids, frames, core, kept: m.kept, scope: new Set(ids.filter(x => !m.ambiguous.has(x))), truth, unmatched: m.unmatched.length, bodies: new Set(frames.map(f => f.body)).size };
}
