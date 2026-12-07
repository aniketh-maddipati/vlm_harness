#!/usr/bin/env python3
"""Every draggable in Skim, measured in WebKit (docs/motion/MOTION.md, motion charter item 8).

skim-drag-frames.mjs measures the same draggables in Chromium. This is its WebKit twin: the real Skim page in the
probe's WKWebView (app mode: the app's files, served through lumina://), driven by real AppKit mouse and wheel events
(mouseDown / mouseDragged / mouseUp, one move every --pace ms), over clips cut from the T7 fixtures with ffmpeg.
Per draggable:
  move → frame    from a move (pointermove or wheel, in capture) to the next frame's requestAnimationFrame: the frame that
                  draws it (WebKit's clock is whole milliseconds)
  frame p95       requestAnimationFrame to requestAnimationFrame from the press to the release; skipped = gaps over
                  1.5 frames (a frame is the run's median gap: 16.7 ms at 60 Hz, 8.3 ms at 120 Hz)
  handler p95     the page's work for one move: window capture → window bubble
  under pointer   the moved thing (a playhead) where the pointer is, on the frame after the move, within 1.5 px; for
                  bar-hover, the frame above the bar is the strip's frame for the pointer's time, on the frame after the move
The Viewer's bar (playback charter): bar-hover (a pointer passing over the bar, no button: the frame from the clip's strip),
bar-drag (a seek drag with the strip: the picture waits for the release), and two times in ms, p95 ≤ 100:
  seek on release   from the release (a drag's, and 8 clicks on the bar) to the clip's new frame presented
  play start        from Space to the first frame presented playing (8 times)
  input gap p50   the time between two moves as the page saw them (the driver's pace, as delivered)
Gate (--gate): move → frame p95 ≤ 1 frame + 1 ms and 0 skipped, for every draggable but the reported-only rows.
120 Hz: the app's WKWebView renders the page near 60 FPS on a 120 Hz panel (WebKit's default; the app does not change
it), so the frame here is the 60 Hz one; --pace 8 sends moves at 120 Hz into it.

  python3 Tests/web/skim-webkit-frames.py [--out DIR] [--pace 16] [--moves 48] [--only a,b] [--gate] [--no-run]
Run it guarded, under nice, with the screen lock (it opens the probe's invisible window):
  python3 Scripts/test_guard.py run --name video-skim-frames --limit 600 --screen -- nice -n 10 python3 Tests/web/skim-webkit-frames.py
Needs the probe built (swift build -c release --package-path Tools/LuminaProbe), ffmpeg, and the T7 mounted.
"""
import argparse, base64, json, os, subprocess, sys, time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
T7 = Path('/Volumes/T7/Lumina/fixtures/video')
REPORTED = {'look-slider'}
MS_GATE = 100   # seek on release, play start: p95 ≤ 100 ms   # the Color panel's slider: grade-panel's, reported only

ap = argparse.ArgumentParser()
ap.add_argument('--out', default=str(Path.home() / 'LuminaEvidence/motion/webkit' / time.strftime('%Y%m%d-%H%M%S')))
ap.add_argument('--pace', type=float, default=16)
ap.add_argument('--moves', type=int, default=48)
ap.add_argument('--only', default='')
ap.add_argument('--gate', action='store_true')
ap.add_argument('--diag', action='store_true', help='time every media / audio / canvas / DOM call and callback (slows the page)')
ap.add_argument('--no-run', action='store_true', help='write the scenario only')
ap.add_argument('--probe', default=str(ROOT / 'Tools/LuminaProbe/.build/release/lumina-probe'))
ap.add_argument('--limit', type=int, default=420, help='the probe run deadline, s')
A = ap.parse_args()
OUT = Path(A.out); FIX = OUT / 'fixtures'; FIX.mkdir(parents=True, exist_ok=True)
ONLY = [x for x in A.only.split(',') if x]

# ---- fixtures: four short H.264 clips and a song, cut from the T7 (never a card) -----------------------------------
def ff(*a): subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', *a], check=True)
clips = {}
for i in range(1, 5):
    src = T7 / 'skim-test-vp9' / f'C000{i}.MP4'
    if not src.exists(): sys.exit(f'no fixture {src} (is the T7 mounted?)')
    dst = FIX / f'C000{i}.mp4'
    if not dst.exists():
        ff('-i', str(src), '-t', '6', '-an', '-vf', 'scale=320:-2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30',
           '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(dst))
    clips[dst.name] = base64.b64encode(dst.read_bytes()).decode()
sheet = FIX / 'strip-C0001.jpg'   # the clip's frame strip, as ingest makes it: 4 a second, 160 × 90, 6 × 4
if not sheet.exists():
    ff('-i', str(FIX / 'C0001.mp4'), '-vf', 'fps=4,scale=160:90,tile=6x4', '-frames:v', '1', '-q:v', '5', str(sheet))
STORY = {'src':'data:image/jpeg;base64,' + base64.b64encode(sheet.read_bytes()).decode(), 'cols':6, 'rows':4, 'n':24, 'tw':160, 'th':90, 'dt':0.25, 't0':0.125}
song = FIX / 'Song.m4a'
if not song.exists():
    ff('-stream_loop', '-1', '-i', str(T7 / 'a7m3-day1/CLIP/C0001.MP4'), '-vn', '-t', '40', '-c:a', 'aac', '-b:a', '96k', str(song))
song64 = base64.b64encode(song.read_bytes()).decode()

# ---- the page side -------------------------------------------------------------------------------------------------
RECORDER = r'''
if (window.__drag) return true;
const R = window.__drag = {on:false, armed:false, frames:[], h:[], moves:[], gaps:[], lag:[], probe:null};
let last = 0; const tick = t => { if (R.on && last) R.frames.push(t - last); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
let t0 = 0, tFirst = 0, x = 0, tEnd = 0, pend = false, lastMove = 0;
const cap = e => { if (!R.on) return; t0 = performance.now(); tEnd = t0; x = e.clientX;
  if (lastMove) R.gaps.push(t0 - lastMove); lastMove = t0;
  if (!pend) { pend = true; tFirst = t0; requestAnimationFrame(() => { pend = false; R.h.push(tEnd - t0); R.lag.push(performance.now() - tFirst); const px = x;
    if (R.probe) { const at = R.probe(px); R.moves.push(at == null ? null : Math.abs(at - px)); } }); } };
const bub = () => { if (R.on) tEnd = performance.now(); };
for (const k of ['pointermove', 'wheel']) window.addEventListener(k, cap, {capture:true, passive:true});
const who = e => { const t = e.target; return t && t.closest ? ((t.closest('[data-lumina]') || t).getAttribute('data-lumina') || t.tagName) : '?'; };
for (const k of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture']) window.addEventListener(k, e => { if (R.on || R.armed) R.ev.push([k, Math.round(performance.now()), who(e)]); }, true);
window.addEventListener('wheel', e => { if (R.on) R.wheels++; }, {capture:true, passive:true});
window.addEventListener('pointerdown', () => { if (R.armed) { R.armed = false; R.on = true; } }, true);
// where a long frame went: slow drawImage / currentTime calls, and the main thread's own gaps (a 4 ms timer)
R.slow = []; const slow = (what, t0) => { const d = performance.now() - t0; if ((R.on) && d > 30) R.slow.push([what, Math.round(d), Math.round(t0)]); };
const di = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (src, ...a) { const t0 = performance.now(); try { return di.call(this, src, ...a); } finally { slow('drawImage ' + (src && src.tagName || src && src.constructor && src.constructor.name), t0); } };
const ct = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime'); Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {get() { return ct.get.call(this); }, set(v) { const t0 = performance.now(); ct.set.call(this, v); slow('currentTime=', t0); }, configurable:true});
if (window.__wfDiag) {   // --diag: every media / audio / canvas / DOM call, timer, frame callback and listener added from here on, timed
  const wrapP = (P, name) => { if (!P) return; for (const k of Object.getOwnPropertyNames(P)) { const d = Object.getOwnPropertyDescriptor(P, k); if (!d || k === 'constructor') continue;
    if (typeof d.value === 'function') { const f = d.value; try { P[k] = function (...a) { const t0 = performance.now(); try { return f.apply(this, a); } finally { slow(name + '.' + k, t0); } }; } catch (x) {} }
    else if (d.set && d.configurable) { try { Object.defineProperty(P, k, {get:d.get, set(v) { const t0 = performance.now(); d.set.call(this, v); slow(name + '.' + k + '=', t0); }, configurable:true}); } catch (x) {} } } };
  for (const [P, n] of [[HTMLMediaElement.prototype, 'media'], [window.BaseAudioContext && BaseAudioContext.prototype, 'audioctx'], [window.AudioContext && AudioContext.prototype, 'AudioContext'],
    [AudioNode.prototype, 'node'], [AudioParam.prototype, 'param'], [window.AudioScheduledSourceNode && AudioScheduledSourceNode.prototype, 'source'], [Storage.prototype, 'storage'],
    [HTMLCanvasElement.prototype, 'canvas'], [Element.prototype, 'element'], [Document.prototype, 'document'],
    [window.WebGLRenderingContext && WebGLRenderingContext.prototype, 'gl'], [window.WebGL2RenderingContext && WebGL2RenderingContext.prototype, 'gl2']]) wrapP(P, n);
  const AC = window.AudioContext; if (AC) window.AudioContext = window.webkitAudioContext = function (...a) { const t0 = performance.now(); try { return new AC(...a); } finally { slow('new AudioContext', t0); } };
  const wrapCb = (orig, n) => function (cb, ...a) { if (typeof cb !== 'function') return orig.call(this, cb, ...a); const g = function (...b) { const t0 = performance.now(); try { return cb.apply(this, b); } finally { slow(n + ' ' + (cb.name || String(cb).slice(0, 90).replace(/\s+/g, ' ')), t0); } }; return orig.call(this, g, ...a); };
  window.setTimeout = wrapCb(window.setTimeout, 'timeout'); window.requestAnimationFrame = wrapCb(window.requestAnimationFrame, 'raf');
  const ael = EventTarget.prototype.addEventListener; EventTarget.prototype.addEventListener = function (t, cb, o) { if (typeof cb !== 'function') return ael.call(this, t, cb, o);
    if (!cb.__w) cb.__w = function (...b) { const t0 = performance.now(); try { return cb.apply(this, b); } finally { slow('on' + t + ' ' + (cb.name || String(cb).slice(0, 90).replace(/\s+/g, ' ')), t0); } }; return ael.call(this, t, cb.__w, o); };
}
let tl = performance.now(); setInterval(() => { const t = performance.now(); if (R.on && t - tl > 60) R.slow.push(['main thread gap', Math.round(t - tl), Math.round(tl)]); tl = t; }, 4);
window.addEventListener('pointerup', () => { if (R.on && !R.wheel) R.on = false; }, true);
// the bar's two times: release → the new frame presented, Space → the first frame presented playing
R.ms = {seek:[], play:[]}; R.timing = '';
const vidNow = () => { const d = window.luminaSkimDebug && window.luminaSkimDebug('viewer'), e = d && document.querySelector('[data-pic][data-clip="' + d.cur + '"] video'); return e || document.querySelector('[data-lumina="clip-row"] video'); };
const shown = (v, t0, out) => { let done = false; const f = () => { if (!done) { done = true; out.push(Math.round((performance.now() - t0) * 10) / 10); } };
  if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(f); else requestAnimationFrame(() => requestAnimationFrame(f)); setTimeout(() => { if (!done) { done = true; out.push(null); } }, 2000); };
window.addEventListener('pointerup', () => { if (!R.timing.includes('seek')) return; const t0 = performance.now(), v = vidNow(); if (!v) return;
  const on = () => { v.removeEventListener('seeked', on); shown(v, t0, R.ms.seek); }; v.addEventListener('seeked', on); }, true);
window.addEventListener('keydown', e => { if (!R.timing.includes('play') || e.code !== 'Space') return; const t0 = performance.now(), v = vidNow(); if (!v || !v.paused) return;
  const on = () => { v.removeEventListener('playing', on); shown(v, t0, R.ms.play); }; v.addEventListener('playing', on); }, true);
R.start = (sel, wheel) => {
  R.probe = sel === 'peek' ? px => { const B = document.querySelector('[data-lumina="scrub"]'), d = window.luminaSkimDebug('story'), c = window.luminaSkimDebug('viewer'); if (!B || !d.peek) return null;
      const r = B.getBoundingClientRect(), f = window.luminaSkimDebug('facts').find(x => x.id === c.cur), dur = f && f.dur, s = window.__story; if (!dur || !s) return null;
      const t = (px - r.x) / r.width * dur, want = 's' + Math.max(0, Math.min(s.n - 1, Math.round((t - (s.t0 || 0)) / s.dt))); return d.peek === want ? px : px + 99; } :
    sel ? () => { const e = document.querySelector(sel); if (!e || e.style.display === 'none') return null; const r = e.getBoundingClientRect(); return r.x + r.width / 2; } : null;
  for (const k of ['pointermove', 'mousemove', 'wheel']) { window.removeEventListener(k, bub); window.addEventListener(k, bub, {passive:true}); }
  Object.assign(R, {frames:[], h:[], moves:[], gaps:[], lag:[], ev:[], slow:[], wheels:0, wheel:!!wheel, on:!!wheel, armed:!wheel}); lastMove = 0; return true; };
R.stop = () => { R.on = false; R.armed = false; return {frames:R.frames.slice(), h:R.h.slice(), moves:R.moves.slice(), gaps:R.gaps.slice(), lag:R.lag.slice(), ev:R.ev.slice(), wheels:R.wheels, slow:R.slow.slice()}; };
return true;
'''

def files_js(sel, files, mime):
    return ('const F = ' + json.dumps(files) + ', dt = new DataTransfer();'
            'for (const [n, b] of Object.entries(F)) { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);'
            f' dt.items.add(new File([u], n, {{type:{json.dumps(mime)}, lastModified:Date.UTC(2026, 11, 1, 10, 0, 0) + Object.keys(F).indexOf(n) * 60000}})); }}'
            f'const inp = document.querySelector({json.dumps(sel)}); if (!inp) return "no input"; inp.files = dt.files;'
            'inp.dispatchEvent(new Event("change", {bubbles:true})); return dt.files.length;')

BOX = 'const bx = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? r : null; };'
def path_js(body): return BOX + body

steps = []
def S(**k): k.setdefault('invariants', False); steps.append(k)   # the probe's invariants are Pick's (its page host)
def key(k, cmd=False, times=1, settle=200): S(**{'do':'key', 'k':k, 'cmd':cmd, 'times':times, 'gapMs':60}); S(**{'do':'wait', 'ms':settle})
def wait(ms): S(**{'do':'wait', 'ms':ms})
def js(src, t=10000): S(**{'do':'js', 'src':src, 'timeoutMs':t})
def until(src, what, t=20000): S(**{'do':'waitFor', 'js':src, 'what':what, 'timeoutMs':t})
def click_js(src):   # a click where the page says: a press and a release at one point
    S(**{'do':'drag', 'js':path_js(src), 'steps':1, 'paceMs':0}); wait(150)
def drag(name, probe, src, after=None, hover=False):
    if ONLY and name not in ONLY: return
    js(f'return __drag.start({json.dumps(probe)}, false)' + ('; __drag.armed = false; __drag.on = true;' if hover else ''))
    S(**{'do':'drag', 'js':path_js(src), 'steps':A.moves, 'paceMs':A.pace, 'hover':hover})
    if hover: js('__drag.on = false; return true')
    S(**{'do':'dump', 'name':'drag-' + name, 'js':'return __drag.stop()'})
    wait(200)
    for a in after or []: a()
def wheel(name, at, dx=0, dy=0, ctrl=False, flip=0, after=None):   # at: (x, y) or a selector (its centre)
    if ONLY and name not in ONLY: return
    js('return __drag.start(null, true)')
    S(**{'do':'wheel', **({'sel':at} if isinstance(at, str) else {'x':at[0], 'y':at[1]}), 'dx':dx, 'dy':dy, 'ctrl':ctrl, 'flipEvery':flip, 'frames':A.moves, 'paceMs':A.pace, 'name':'wheel-' + name})
    S(**{'do':'dump', 'name':'drag-' + name, 'js':'return __drag.stop()'})
    for a in after or []: a()

CLOCK = 'try { const a = JSON.parse(localStorage.getItem("lumina-skim:clock") || "[]")[0]; if (a && a.done != null) return true; } catch (x) {} return document.querySelectorAll("[data-gi]").length >= 4;'

js(('window.__wfDiag = true;' if A.diag else '') + RECORDER)
js(files_js('input[type=file][webkitdirectory]', clips, 'video/mp4'), 30000)
until(CLOCK, 'clips read', 60000)
js('const b = document.querySelector("[data-lumina=\\"sort-now\\"]"); if (b) b.click(); return !!b'); wait(400)
click_js('return [2, 600, 2, 600]')

# 1–2: the Viewer's band
S(**{'do':'dblclick', 'sel':'[data-gi="0"]'}); wait(1200)
until('return !!document.querySelector("[data-lumina=\\"scrub\\"]")', 'the Viewer')
drag('viewer-seek', '[data-lumina="scrub-head"]', 'const B = bx("[data-lumina=\\"scrub\\"]"); return [B.x + B.width * 0.1, B.y + B.height / 2, B.x + B.width * 0.9, B.y + B.height / 2]')
BAR = ['bar-hover', 'bar-drag', 'seek-release', 'play-start']
if not ONLY or any(x in ONLY for x in BAR):
    js('window.__story = ' + json.dumps(STORY) + '; window.luminaSkimDebug("story", {story:window.__story}); return window.luminaSkimDebug("story").on')
    key('0', settle=400)
    click_js('const B = bx("[data-lumina=\\"scrub\\"]"); return [B.x + B.width * 0.05, B.y - 120, B.x + B.width * 0.05, B.y - 120]')   # off the bar
drag('bar-hover', 'peek', 'const B = bx("[data-lumina=\\"scrub\\"]"); return [B.x + B.width * 0.05, B.y + B.height / 2, B.x + B.width * 0.95, B.y + B.height / 2]', hover=True)
if not ONLY or 'bar-drag' in ONLY or 'seek-release' in ONLY:
    js('__drag.timing = "seek"; __drag.ms.seek = []; return true')
drag('bar-drag', '[data-lumina="scrub-head"]', 'const B = bx("[data-lumina=\\"scrub\\"]"); return [B.x + B.width * 0.1, B.y + B.height / 2, B.x + B.width * 0.9, B.y + B.height / 2]')
if not ONLY or 'seek-release' in ONLY:
    js('__drag.timing = "seek"; return true')
    for k in range(8):
        f = [0.15, 0.7, 0.35, 0.9, 0.05, 0.55, 0.25, 0.8][k]
        click_js(f'const B = bx("[data-lumina=\\"scrub\\"]"); const x = B.x + B.width * {f}, y = B.y + B.height / 2; return [x, y, x, y]'); wait(350)
if not ONLY or 'play-start' in ONLY:
    js('__drag.timing = "play"; __drag.ms.play = []; return true')
    for k in range(8): key('Space', settle=600); key('Space', settle=300)
if not ONLY or any(x in ONLY for x in BAR):
    S(**{'do':'dump', 'name':'ms-bar', 'js':'__drag.timing = ""; return __drag.ms'})
    js('window.luminaSkimDebug("story", {story:null}); return true')
if not ONLY or 'viewer-range-edge' in ONLY:
    click_js('const B = bx("[data-lumina=\\"scrub\\"]"); const x = B.x + B.width * 0.2, y = B.y + B.height / 2; return [x, y, x, y]'); key('i', settle=150)
    click_js('const B = bx("[data-lumina=\\"scrub\\"]"); const x = B.x + B.width * 0.5, y = B.y + B.height / 2; return [x, y, x, y]'); key('o', settle=250)
drag('viewer-range-edge', None, 'const B = bx("[data-lumina=\\"scrub\\"]"); return [B.x + B.width * 0.5 - 1, B.y + B.height / 2, B.x + B.width * 0.85, B.y + B.height / 2]')

# 3–6: the Reel (every clip a range), its trims, its pan, the song lane
key('Escape', settle=400)
js('const R = {}; window.luminaSkimDebug("facts").forEach(c => { R[c.id] = [[0.5, 4.5, "keep"]]; }); window.luminaSkimDebug("rangesSet", R); return Object.keys(R).length')
key('3', cmd=True, settle=800)
until('return !!document.querySelector("[data-lumina=\\"reel-strip\\"]")', 'the Reel')
drag('reel-seek', '[data-lumina="reel-head"]', 'const B = bx("[data-lumina=\\"reel-strip\\"]"); return [B.x + B.width * 0.1, B.y + 2, B.x + B.width * 0.9, B.y + 2]')
if not ONLY or 'reel-trim' in ONLY: key('v', settle=400)
drag('reel-trim', None, 'const B = window.luminaSkimDebug("band"), s = B.S[1], x = B.box.x + (s.at + s.len) / B.L * B.box.w, y = B.box.y + B.lay.L[B.lane].y + B.lay.L[B.lane].h / 2; return [x - 1, y, x - B.box.w * 0.08, y]',
     after=[lambda: key('z', cmd=True)])
if not ONLY or 'reel-pan' in ONLY:
    key('=', times=3, settle=200)
wheel('reel-pan', '[data-lumina="reel-strip"]', dx=80, after=[lambda: wait(600), lambda: key('0', settle=200)])
if not ONLY or 'song-scrub' in ONLY:
    js(files_js('[data-lumina="reel-music-input"]', {'Song.m4a': song64}, 'audio/mp4'), 30000)
    until('return !!document.querySelector("[data-lumina=\\"track-canvas\\"]")', 'the song lane', 20000); wait(600)
drag('song-scrub', '[data-lumina="track-head"]', 'const B = bx("[data-lumina=\\"track-canvas\\"]"); return [B.x + B.width * 0.1, B.y + B.height / 2, B.x + B.width * 0.8, B.y + B.height / 2]')

# 7–8: the Sort grid
def sort(): key('2', cmd=True, settle=600); key('Escape', settle=300)
if not ONLY or 'grid-zoom' in ONLY: sort()
wheel('grid-zoom', (700, 450), dy=-12, ctrl=True, flip=8, after=[lambda: key('0', settle=300)])
if not ONLY or 'grid-select' in ONLY: sort()
drag('grid-select', None, 'const B = bx("[data-screen-label=\\"Grid\\"]") || bx("[data-screen-label=\\"Takes\\"]"); return [B.x + B.width - 30, B.y + 20, B.x + B.width * 0.3, B.y + B.height * 0.7]')

# 9: the Color panel's slider (grade-panel's: reported only)
if not ONLY or 'look-slider' in ONLY:
    sort(); S(**{'do':'dblclick', 'sel':'[data-gi="0"]'}); wait(1200)
drag('look-slider', None, 'const B = bx("[data-lumina=\\"viewer-rail\\"] [role=\\"slider\\"]") || bx("[data-lumina=\\"slider\\"]"); return [B.x + B.width / 2, B.y + B.height / 2, B.x + B.width * 0.9, B.y + B.height / 2]',
     after=[lambda: key('z', cmd=True)])
S(**{'do':'snap', 'name':'end'})

scen = {'mode':'app', 'page':'Lumina Skim v3.dc.html', 'size':[1440, 900], 'deadline':A.limit, 'storageWrites':True,
        'ready':'return !!window.__probe && !!document.querySelector("input[type=file]")', 'steps':steps}
sp = OUT / 'skim-webkit-frames.json'; sp.write_text(json.dumps(scen))
print(f'scenario {sp} ({sp.stat().st_size // 1024} KB, {len(steps)} steps)')
if A.no_run: sys.exit(0)

# ---- run and read ---------------------------------------------------------------------------------------------------
RUN = OUT / 'run' / 'skim-webkit-frames'   # the probe writes into a folder named after the scenario
t0 = time.time()
r = subprocess.run([A.probe, 'run', str(sp), '--out', str(RUN.parent), '--deadline', str(A.limit)], capture_output=True, text=True)
print(f'probe exit {r.returncode} in {time.time() - t0:.0f} s')
for line in (r.stdout + r.stderr).splitlines()[-25:]: print('  | ' + line[:220])

def pct(a, q):
    s = sorted(a); return s[min(len(s) - 1, int(q * len(s)))] if s else float('nan')
NAMES = ['viewer-seek', 'bar-hover', 'bar-drag', 'viewer-range-edge', 'reel-seek', 'reel-trim', 'reel-pan', 'song-scrub', 'grid-zoom', 'grid-select', 'look-slider']
rows = []
for n in NAMES:
    if ONLY and n not in ONLY: continue
    f = RUN / f'drag-{n}.json'
    if not f.exists(): print(f'{n:18} not measured (no dump: the run stopped before it)'); rows.append({'name':n, 'measured':False}); continue
    d = json.loads(f.read_text()); fr = d.get('frames') or []
    if len(fr) < 5: print(f'{n:18} not measured ({len(fr)} frames: the drag did not reach the page)'); rows.append({'name':n, 'measured':False}); continue
    refresh = pct(fr, 0.5); skipped = sum(1 for x in fr if x > refresh * 1.5)
    under = [v for v in d.get('moves') or [] if v is not None]; off = sum(1 for v in under if v > 1.5)
    row = {'name':n, 'measured':True, 'frames':len(fr), 'refreshMs':round(refresh, 2), 'frameP95':round(pct(fr, 0.95), 2), 'frameMax':round(max(fr), 2),
           'skipped':skipped, 'lagP95':round(pct(d.get('lag') or [float('nan')], 0.95), 2), 'handlerP95':round(pct(d.get('h') or [0], 0.95), 2), 'inputGapP50':round(pct(d.get('gaps') or [0], 0.5), 2),
           'underPointer':f'{len(under) - off}/{len(under)}' if under else 'n/a', 'offPxP95':round(pct(under, 0.95), 2) if under else None,
           'reportedOnly':n in REPORTED}
    row['pass'] = row['lagP95'] <= refresh + 1 and skipped == 0
    rows.append(row)
    print(f"{n:18} move → frame p95 {row['lagP95']:5.1f} ms · frame p95 {row['frameP95']:5.1f} ms (frame {refresh:4.1f}, max {row['frameMax']:5.1f}) · skipped {skipped:2} · handler p95 {row['handlerP95']:4.1f} ms"
          f" · input gap {row['inputGapP50']:4.1f} ms · under pointer {row['underPointer']}  {'ok' if row['pass'] else 'OVER'}{' (reported only)' if row['reportedOnly'] else ''}")
msf = RUN / 'ms-bar.json'
if msf.exists() and (not ONLY or any(x in ONLY for x in ('seek-release', 'play-start'))):
    M = json.loads(msf.read_text())
    for n, k in (('seek-release', 'seek'), ('play-start', 'play')):
        if ONLY and n not in ONLY: continue
        v = M.get(k) or []; got = [x for x in v if x is not None]
        if not got: print(f'{n:18} not measured'); rows.append({'name':n, 'measured':False}); continue
        row = {'name':n, 'measured':True, 'kind':'ms', 'n':len(v), 'missed':len(v) - len(got), 'p50':pct(got, 0.5), 'p95':pct(got, 0.95), 'max':max(got), 'all':v, 'reportedOnly':False}
        row['pass'] = row['p95'] <= MS_GATE and row['missed'] == 0; rows.append(row)
        print(f"{n:18} p50 {row['p50']:5.1f} ms · p95 {row['p95']:5.1f} ms · max {row['max']:5.1f} ms · {len(got)}/{len(v)} shown  {'ok' if row['pass'] else 'OVER'}")
(OUT / 'rows.json').write_text(json.dumps({'date':time.strftime('%Y-%m-%dT%H:%M:%S'), 'engine':'WebKit (WKWebView, probe)', 'pace':A.pace, 'moves':A.moves,
                                           'probeExit':r.returncode, 'rows':rows}, indent=1))
print(f'rows → {OUT / "rows.json"}')
bad = [x for x in rows if x.get('measured') and not x['pass'] and not x['reportedOnly']]
missing = [x for x in rows if not x.get('measured')]
if A.gate:
    print('FAIL ' + ', '.join(x['name'] for x in bad + missing) if bad or missing else 'all ok')
    sys.exit(1 if bad or missing else 0)
