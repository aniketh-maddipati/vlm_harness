"""The slider eval's own maths on synthetic data (Linux too): `make videoeval-test`.

The bases themselves are held by VideoBaseTests (Swift) and `lookmath.py --check` (Metal ≡ Swift ≡ numpy);
these check what the harness adds: the forward curves its virtual chart records through, the even track,
the evenness stats, the detection rule's fixture rows and the white of a light."""
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import run  # noqa: E402
import vs  # noqa: E402
from vs import LM  # noqa: E402


class Bases(unittest.TestCase):
    def test_forward_then_base_is_the_scene(self):
        """Each profile's published forward curve, read back through its base, gives the scene light again."""
        scene = np.array([[x, x, x] for x in (0.02, 0.09, 0.18, 0.45, 0.9)])
        for b in run.CAMERA_ORDER:
            if b == "rec709":
                continue
            code = run.encode(scene, b)
            got = LM.video_scene(code, b)[:, 1]
            np.testing.assert_allclose(got, scene[:, 1], rtol=0.02, atol=4e-4, err_msg=b)

    def test_grey_codes(self):
        self.assertAlmostEqual(float(LM.apple_log_to_linear(0.48827)), 0.18, places=3)
        self.assertAlmostEqual(float(LM.f_log_to_linear(470 / 1023)), 0.18, delta=2e-3)
        self.assertAlmostEqual(float(LM.f_log_to_linear(400 / 1023, True)), 0.18, delta=2e-3)
        self.assertAlmostEqual(float(LM.v_log_to_linear(433 / 1023)), 0.18, delta=2e-3)

    def test_white_balance_neutralises_its_light(self):
        lit, ref = LM.white_rgb(3000, 0), LM.white_rgb(5500, 0)
        g = LM.video_white_gains((3000, 0), (5500, 0))
        np.testing.assert_allclose(0.18 * lit / ref * g, [0.18] * 3, rtol=1e-9)
        np.testing.assert_allclose(LM.video_white_gains(None, (5500, 0)), [1, 1, 1])


class Track(unittest.TestCase):
    def test_even_track_is_monotonic_and_keeps_rest(self):
        vals = run.grid("con")
        steps = np.abs(np.sin(np.linspace(0.3, 3.0, len(vals) - 1))) + 0.2
        q = run.even_track("con", vals, steps)
        self.assertTrue(np.all(np.diff(q) > 0))
        self.assertAlmostEqual(q[0], 0.0)
        self.assertAlmostEqual(q[-1], 1.0)
        ri = int(np.argmin(np.abs(vals)))
        self.assertAlmostEqual(q[ri], float(run.track_pos("con", vals[ri])))
        # equal ΔE per distance on each side of rest
        r = steps / np.diff(q)
        np.testing.assert_allclose(r[:ri], r[0], rtol=1e-9)
        np.testing.assert_allclose(r[ri:], r[-1], rtol=1e-9)

    def test_temperature_grid_is_even_in_mired(self):
        m = 1e6 / run.grid("wb")
        np.testing.assert_allclose(np.diff(m[::-1]), 10.0, atol=1e-6)

    def test_stats(self):
        s = run.stats_of([1, 1, 0.05, 5], [1, 1, 1, 1])
        self.assertEqual(s["dead"], 1)
        self.assertEqual(s["jumps"], 1)
        self.assertEqual(s["max_over_min"], 100.0)


class Detect(unittest.TestCase):
    """The rows VideoBaseTests.testDetect holds, through the harness's copy of VideoPolicy.detect."""

    def test_rows(self):
        self.assertEqual(run.detect_rule({"sidecarGamma": "s-log3-cine"}, None)[:2], ("slog3", False))
        self.assertEqual(run.detect_rule({"transfer": "arib-std-b67"}, None)[:2], ("hlg", False))
        self.assertEqual(run.detect_rule({"transfer": "bt709"}, (201.9 / 1023, 825.5 / 1023))[:2], ("slog3", True))
        self.assertEqual(run.detect_rule({"make": "Panasonic"}, (153.4 / 1023, 599.3 / 1023))[0], "vLog")
        for c in ((111.1 / 1023, 940 / 1023), (104.4 / 1023, 890.4 / 1023)):
            self.assertEqual(run.detect_rule({"transfer": "bt709"}, c)[:2], ("rec709", False))
        self.assertTrue(run.detect_rule({}, (0.06, 0.92))[1])


if __name__ == "__main__":
    unittest.main()
