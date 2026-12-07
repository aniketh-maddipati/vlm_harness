"""Denoise: the numpy copy of LookMath.denoiseAmount holds the numbers LookMathTests.testDenoiseAmount holds, the noise
read finds noise where it was put, and the fit finds the curve it was given."""
import json
import math
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import denoise_fit as D  # noqa: E402


class DenoiseTests(unittest.TestCase):
    def test_amount_matches_the_app(self):
        own8, own9, g8, g9 = 0.57, 0.02, 0.84, 1.24
        self.assertEqual(D.denoise_amount(0, own8, g8), own8)
        self.assertEqual(D.denoise_amount(100, own8, g8), 1)
        self.assertEqual(D.denoise_amount(-100, own8, g8), 0)
        self.assertAlmostEqual(D.denoise_amount(50, own8, g8), 0.8116, places=4)
        self.assertAlmostEqual(D.denoise_amount(50, own9, g9), 0.4396, places=4)
        self.assertAlmostEqual(D.denoise_amount(-50, own8, g8), 0.285, places=9)
        for own, g in ((own8, g8), (own9, g9), (0.0, 1.0), (0.72, g8)):
            for nr in range(5, 100, 15):
                t = (D.denoise_amount(nr, own, g) - own) / (1 - own)
                self.assertAlmostEqual((1 - t) ** g, 1 - nr / 100, places=9)
        for own, g in ((own8, g8), (own9, g9), (0.0, 1.0)):           # the plan's way to ask for a decoder amount
            for amt in (0.0, own / 2, own, 0.3 + 0.7 * own, 0.9, 1.0):
                self.assertAlmostEqual(D.denoise_amount(D.nr_for(amt, own, g), own, g), amt, places=9)
        self.assertEqual(D.denoise_amount(float("nan"), 0.4, 1), 0.4)
        self.assertEqual(D.denoise_amount(250, 2, 0), 1)

    def test_rules_carry_the_fit(self):
        rules = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "Lumina", "Sets", "Look", "rules-v1.json")))
        c = rules["stages"]["rawDevelop"]["coefficients"]
        self.assertEqual((c["nrGamma8"], c["nrGamma9"]), (0.84, 1.24))

    def test_noise_read(self):
        rng = np.random.default_rng(7)
        h, w = 320, 480
        yy, xx = np.mgrid[0:h, 0:w]
        clean = 0.35 + 0.2 * xx / w + 0.1 * yy / h                # a smooth ramp: every block is flat once its plane is out
        clean[:, w // 2:] += 0.15 * ((xx[:, w // 2:] // 4 + yy[:, w // 2:] // 4) % 2)   # the right half is busy
        for sigma in (1.0, 3.0):
            pic = np.stack([clean + rng.normal(0, sigma / 255, clean.shape)] * 3, -1)
            m = D.noise_detail(pic)
            self.assertAlmostEqual(m["noise"], sigma, delta=0.12 * sigma)
            self.assertGreater(m["detail"], 10)
            self.assertLess(m["chroma"], 1e-9)

    def test_fit_finds_the_curve(self):
        for g in (0.84, 1.24):
            rows = [{"t": t, "ratio": (1 - t) ** g} for t in (0.25, 0.5, 0.75, 0.9)]
            got, rms = D.fit_gamma(rows)
            self.assertAlmostEqual(got, g, delta=0.011)
            self.assertLess(rms, 1e-2)

    def test_levels(self):
        self.assertEqual(D.amount("none", None, 0.6), 0.0)
        self.assertEqual(D.amount("own", None, 0.6), 0.6)
        self.assertAlmostEqual(D.amount("half", None, 0.6), 0.3)
        self.assertAlmostEqual(D.amount("t50", 0.5, 0.6), 0.8)
        self.assertTrue(math.isclose(D.amount("full", 1.0, 0.6), 1.0))


if __name__ == "__main__":
    unittest.main()
