"""Object removal for Lumina Dev (Debug only): an area of the photo in linear light and the object's outline in, a patch
in the same linear light out. FLUX.2 klein makes the background at about 1 megapixel; the rest is here, numpy and OpenCV:

  encode / decode   linear light ↔ the 0 … 255 picture FLUX sees, one curve with an exact inverse
  words, then paint name the object to FLUX; if over LEFT % of it is still there, paint it magenta and ask again
  blend             no ghost: line FLUX's picture up, match its colours, widen the hole over its shadow, smooth the edge
  texture           the fine detail above FLUX's size, borrowed block by block from the photo around the hole

Measured 2026-12-14 on 50 scenes with a known answer and six of the owner's photos: ~/LuminaEvidence/object-removal
(edge step 18.2 → 11.4 levels against pasting; named in words it left 74 % of a swan, painted out 0 %; the other five
under 1 %). Nothing here reads or writes a photo, and nothing uses the network."""
import cv2
import numpy as np

MEGAPIXELS = 1.0          # what FLUX is asked for; 7 GB and about 50 s on an M-series Mac with 24 GB
LEFT = 10.0               # % of the object's own detail still there: ask again with it painted out
MAGENTA = (255, 0, 255)
PAINT = ('Remove the flat solid magenta shape from the photo completely. Fill its whole area with the natural background that '
         'continues around it, sharp and realistic, with no object or animal or person there. Keep everything else exactly the same.')


def words(name):
    return (f'Remove the {name} from the photo, including any shadow or reflection. Fill the space with the background that '
            'would be behind. Keep everything else exactly the same.')


class Stopped(Exception):
    """The page cancelled, or the app went away."""


# ---- small tools

def blur(a, s): return cv2.GaussianBlur(a.astype('float32'), (0, 0), s)
def lum(a): return a @ np.array([.299, .587, .114], 'float32')
def up(a, w, h): return cv2.resize(a.astype('float32'), (w, h), interpolation=cv2.INTER_CUBIC)
def down(a, w, h): return cv2.resize(a.astype('float32'), (w, h), interpolation=cv2.INTER_AREA)
def to(a, w, h): return down(a, w, h) if a.shape[1] > w else up(a, w, h)
def grow(m, r): return cv2.dilate(m.astype('uint8'), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))) > 0
def shrink(m, k, n=1): return cv2.erode(m.astype('uint8'), np.ones((k, k), 'uint8'), iterations=n) > 0


def nblur(a, w, s):
    """A blur that only sees pixels with weight."""
    W = blur(w, s)
    return blur(a * w[..., None], s) / np.maximum(W, 1e-4)[..., None], W


# ---- linear light ↔ the picture FLUX sees

def tone_for(lin):
    """The curve's two numbers for this area: a gain that puts its middle where a photo's middle is, and its white."""
    y = np.maximum(lin @ np.array([.2126, .7152, .0722], 'float32'), 0)[::3, ::3]
    mid = float(np.exp(np.log(y + 1e-4).mean()))
    gain = float(np.clip(.18 / max(mid, 1e-4), .25, 16))
    white = float(max(1.0, np.percentile(np.maximum(lin, 0).max(2)[::3, ::3], 99.95) * gain))
    return gain, white


def encode(lin, tone):
    """Linear → 0 … 255: exposure, a shoulder that reaches 1 at `white`, then sRGB's own gamma."""
    g, W = tone
    v = np.maximum(lin, 0) * g
    y = np.clip(v * (1 + v / (W * W)) / (1 + v), 0, 1)
    return (np.where(y <= .0031308, y * 12.92, 1.055 * np.power(np.maximum(y, 1e-9), 1 / 2.4) - .055) * 255).astype('float32')


def decode(px, tone):
    """The exact inverse of `encode`, 0 … white."""
    g, W = tone
    s = np.clip(px / 255, 0, 1).astype('float64')
    y = np.where(s <= .04045, s / 12.92, np.power((s + .055) / 1.055, 2.4))
    q = 1 - y
    return (W * W / 2 * (np.sqrt(q * q + 4 * y / (W * W)) - q) / g).astype('float32')


# ---- FLUX's picture made to fit the photo

def align(fx, im, ok):
    """The small drift of FLUX's whole picture taken out. Left alone when it can't be measured or is more than 8 px."""
    g = lambda a: blur(cv2.cvtColor(np.clip(a, 0, 255).astype('uint8'), cv2.COLOR_RGB2GRAY), 1.2)
    M = np.eye(2, 3, dtype='float32')
    H, W = ok.shape
    try:
        _, M = cv2.findTransformECC(g(im), g(fx), M, cv2.MOTION_AFFINE, (3, 60, 1e-5), ok.astype('uint8') * 255, 5)
    except cv2.error:
        return fx
    P = np.array([[0, 0, 1], [W, 0, 1], [0, H, 1], [W, H, 1], [W / 2, H / 2, 1]])
    if np.abs(P @ M.T - P[:, :2]).max() > 8: return fx
    return cv2.warpAffine(fx, M, (W, H), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)


def curve(fx, im, ok):
    """One smooth colour curve per channel, from pixels away from the hole, outliers dropped."""
    out = np.empty_like(fx)
    base = lambda x: np.stack([np.ones_like(x), x, x * x, x ** 3], -1)
    grid = np.linspace(0, 1, 256)
    for c in range(3):
        x, y = fx[..., c][ok] / 255, im[..., c][ok] / 255
        st = max(1, len(x) // 40000)
        x, y = x[::st], y[::st]
        w = np.ones_like(x)
        for _ in range(6):
            A = base(x) * w[:, None]
            R = np.eye(4) * 1e-2 * len(x) * np.array([1, 1, 4, 4]) * .02
            p = np.array([0, 1, 0, 0.]) + np.linalg.solve(A.T @ base(x) + R, A.T @ (y - x))
            r = np.abs(base(x) @ p - y)
            w = 1 / (1 + (r / (1.5 * np.median(r) + 1e-3)) ** 2)
        out[..., c] = np.interp(fx[..., c] / 255, grid, np.maximum.accumulate(base(grid) @ p) * 255)
    return out.astype('float32')


def drift(d, ok):
    """FLUX's slow colour drift over the frame: a tilted, slightly curved sheet, outliers dropped."""
    H, W = ok.shape
    y, x = np.mgrid[0:H, 0:W].astype('float32')
    x = x / W * 2 - 1
    y = y / H * 2 - 1
    B = np.stack([np.ones_like(x), x, y, x * y, x * x, y * y], -1)
    b = B[ok][::23]
    out = np.empty_like(d)
    for c in range(3):
        v = d[..., c][ok][::23]
        w = np.ones_like(v)
        for _ in range(8):
            A = b * w[:, None]
            p = np.linalg.solve(A.T @ b + 1e-2 * max(1, len(v)) * np.diag([.01, 1, 1, 2, 2, 2]), A.T @ v)
            r = np.abs(b @ p - v)
            w = 1 / (1 + (r / (1.5 * np.median(r) + .5)) ** 2)
        out[..., c] = B @ p
    return out


def changed(im, f, hole, far, lo=5, hi=9):
    """The hole widened over everything FLUX changed that touches it: the shadow, the reflection, a stray edge."""
    r = im - f
    r = r - drift(r, far)
    m, _ = nblur(r, (~hole).astype('float32'), 3)
    q = np.maximum(np.abs(lum(m)), .6 * np.abs(m - lum(m)[..., None]).max(2))
    on = cv2.morphologyEx(((q > lo) & ~hole).astype('uint8'), cv2.MORPH_OPEN, np.ones((5, 5), 'uint8'))
    _, l = cv2.connectedComponents(on)
    keep = hole.copy()
    for i in np.unique(l[grow(hole, 6) & (l > 0)]):
        g = l == i
        if np.percentile(q[g], 90) > hi: keep |= g
    return grow(cv2.morphologyEx(keep.astype('uint8'), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))) > 0, 5)


def agree(im, f, hole):
    """1 where FLUX kept what was there, 0 where it changed it or inside the hole."""
    m, _ = nblur(im - f, (~hole).astype('float32'), 6)
    return (~hole) / (1 + (blur(np.abs(lum(im - f) - lum(m)), 2) / 6) ** 2)


def membrane(v, w, hole, k=4):
    """A smooth sheet across the hole, pinned to `v` around it, trusted by `w` (conjugate gradient, a quarter size)."""
    H, W = hole.shape
    h, wd = (H + k - 1) // k, (W + k - 1) // k
    ww = down(w, wd, h)
    V = down(v * w[..., None], wd, h) / np.maximum(ww, 1e-4)[..., None]
    a = np.where(down(hole, wd, h) > 0, 0, ww)
    d = (a * 2 + 1e-5)[..., None]
    deg = np.full((h, wd, 1), 4.)
    deg[0] -= 1; deg[-1] -= 1; deg[:, 0] -= 1; deg[:, -1] -= 1
    J = deg + d

    def op(x):
        y = J * x
        y[1:] -= x[:-1]; y[:-1] -= x[1:]; y[:, 1:] -= x[:, :-1]; y[:, :-1] -= x[:, 1:]
        return y
    b = d * V
    x = nblur(V, a.astype('float32') + 1e-5, 20)[0].astype(float)
    r = b - op(x)
    z = r / J
    q = z.copy()
    rz = (r * z).sum((0, 1))
    for _ in range(600):
        Aq = op(q)
        al = rz / np.maximum((q * Aq).sum((0, 1)), 1e-12)
        x += al * q
        r -= al * Aq
        if np.abs(r).max() < .02: break
        z = r / J
        n = (r * z).sum((0, 1))
        q = z + n / np.maximum(rz, 1e-12) * q
        rz = n
    return cv2.resize(x.astype('float32'), (W, H), interpolation=cv2.INTER_LINEAR)


def blend(im, fx, hole):
    """(the widened hole, FLUX's picture fitted to the photo around it), all at FLUX's size."""
    far = ~grow(hole, 25)
    if far.mean() < .15: far = ~grow(hole, 6)
    if far.mean() < .02: return hole, fx          # the object fills the area: nothing to fit to
    f = curve(align(fx, im, far), im, far)
    H = changed(im, f, hole, far)
    if H.mean() > .97: H = hole
    return H, f + membrane(im - f, agree(im, f, H).astype('float32'), H)


def texture(c, cs, fs, H, B=16, st=6, seed=0):
    """The fine detail above FLUX's size, borrowed block by block from places in this area that look like the fill."""
    h, w = c.shape[:2]
    hs, ws = H.shape
    out = np.zeros_like(c)
    if hs <= B + 4 or ws <= B + 4: return out
    kx, ky = w / ws, h / hs
    hi = c - up(cs, w, h)
    flat = lambda a: a.reshape(len(a), -1)

    def feat(a, P):      # local detail at FLUX's size, plus a little colour
        d = lum(a) - blur(lum(a), 12)
        l = blur(a, 4)
        T = np.stack([cv2.resize(d[y:y + B, x:x + B], (8, 8), interpolation=cv2.INTER_AREA) for y, x in P])
        e = np.array([np.abs(d[y:y + B, x:x + B]).mean() for y, x in P])
        L = np.array([l[y + B // 2, x + B // 2] for y, x in P])
        return np.concatenate([flat(T) / 8, L * .35, e[:, None] * 1.5], 1).astype('float32')
    I = cv2.integral(cv2.dilate(H.astype('uint8'), np.ones((5, 5), 'uint8')))
    J = cv2.integral(H.astype('uint8'))
    cnt = lambda I, y, x: I[y + B, x + B] - I[y, x + B] - I[y + B, x] + I[y, x]
    S = [(y, x) for y in range(0, hs - B, 4) for x in range(0, ws - B, 4) if cnt(I, y, x) == 0]
    T = [(y, x) for y in list(range(0, hs - B, st)) + [hs - B] for x in list(range(0, ws - B, st)) + [ws - B] if cnt(J, y, x) > 0]
    if len(S) < 12 or not T: return out
    A, Q = feat(cs, S), feat(fs, T)
    A2 = (A * A).sum(1)
    W2 = np.zeros((h, w), 'float32')
    rng = np.random.default_rng(seed)
    for i in range(0, len(T), 256):
        q = Q[i:i + 256]
        near = np.argpartition(A2[None] - 2 * q @ A.T, 6, 1)[:, :6]
        pick = near[np.arange(len(q)), rng.integers(0, 6, len(q))]
        for (y, x), j in zip(T[i:i + 256], pick):
            sy, sx = S[j]
            Y, X, u, v = int(round(y * ky)), int(round(x * kx)), int(round(sy * ky)), int(round(sx * kx))
            bh = min(int(round(B * ky)), h - Y, h - u)
            bw = min(int(round(B * kx)), w - X, w - v)
            if bh < 1 or bw < 1: continue
            win = np.outer(np.hanning(bh + 2)[1:-1], np.hanning(bw + 2)[1:-1]).astype('float32')
            out[Y:Y + bh, X:X + bw] += hi[u:u + bh, v:v + bw] * win[..., None]
            W2[Y:Y + bh, X:X + bw] += win * win
    return out / np.sqrt(np.maximum(W2, 1e-3))[..., None]      # keeps the strength of grain-like detail


def left(im, fx, mask):
    """How much of the object is still there: the share (%) of its area whose detail is still the photo's own. FLUX does
    sometimes stop half way (a swan's body without its neck); checked against the 50 scenes, where the highest three
    were all real leftovers."""
    d = lambda z: lum(z) - blur(lum(z), 8)
    a, f = d(im), d(fx)
    c = blur(a * f, 6) / np.sqrt(blur(a * a, 6) * blur(f * f, 6) + 4)
    core = shrink(mask, 9)
    if core.sum() <= 200: core = mask
    return float((c[core] > .8).mean() * 100) if core.any() else 0.0


# ---- the whole of it

def size_for(w, h):
    """FLUX's picture for a w × h area: about a megapixel, sides in steps of 16."""
    s = (MEGAPIXELS * 1e6 / (w * h)) ** .5
    return max(256, round(w * s / 16) * 16), max(256, round(h * s / 16) * 16)


def remove(lin, cover, name, flux, say=lambda **k: None):
    """`lin`: h × w × 3 linear light; `cover`: h × w, 0 … 1, the object; `name`: what it is, or ''. `flux(rgb8, prompt)`
    answers a picture of the same size. Returns (patch h × w × 4: colour everywhere, then how much of it to use, its box, facts)."""
    h, w = cover.shape
    mask = cover > .5
    if not mask.any(): raise ValueError('nothing is outlined')
    mask = grow(mask, max(1, round(max(h, w) / 400)))
    if mask.mean() > .85: raise ValueError('the object fills the photo: there is no background to continue')
    tone = tone_for(lin)
    c = encode(lin, tone)
    ws, hs = size_for(w, h)
    cs = np.clip(to(c, ws, hs), 0, 255)
    m = to(mask, ws, hs) > .5
    name = ' '.join(str(name or '').split())[:80]
    tries = []

    def ask(how):
        say(how=how, tries=len(tries) + 1)
        q = cs.round().astype('uint8')
        if how == 'paint': q[grow(m, 2)] = MAGENTA
        fx = np.asarray(flux(q, PAINT if how == 'paint' else words(name))).astype('float32')
        if fx.shape[:2] != (hs, ws): fx = to(fx, ws, hs)
        tries.append((how, left(cs, fx, m), fx))
    ask('words' if name else 'paint')
    if tries[-1][0] == 'words' and tries[-1][1] > LEFT: ask('paint')
    how, still, fx = min(tries, key=lambda t: t[1])
    say(how=how, tries=len(tries), finishing=True)
    H, fill = blend(cs, fx, grow(m, 4))
    r = up(fill, w, h)
    if w > ws * 1.02: r = r + texture(c, cs, np.where(H[..., None], fill, cs), H)
    a = np.clip(up(np.maximum(blur(H, 2), H), w, h), 0, 1)
    ys, xs = np.where(a > 1 / 512)
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()) + 1, int(ys.min()), int(ys.max()) + 1
    patch = np.concatenate([decode(r[y0:y1, x0:x1], tone), a[y0:y1, x0:x1, None]], 2).astype('float32')
    return patch, (x0, y0, x1 - x0, y1 - y0), dict(how=how, left=round(still, 1), first=round(tries[0][1], 1), tries=len(tries), px=[ws, hs])
