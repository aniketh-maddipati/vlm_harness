#!/usr/bin/env python3
"""Synthetic sound-sync pairs from real clips' sound (16 kHz mono f32, as `SkimSignals` reads it).

Each related pair is two windows of one source, the second heard through a phone-like microphone: band-limited,
its own gain, automatic gain control, its own noise, a room (short reverb), sometimes wind and clipping, and a
clock that runs a little fast or slow. Both sides get their own noise above the source's floor, so the camera's
electronic self-noise is not what they share. Unrelated pairs are two windows that share no sound: other sources,
or the same source's non-overlapping parts (the same place, nothing in common), the case that fools a matcher.

    pairs.py CACHE OUT [--n 240] [--seed 1]

writes OUT/pairs/<id>.a.f32 / .b.f32 and OUT/manifest.jsonl: {id, a, b, kind, tier, truth, src, ...}. `truth` is
seconds B started after A, measured at the middle of the overlap (the clock drift moves it along the overlap).
"""
import argparse, json, os, sys
import numpy as np
from scipy import signal

FS = 16000


def load(cache):
    out = {}
    for f in sorted(os.listdir(cache)):
        if not f.endswith('.f32') or f.startswith('reel-'):
            continue
        x = np.fromfile(os.path.join(cache, f), np.float32).astype(np.float64)
        if len(x) < 12 * FS:
            continue
        out[f[:-4]] = x
    return out


def floor_rms(x):
    """The source's noise floor: the 10th percentile of 50 ms frame rms."""
    n = len(x) // 800
    r = np.sqrt((x[:n * 800].reshape(n, 800) ** 2).mean(1) + 1e-20)
    return float(np.percentile(r, 10)), float(np.sqrt((x ** 2).mean() + 1e-20))


def pink(n, rng):
    w = rng.standard_normal(n)
    b, a = [0.049922035, -0.095993537, 0.050612699, -0.004408786], [1, -2.494956002, 2.017265875, -0.522189400]
    p = signal.lfilter(b, a, w)
    return p / (p.std() + 1e-12)


def wind(n, rng):
    """Gusts: low noise (< 250 Hz) under a slow random envelope that sometimes swells far above the scene."""
    w = signal.sosfilt(signal.butter(4, 250, 'low', fs=FS, output='sos'), rng.standard_normal(n))
    w /= w.std() + 1e-12
    k = max(2, n // (FS // 4))
    env = np.interp(np.arange(n), np.linspace(0, n, k), np.abs(rng.standard_normal(k)) ** 2)
    return w * env


def room(rng):
    """A short impulse response: the direct sound, then a decaying tail (RT60 0.1 to 0.5 s) whose energy is the
    direct sound's at −10 to +6 dB (direct-to-reverberant +10 dB outdoors to −6 dB a few metres off in a room)."""
    rt = rng.uniform(0.1, 0.5)
    n = int(rt * FS)
    t = np.arange(1, n) / FS
    tail = rng.standard_normal(n - 1) * np.exp(-6.9 * t / rt)
    tail *= np.sqrt(10 ** (-rng.uniform(-6, 10) / 10) / (tail ** 2).sum())
    return np.concatenate([[1.0], tail])


def agc(x, rng):
    """A phone's automatic gain: level followed over ~0.3 s, pulled toward a target, a fast limiter on top."""
    target = 0.1
    lvl = np.sqrt(signal.lfilter([0.0002], [1, -0.9998], x * x) + 1e-10)
    g = np.clip(target / lvl, 0.1, 30) ** rng.uniform(0.3, 0.8)
    y = x * g
    return np.tanh(y * 2) / 2


def drift(x, ppm):
    """The phone's clock: `ppm` fast plays the scene's t at t / (1 + ppm e-6) of its own time."""
    if ppm == 0:
        return x
    k = 1 + ppm * 1e-6
    n = int(len(x) / k)
    return np.interp(np.arange(n) * k, np.arange(len(x)), x)


def phone(x, rng, tier):
    """Clip B as a phone heard it. tier: easy (another camera), phone (typical), hard (wind, low SNR, far)."""
    if tier != 'easy':
        x = signal.fftconvolve(x, room(rng))[:len(x)]
    lo, hi = (rng.uniform(60, 120), rng.uniform(6000, 7600)) if tier == 'easy' else (rng.uniform(100, 300), rng.uniform(3400, 7000))
    x = signal.sosfilt(signal.butter(4, [lo, hi], 'band', fs=FS, output='sos'), x)
    x = x / (np.sqrt((x ** 2).mean()) + 1e-12) * 0.05
    snr = {'easy': rng.uniform(15, 30), 'phone': rng.uniform(5, 20), 'hard': rng.uniform(-5, 8)}[tier]
    x = x + pink(len(x), rng) * 0.05 * 10 ** (-snr / 20)
    if tier == 'hard' or (tier == 'phone' and rng.random() < 0.3):
        x = x + wind(len(x), rng) * 0.05 * 10 ** (rng.uniform(-6, 10) / 20)
    if tier != 'easy':
        x = agc(x, rng)
    if rng.random() < 0.3:
        x = -x
    if tier == 'hard' and rng.random() < 0.5:
        x = np.clip(x * 3, -0.3, 0.3)
    return x * 10 ** (rng.uniform(-20, 6) / 20), {'snr': round(snr, 1), 'band': [round(lo), round(hi)]}


def camera(x, rng, fl):
    """Clip A: the source with its own noise a little above the source's floor."""
    return x + rng.standard_normal(len(x)) * fl * 10 ** (rng.uniform(6, 12) / 20)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cache'); ap.add_argument('out')
    ap.add_argument('--n', type=int, default=240, help='related pairs (unrelated: half as many)')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--long', type=int, default=0, help='also this many long pairs (6 to 10 min of A, 2 to 5 min of B) and as many unrelated')
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)
    src = load(args.cache)
    if len(src) < 3:
        sys.exit('need sources in ' + args.cache)
    names = sorted(src)
    os.makedirs(os.path.join(args.out, 'pairs'), exist_ok=True)
    man = open(os.path.join(args.out, 'manifest.jsonl'), 'w')

    def write(pid, a, b, rec):
        pa, pb = os.path.join(args.out, 'pairs', pid + '.a.f32'), os.path.join(args.out, 'pairs', pid + '.b.f32')
        a.astype(np.float32).tofile(pa); b.astype(np.float32).tofile(pb)
        rec.update(id=pid, a=pa, b=pb, la=round(len(a) / FS, 2), lb=round(len(b) / FS, 2))
        man.write(json.dumps(rec) + '\n')

    tiers = ['easy', 'phone', 'phone', 'hard']
    for i in range(args.n):
        name = names[i % len(names)]
        x = src[name]; L = len(x) / FS
        fl, rms = floor_rms(x)
        tier = tiers[i % 4]
        # A: most of the source or a part; B: another window that overlaps it by at least 6 s (or is inside it)
        la = rng.uniform(min(12, L), L)
        a0 = rng.uniform(0, L - la)
        lb = rng.uniform(8, min(L, 60))
        ov = rng.uniform(min(6, la, lb), min(la, lb))
        # B starts so the overlap is `ov`: either before A's end (B later) or ending after A's start (B earlier)
        if rng.random() < 0.5:
            b0 = a0 + la - ov
        else:
            b0 = a0 - (lb - ov)
        b0 = max(0, min(L - lb, b0))
        lb = min(lb, L - b0)
        ppm = float(rng.choice([0, 0, rng.uniform(-80, 80), rng.uniform(-300, 300)]))
        xa = camera(x[int(a0 * FS):int((a0 + la) * FS)], rng, fl)
        xb_scene = x[int(b0 * FS):int((b0 + lb) * FS)]
        xb_scene = xb_scene + rng.standard_normal(len(xb_scene)) * fl * 10 ** (rng.uniform(6, 12) / 20)
        xb, info = phone(drift(xb_scene, ppm), rng, tier)
        # truth at the middle of the overlap: scene time m is A's m − a0 and B's (m − b0) / k
        m = (max(a0, b0) + min(a0 + la, b0 + lb)) / 2
        k = 1 + ppm * 1e-6
        truth = (m - a0) - (m - b0) / k
        if rng.random() < 0.5:   # either side may be the phone
            xa, xb, truth = xb, xa, -truth
            info['phone'] = 'a'
        write(f'r{i:03d}', xa, xb, dict(kind='related', tier=tier, truth=round(truth, 5), src=name, ppm=round(ppm, 1),
                                         overlap=round(min(a0 + la, b0 + lb) - max(a0, b0), 2), quiet=round(20 * np.log10(rms / fl), 1), **info))
    for i in range(args.n // 2):
        tier = tiers[i % 4]
        if i % 2 == 0:   # the same place, no shared moment: two windows of one source that don't overlap
            name = names[i % len(names)]
            x = src[name]; L = len(x) / FS; fl, _ = floor_rms(x)
            wa, wb = (0, L / 2), (L / 2, L)
            xa = camera(x[int(wa[0] * FS):int(wa[1] * FS)], rng, fl)
            xb, info = phone(x[int(wb[0] * FS):int(wb[1] * FS)], rng, tier)
            src_s = name + '|same'
        else:
            n1, n2 = rng.choice(names, 2, replace=False)
            fa, _ = floor_rms(src[n1])
            xa = camera(src[n1], rng, fa)
            xb, info = phone(src[n2], rng, tier)
            src_s = f'{n1}|{n2}'
        write(f'u{i:03d}', xa, xb, dict(kind='unrelated', tier=tier, truth=None, src=src_s, **info))
    for i in range(args.long):
        # a long day: sources joined end to end (each its own place), B a few minutes of it on a phone, ±60 ppm
        def day(minutes):
            order = rng.permutation(names); out = []
            while sum(len(o) for o in out) < minutes * 60 * FS:
                for nm in order:
                    out.append(src[nm])
            x = np.concatenate(out)[:int(minutes * 60 * FS)]
            return x
        x = day(rng.uniform(6, 10)); L = len(x) / FS
        fl, rms = floor_rms(x)
        lb = rng.uniform(120, 300); b0 = rng.uniform(0, L - lb); ppm = float(rng.uniform(-60, 60))
        xa = camera(x, rng, fl)
        xb_scene = x[int(b0 * FS):int((b0 + lb) * FS)]
        xb_scene = xb_scene + rng.standard_normal(len(xb_scene)) * fl * 10 ** (rng.uniform(6, 12) / 20)
        xb, info = phone(drift(xb_scene, ppm), rng, 'phone')
        m = b0 + lb / 2; k = 1 + ppm * 1e-6
        truth = m - (m - b0) / k
        write(f'l{i:03d}', xa, xb, dict(kind='related', tier='long', truth=round(truth, 5), src='day', ppm=round(ppm, 1), overlap=round(lb, 1), quiet=0, **info))
        # unrelated: the same stretch played backwards (the same places and sounds, no moment shared)
        xb2, info2 = phone(x[int(b0 * FS):int((b0 + lb) * FS)][::-1].copy(), rng, 'phone')
        write(f'm{i:03d}', xa, xb2, dict(kind='unrelated', tier='long', truth=None, src='day|reversed', **info2))
    man.close()


if __name__ == '__main__':
    main()
