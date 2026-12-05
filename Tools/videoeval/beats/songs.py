#!/usr/bin/env python3
"""Songs with a known beat grid, for measuring beat finders.

Two kinds:
  click   a click track: a high click on each downbeat, lower ones on the other beats, some with swung eighths or a
          tempo that drifts (a live player), some starting mid-bar.
  loops   GarageBand's Apple Loops (loops.py: beat count, 4/4, each starts on its own downbeat) from one folder and
          tempo, arranged in sections of 4 or 8 bars (drums in or out, instruments changing at the section lines), the
          whole resampled to another tempo, sometimes started mid-bar. Styles: band (drums), nodrums (guitars,
          keys, bass, strings: the acoustic music trip films use), sparse (one instrument).

    songs.py LOOPS_JSON OUT [--n 60] [--seed 1]

writes OUT/songs/<id>.f32 (22050 Hz mono) and OUT/manifest.jsonl: {id, path, kind, style, bpm, beats, downbeats,
phrases}. Beats are seconds; phrases are the section starts (bar lines where the arrangement changes).
"""
import argparse, hashlib, json, os, subprocess
import numpy as np

FS = 22050


def decode(loop, cache):
    path = loop['path']
    key = os.path.join(cache, hashlib.sha1(path.encode()).hexdigest()[:16] + '.f32')
    if not os.path.exists(key):
        subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y', '-i', path, '-ac', '1', '-ar', str(FS), '-f', 'f32le', key], check=True)
    x = np.fromfile(key, np.float32).astype(np.float64)
    # the AAC priming ffmpeg leaves in front of a CAF's first frame (loops.py reads it from 'pakt')
    return x[int(round(loop.get('priming', 0) / loop.get('rate', 44100) * FS)):]


def click_song(rng, i):
    bpm = float(rng.uniform(60, 180))
    dur = 40.0
    drift = rng.random() < 0.3
    swing = rng.random() < 0.3
    skip = int(rng.integers(0, 4)) if rng.random() < 0.5 else 0
    x = np.zeros(int(dur * FS))
    t, k, beats, downs = 0.5, skip, [], []
    period = 60 / bpm
    while t < dur - 1:
        beats.append(t)
        if k % 4 == 0:
            downs.append(t)
        f, amp = (1500, 1.0) if k % 4 == 0 else (800, 0.5)
        n = int(0.03 * FS); i0 = int(t * FS)
        x[i0:i0 + n] += amp * np.sin(2 * np.pi * f * np.arange(n) / FS) * np.exp(-np.arange(n) / (0.006 * FS))
        # an off-beat hat, swung or straight
        h = t + period * (0.62 if swing else 0.5)
        n2 = int(0.01 * FS); i2 = int(h * FS)
        if i2 + n2 < len(x):
            x[i2:i2 + n2] += 0.2 * rng.standard_normal(n2) * np.exp(-np.arange(n2) / (0.002 * FS))
        if drift:
            period *= 1 + 0.03 * np.sin(2 * np.pi * t / dur) / (dur / period) * 4
        t += period; k += 1
    x += rng.standard_normal(len(x)) * 0.003
    return x, dict(kind='click', style=('swing' if swing else 'straight') + ('+drift' if drift else ''), bpm=bpm,
                   beats=beats, downbeats=downs, phrases=[])


def loop_song(rng, groups, style, cache):
    keys = [k for k, v in groups.items() if style_ok(v, style)]
    key = keys[int(rng.integers(len(keys)))]
    loops = groups[key]
    drums = [l for l in loops if l['category'] in ('Drums', 'Percussion')]
    inst = [l for l in loops if l['category'] not in ('Drums', 'Percussion', 'Sound Effect', 'Vocals', 'Mixed')]
    bpm0 = loops[0]['bpm']
    bar = 4 * 60 / bpm0
    sections, t_bars = [], 0
    while t_bars < 24:
        nb = int(rng.choice([4, 8]))
        if style == 'sparse':
            parts = [inst[int(rng.integers(len(inst)))]]
        else:
            k = int(rng.integers(1, min(3, len(inst)) + 1))
            parts = [inst[j] for j in rng.choice(len(inst), k, replace=False)]
            if style == 'band' and drums and (rng.random() < 0.8 or not sections):
                parts.append(drums[int(rng.integers(len(drums)))])
        sections.append((t_bars, nb, parts)); t_bars += nb
    x = np.zeros(int((t_bars + 1) * bar * FS) + FS)
    for b0, nb, parts in sections:
        for p in parts:
            y = decode(p, cache)
            lb = max(1, round(p['beats'] / 4))  # the loop's bars
            y = y[:int(lb * bar * FS)]
            g = 10 ** (rng.uniform(-8, 0) / 20) / (np.sqrt((y ** 2).mean()) + 1e-9) * 0.05
            for r in range(0, nb, lb):
                if r + lb > nb:
                    break
                i0 = int((b0 + r) * bar * FS)
                x[i0:i0 + len(y)] += y * g
    # another tempo: resample the whole (pitch moves with it; the grid scales by 1/f)
    f = float(rng.uniform(0.8, 1.25))
    n = int(len(x) / f)
    x = np.interp(np.arange(n) * f, np.arange(len(x)), x)
    bpm = bpm0 * f
    period = 60 / bpm
    nbeats = t_bars * 4
    grid = np.arange(nbeats) * period
    # start mid-bar sometimes, and after a little silence
    skip = int(rng.integers(1, 4)) if rng.random() < 0.4 else 0
    cut = skip * period
    lead = float(rng.uniform(0, 1.5))
    x = np.concatenate([np.zeros(int(lead * FS)), x[int(cut * FS):]])
    beats = [b - cut + lead for b in grid[skip:]]
    downs = [grid[k] - cut + lead for k in range(0, nbeats, 4) if k >= skip]
    phrases = [b0 * 4 * period - cut + lead for b0, _, _ in sections if b0 * 4 >= skip]
    x = x[:int((beats[-1] + period) * FS)]
    return x, dict(kind='loops', style=style, bpm=bpm, beats=beats, downbeats=downs, phrases=phrases,
                   src=f'{key[0]} {key[1]}', sections=[[b0, nb, [p['category'] for p in parts]] for b0, nb, parts in sections])


def style_ok(loops, style):
    inst = [l for l in loops if l['category'] not in ('Drums', 'Percussion', 'Sound Effect', 'Vocals', 'Mixed')]
    drums = [l for l in loops if l['category'] in ('Drums', 'Percussion')]
    return len(inst) >= 3 and (style != 'band' or len(drums) >= 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('loops'); ap.add_argument('out')
    ap.add_argument('--n', type=int, default=60)
    ap.add_argument('--seed', type=int, default=1)
    a = ap.parse_args()
    rng = np.random.default_rng(a.seed)
    rows = [r for r in json.load(open(a.loops)) if r['sig'] == '4/4' and r['beats'] % 4 == 0 and 'Drummer' not in r['folder']]
    groups = {}
    for r in rows:
        groups.setdefault((r['folder'], r['bpm']), []).append(r)
    os.makedirs(os.path.join(a.out, 'songs'), exist_ok=True)
    cache = os.path.join(a.out, 'loopcache'); os.makedirs(cache, exist_ok=True)
    man = open(os.path.join(a.out, 'manifest.jsonl'), 'w')
    styles = ['click', 'band', 'nodrums', 'band', 'nodrums', 'sparse']
    for i in range(a.n):
        st = styles[i % len(styles)]
        x, rec = click_song(rng, i) if st == 'click' else loop_song(rng, groups, st, cache)
        x = x / (np.abs(x).max() + 1e-9) * 0.8
        p = os.path.join(a.out, 'songs', f's{i:03d}.f32')
        x.astype(np.float32).tofile(p)
        rec.update(id=f's{i:03d}', path=p, dur=round(len(x) / FS, 2))
        for k in ('beats', 'downbeats', 'phrases'):
            rec[k] = [round(float(v), 4) for v in rec[k]]
        rec['bpm'] = round(rec['bpm'], 3)
        man.write(json.dumps(rec) + '\n')


if __name__ == '__main__':
    main()
