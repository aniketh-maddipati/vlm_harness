"""The removal helper without its model: python Tools/removal/test_removal.py (needs numpy and OpenCV)."""
import base64, http.client, json, os, socket, subprocess, sys, time, unittest
try:
    import cv2, numpy as np
except ImportError:
    print('SKIP: numpy / OpenCV are not here'); sys.exit(0)
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import removal


def scene(w=1500, h=1100, seed=3):
    """A linear-light background with grain and slow colour, an object on it, and the object's cover."""
    r = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype('float32')
    bg = np.stack([.10 + .10 * x / w, .16 + .05 * y / h, .22 - .06 * x / w], -1)
    bg *= (1 + .25 * cv2.GaussianBlur(r.normal(size=(h, w)).astype('float32'), (0, 0), 2) * 4)[..., None]
    bg = np.maximum(bg * (1 + .05 * r.normal(size=(h, w, 1)).astype('float32')), 0).astype('float32')
    cover = (((x - 760) / 170) ** 2 + ((y - 560) / 120) ** 2 < 1).astype('float32')
    obj = np.stack([.5 + .3 * np.sin(x / 9), .08 + .05 * np.cos(y / 7), .05 + 0 * x], -1).astype('float32')
    return bg, bg * (1 - cover[..., None]) + obj * cover[..., None], cover


class Removal(unittest.TestCase):
    def setUp(self): self.bg, self.im, self.cover = scene()

    def flux(self, log, keep_words=False):
        """Stands in for FLUX: the true background, tinted and a little shifted, as FLUX returns the whole picture."""
        tone = removal.tone_for(self.im)
        ws, hs = removal.size_for(1500, 1100)
        clean, dirty = (np.clip(removal.to(removal.encode(a, tone), ws, hs), 0, 255) for a in (self.bg, self.im))

        def f(rgb, prompt):
            log.append('paint' if 'magenta' in prompt else 'words')
            src = dirty if keep_words and log[-1] == 'words' else clean
            return np.clip(np.roll(src, 1, 1) * np.array([1.04, .98, .95]) + 4, 0, 255).astype('uint8')
        return f

    def put(self, patch, box):
        x, y, w, h = box
        out = self.im.copy()
        out[y:y + h, x:x + w] = out[y:y + h, x:x + w] * (1 - patch[..., 3:]) + patch[..., :3] * patch[..., 3:]
        return out

    def test_curve_is_exact(self):
        lin = np.geomspace(1e-5, 9, 4000).astype('float32').reshape(40, 100, 1).repeat(3, 2)
        for tone in ((1, 1), (2.4, 1.6), (.5, 8)):
            v = np.minimum(lin, tone[1] / tone[0])
            got = removal.decode(removal.encode(v, tone), tone)
            self.assertLess(np.abs(got / v - 1)[v > 1e-3].max(), 2e-3)
            self.assertTrue((np.diff(removal.encode(v, tone)[..., 0].ravel()) >= -1e-3).all())

    def test_background_comes_back(self):
        log = []
        patch, box, facts = removal.remove(self.im, self.cover, 'ball', self.flux(log))
        out = self.put(patch, box)
        self.assertEqual(log, ['words'])
        self.assertLess(facts['left'], 2)
        m = self.cover > .5
        soft = lambda a: cv2.GaussianBlur(a, (0, 0), 12)
        err = np.abs(soft(out) / soft(self.bg) - 1)[m]
        self.assertLess(err.mean(), .05)
        self.assertLess(np.percentile(err, 95), .12)
        far = ~removal.grow(m, 60)
        self.assertTrue(np.array_equal(out[far], self.im[far]))     # away from the object nothing changes
        hf = lambda a: np.std((a - cv2.GaussianBlur(a, (0, 0), 1.2))[removal.shrink(m, 9, 3)])
        self.assertGreater(hf(out) / hf(self.bg), .6)               # the fill is as sharp as the photo around it

    def test_half_done_is_asked_again(self):
        log = []
        _, _, facts = removal.remove(self.im, self.cover, 'ball', self.flux(log, keep_words=True))
        self.assertEqual(log, ['words', 'paint'])
        self.assertGreater(facts['first'], 50)
        self.assertLess(facts['left'], 2)
        self.assertEqual(facts['how'], 'paint')

    def test_no_name_paints(self):
        log = []
        removal.remove(self.im, self.cover, '  ', self.flux(log))
        self.assertEqual(log, ['paint'])

    def test_reflection_is_taken_too(self):
        """A dark bird on water with its reflection under it: the reflection is found, FLUX's words that leave it are
        asked again with the bird and the reflection painted out, and the patch covers the reflection."""
        bg, _, _ = scene()
        h, w = bg.shape[:2]
        y, x = np.mgrid[0:h, 0:w].astype('float32')
        cover = (((x - 760) / 220) ** 2 + ((y - 500) / 90) ** 2 < 1) | ((np.abs(x - 900) < 22) & (y > 330) & (y < 520))
        refl = np.zeros_like(cover)
        ry = 2 * 585 - y.astype(int)                          # the bird turned over about its waterline
        ok = (ry >= 0) & (ry < h) & (y > 585)
        refl[ok] = cover[ry[ok], x.astype(int)[ok]]
        refl &= ~cover
        im = bg * np.where(refl, .35, 1)[..., None]
        im = np.where(cover[..., None], np.float32(.02), im).astype('float32')
        tone = removal.tone_for(im)
        ws, hs = removal.size_for(w, h)
        m = removal.to(removal.grow(cover, 4), ws, hs) > .5
        r = removal.to(refl, ws, hs) > .5
        mm = removal.attached(np.clip(removal.to(removal.encode(im, tone), ws, hs), 0, 255), m)
        self.assertGreater((mm & r).sum() / r.sum(), .8)                       # most of the reflection
        self.assertLess((mm & ~m & ~removal.grow(r, 12)).sum() / r.sum(), .1)  # and little else
        dirty = np.clip(removal.to(removal.encode(bg * np.where(refl, .35, 1)[..., None], tone), ws, hs), 0, 255)
        clean = np.clip(removal.to(removal.encode(bg, tone), ws, hs), 0, 255)
        log, painted = [], []

        def flux(rgb, prompt):
            log.append('paint' if 'magenta' in prompt else 'words')
            if log[-1] == 'paint': painted.append((np.abs(rgb.astype(int) - removal.MAGENTA).sum(2) < 12))
            return np.clip(dirty if log[-1] == 'words' else clean, 0, 255).astype('uint8')     # words: the bird goes, its reflection stays
        patch, box, facts = removal.remove(im, cover.astype('float32'), 'swan', flux)
        self.assertEqual(log, ['words', 'paint'])
        self.assertGreater((painted[0] & r).sum() / r.sum(), .8)
        self.assertGreater(facts['reflection'], 20)
        bx, by, bw, bh = box
        a = np.zeros((h, w), 'float32'); a[by:by + bh, bx:bx + bw] = patch[..., 3]
        self.assertGreater((a[refl] > .9).mean(), .9)

    def test_no_reflection_without_a_waterline(self):
        """An object standing on the area's bottom edge has no reflection in view; a plain ball on grain has none."""
        m = np.zeros((300, 400), bool); m[120:, 150:230] = True
        self.assertFalse(removal.mirror(m).any())
        tone = removal.tone_for(self.im)
        ws, hs = removal.size_for(1500, 1100)
        cs = np.clip(removal.to(removal.encode(self.im, tone), ws, hs), 0, 255)
        mb = removal.to(removal.grow(self.cover > .5, 4), ws, hs) > .5
        self.assertTrue(np.array_equal(removal.attached(cs, mb), mb))

    def test_fill_keeps_the_colours_around_it(self):
        """A fill greener than anything around the hole is brought back to the ring's colours; lightness stays."""
        r = np.random.default_rng(1)
        im = np.clip(np.array([120, 125, 110], 'float32') + r.normal(0, 6, (400, 500, 1)), 0, 255).astype('float32') * np.array([1, 1.02, .95], 'float32')
        H = np.zeros((400, 500), bool); H[120:280, 150:350] = True
        f = im.copy(); f[H] = f[H] * np.array([.8, 1.15, .8], 'float32')         # a green patch
        t = removal.tame(f, im, H)
        ab = lambda a: removal.lab(a)[..., 1:]
        ring = removal.grow(H, 40) & ~removal.grow(H, 2)
        self.assertLess(np.abs(np.median(ab(t)[H], 0) - np.median(ab(im)[ring], 0)).max(), 1.5)
        self.assertLess(np.abs(removal.lab(t)[..., 0] - removal.lab(f)[..., 0])[H].mean(), 1.5)
        same = removal.tame(im, im, H)                                            # a fill like its ring is left alone
        self.assertLess(np.abs(same - im).mean(), 1.0)

    def test_refusals(self):
        with self.assertRaises(ValueError): removal.remove(self.im, self.cover * 0, 'x', None)
        with self.assertRaises(ValueError): removal.remove(self.im, self.cover * 0 + 1, 'x', None)


class Server(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with socket.socket() as s: s.bind(('127.0.0.1', 0)); cls.port = s.getsockname()[1]
        env = dict(os.environ, LUMINA_REMOVAL_FAKE='1', LUMINA_REMOVAL_FAKE_STEP='0.15')
        cls.p = subprocess.Popen([sys.executable, os.path.join(HERE, 'removal_server.py'), str(cls.port)], env=env, stdout=subprocess.DEVNULL)
        for _ in range(100):
            try:
                if cls.ask('GET', '/health')[0] == 200: return
            except OSError: time.sleep(.1)
        raise RuntimeError('the helper did not start')

    @classmethod
    def tearDownClass(cls): cls.p.terminate(); cls.p.wait()

    @classmethod
    def ask(cls, how, path, head=None, body=b'', host=None):
        c = http.client.HTTPConnection('127.0.0.1', cls.port, timeout=60)
        h = {} if head is None else {'X-Lumina': base64.b64encode(json.dumps(head).encode()).decode()}
        if host: h['Host'] = host
        c.request(how, path, body if how == 'POST' else None, h)
        r = c.getresponse(); b = r.read()
        return r.status, json.loads(base64.b64decode(r.headers['X-Lumina'])), b

    def job(self):
        _, im, cover = scene()
        return np.concatenate([im, cover[..., None]], 2).astype('<f2').tobytes()

    def test_a_job(self):
        code, f, b = self.ask('POST', '/remove', dict(job='a', w=1500, h=1100, name=''), self.job())
        self.assertEqual(code, 200)
        x, y, w, h = f['box']
        self.assertEqual(len(b), w * h * 8)
        p = np.frombuffer(b, '<f2').reshape(h, w, 4)
        self.assertTrue(np.isfinite(p).all() and p[h // 2, w // 2, 3] == 1 and p[..., 3].min() >= 0)

    def test_stop(self):
        import threading
        out = []
        t = threading.Thread(target=lambda: out.append(self.ask('POST', '/remove', dict(job='b', w=1500, h=1100, name=''), self.job())))
        t.start()
        for _ in range(200):
            if self.ask('GET', '/health')[1]['step'] >= 1: break
            time.sleep(.02)
        self.ask('POST', '/stop', dict(job='b')); t.join()
        self.assertEqual(out[0][0], 409)
        self.assertFalse(self.ask('GET', '/health')[1]['busy'])

    def test_refused(self):
        self.assertEqual(self.ask('POST', '/stop')[0], 403)                                  # no header, as a web page would send it
        self.assertEqual(self.ask('GET', '/health', host='evil.example')[0], 404)
        self.assertEqual(self.ask('POST', '/remove', dict(job='c', w=100, h=100), b'12')[0], 422)


if __name__ == '__main__': unittest.main()
