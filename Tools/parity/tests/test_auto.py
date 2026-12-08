"""Auto: the numpy stats (auto_features.py) against the page's (lumina-core `autoStatsOf`), and the fit's parts.

The picture is built by formula, the same one `design/handoff/lumina-cull/lumina-core-v4.test.mjs` builds; both
tests hold their stats to the numbers below, so the two copies can't drift apart silently. No photos."""
import json
import math
import os
import sys
import tempfile
import unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
import auto_features  # noqa: E402
import auto_fit  # noqa: E402

# what lumina-core-v4.test.mjs expects for the same picture (AUTO_STATS, AUTO_LOOK)
STATS = {"p05": 0.05491, "p10": 0.07676, "p25": 0.12856, "med": 0.28513, "p75": 0.55448, "p95": 0.8485, "p99": 0.92278}
LOOK = {"ev": 0.2, "hl": -69, "sh": 54, "wh": 13, "bl": -20, "con": 6, "vib": 15}
# the page's AUTO_FIT, as auto_fit.py's `fit` printed it on 2026-12-06
PAGE_FIT = {"ev": {"from": ["p75"], "w": [1.4275, -2.2188]}, "hl": {"from": ["p95"], "w": [-27.8764, -48.1315]},
            "sh": {"from": ["p10"], "w": [56.07, -28.9935]}, "bl": {"from": ["p05"], "w": [-17.701, -41.7373]},
            "wh": {"from": [], "w": [13.0]}, "con": {"from": [], "w": [6.0]}, "vib": {"from": [], "w": [15.0]}}


def picture(W=160, H=107):
    d = np.zeros((H, W, 3), np.uint8)
    s = 12345
    def rnd():
        nonlocal s
        s = (s * 16807) % 2147483647
        return s / 2147483647
    for y in range(H):
        for x in range(W):
            t, u = x / (W - 1), y / (H - 1)
            v = t * t * 0.85 + 0.1 * u
            for c, k in enumerate((1.08, 1.0, 0.86)):
                d[y, x, c] = int(math.floor(255 * min(1.0, v * k + 0.04 * rnd()) + 0.5))
    return d


class AutoTests(unittest.TestCase):
    def test_stats_match_the_page(self):
        st = auto_features.stats_of(picture())
        for k, want in STATS.items():
            self.assertAlmostEqual(st[k], want, places=5, msg=k)

    def test_look_matches_the_page(self):
        st = auto_features.stats_of(picture())
        fit = {k: {**f, "range": list(auto_fit.RANGE[k])} for k, f in PAGE_FIT.items()}
        v = auto_fit.apply_fit(fit, st)
        got = {"ev": round(round(v["ev"] / 0.05) * 0.05, 2), **{k: int(math.floor(v[k] + 0.5)) for k in ("hl", "sh", "wh", "bl", "con", "vib")}}
        self.assertEqual(got, LOOK)

    def test_rules_stage_matches_the_app(self):
        """rules-v1.json's `auto` stage on the same picture: the look LookMathTests.testAutoStatsAndLook expects from Swift."""
        import json
        st = auto_features.stats_of(picture())
        self.assertAlmostEqual(st["mean"], 0.356472, places=6)
        rules = json.load(open(os.path.join(HERE, "..", "..", "..", "Lumina", "Sets", "Look", "rules-v1.json")))
        self.assertEqual(auto_fit.apply_rules_stage(rules["stages"]["auto"], st), {"ev": 0.35, "hl": -67.0, "sh": 53.0, "wh": 13.0, "bl": -21.0, "con": 6.0, "vib": 15.0})
        c = rules["stages"]["auto"]["coefficients"]
        self.assertFalse([k for k in c if k.startswith(("wb", "tint"))], "Auto leaves white balance as shot")
        fit = {k: {"from": [n for n in auto_fit.STAT_NAME if k + auto_fit.STAT_NAME[n] in c], "range": [c[k + "Min"], c[k + "Max"]]} for k in auto_fit.TARGETS}
        for k, f in fit.items():
            f["w"] = [c[k]] + [c[k + auto_fit.STAT_NAME[n]] for n in f["from"]]
        self.assertEqual(auto_fit.rules_stage(fit)["coefficients"], c, "rules_stage writes the stage the rules carry")

    def test_flat_frames(self):
        flat = lambda v: np.full((20, 20, 3), v, np.uint8)  # noqa: E731
        a, b = auto_features.stats_of(flat(40)), auto_features.stats_of(flat(215))
        self.assertAlmostEqual(a["med"], 40 / 255, places=6)
        self.assertEqual((a["clipHi"], a["clipLo"], b["satMean"]), (0.0, 0.0, 0.0))
        self.assertAlmostEqual(a["r"], 40 / 255, places=9)
        self.assertAlmostEqual(a["g"], 40 / 255, places=9)

    def test_constant_and_line(self):
        rows = [{"f": {"p75": x}, "Exposure2012": 1.0 - 2.0 * x, "day": "d%d" % (i % 3)} for i, x in enumerate(np.linspace(0.2, 0.9, 30))]
        w = auto_fit.solve(rows, ["p75"], "ev", lam=0)
        self.assertAlmostEqual(float(w[0]), 1.0, places=6)
        self.assertAlmostEqual(float(w[1]), -2.0, places=6)
        self.assertLess(auto_fit.leave_day_out(rows, ["p75"], "ev").mean(), 0.02)  # the fit's small ridge
        self.assertAlmostEqual(float(auto_fit.solve(rows, [], "ev")[0]), float(np.median([r["Exposure2012"] for r in rows])))

    def test_predictions_stay_in_range(self):
        rows = [{"f": {"p75": 0.0}}, {"f": {"p75": 5.0}}]
        p = auto_fit.predict(np.array([1.4275, -2.2188]), rows, ["p75"], "ev")
        self.assertEqual(list(p), [auto_fit.RANGE["ev"][1], auto_fit.RANGE["ev"][0]])

    def test_before_rule_leaves_a_good_exposure(self):
        st = auto_features.stats_of(np.full((20, 20, 3), 118, np.uint8))
        self.assertEqual(auto_fit.page_auto_v1(st), {"ev": 0.0, "hl": 0, "sh": 0, "wh": 0, "bl": 0, "con": 0, "vib": 0})

    def test_carry_matches_the_page(self):
        # the same pairs as lumina-core-v4.test.mjs ("carry: …"), the same numbers
        R = {"ev": 0.2, "hl": -70, "sh": 54, "wh": 13, "bl": -20, "con": 6, "vib": 15}
        E = lambda d, o: (d, {**R, **o}, R)  # noqa: E731
        self.assertEqual(auto_fit.carry([]), {})
        self.assertTrue(auto_fit.carries(R))
        self.assertFalse(auto_fit.carries({"ev": 0.5}))
        one = auto_fit.carry([E(1, {"ev": 0.6})])
        self.assertEqual({k: round(v, 4) for k, v in one.items()}, {"ev": 0.1801, "hl": 0, "sh": 0, "wh": 0, "bl": 0, "con": 0, "vib": 0})
        run = auto_fit.carry([E(1, {"ev": 0.6, "wh": 30}), E(2, {"ev": 0.55, "wh": 30}), E(3, {"ev": 0.6, "wh": 28}),
                              E(4, {"ev": -0.4, "vib": 40}), E(5, {"ev": 0.65, "wh": 30})])
        self.assertEqual({k: round(v, 4) for k, v in run.items()}, {"ev": 0.2962, "hl": 0, "sh": 0, "wh": 12.5902, "bl": 0, "con": 0, "vib": 0})

    def test_carry_by_light(self):
        # lumina-core-v4.test.mjs "light value …" and "carry: edits in this light lead …": the same numbers
        R = {"ev": 0.2, "hl": -70, "sh": 54, "wh": 13, "bl": -20, "con": 6, "vib": 15}
        self.assertAlmostEqual(auto_fit.light_value(2.8, 1 / 250, 400), 8.94, places=2)
        self.assertAlmostEqual(auto_fit.light_value(16, 1 / 100, 100), 14.64, places=2)
        self.assertIsNone(auto_fit.light_value(None, 1 / 250, 400))
        mixed = [(1, {**R, "ev": 0.7}, R, 6), (2, {**R, "ev": 0.7}, R, 6), (3, {**R, "ev": 0.7}, R, 6), (4, {**R, "ev": -0.1}, R, 0), (5, {**R, "ev": -0.1}, R, 0)]
        self.assertAlmostEqual(auto_fit.carry([x[:3] for x in mixed])["ev"], 0.3703, places=4)
        self.assertAlmostEqual(auto_fit.carry(mixed)["ev"], -0.1766, places=4)
        # a shoot that alternates sun (finished 0.4 over the recipe) and shade (0.2 under): with light each kind follows its own
        rows = [{**{auto_fit.TARGETS[k]: R[k] + ((0.4 if i % 2 == 0 else -0.2) if k == "ev" else 0) for k in R}, "lv": 14.0 if i % 2 == 0 else 8.0} for i in range(12)]
        _, lit = auto_fit.replay(rows, [R] * 12)
        _, flat = auto_fit.replay([{k: v for k, v in r.items() if k != "lv"} for r in rows], [R] * 12)
        self.assertLess(float(np.mean(lit["ev"][4:])), 0.6 * float(np.mean(flat["ev"][4:])))

    def test_log(self):
        # the page's file (Sets' autoLogFile): three Autos, one kept, one changed by hand, one a brighter pick
        A = {"ev": 0.2, "hl": -70, "sh": 54, "wh": 13, "bl": -20, "con": 6, "vib": 15}
        log = {"v": 1, "shoot": "s", "rows": [
            {"files": ["a.ARW"], "auto": A, "look": A, "pick": 0, "kept": True, "moved": {}},
            {"files": ["b.ARW"], "auto": A, "look": {**A, "sh": 40, "ev": 0.1}, "pick": 0, "kept": False, "moved": {"sh": -14, "ev": -0.1}},
            {"files": ["c.ARW"], "auto": A, "look": {**A, "ev": 0.5}, "pick": 1, "kept": False, "moved": {"ev": 0.3}}]}
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "lumina-auto-log.json")
            json.dump(log, open(p, "w"))
            s = auto_fit.log_summary(auto_fit.read_logs([p, p]))
            json.dump({"v": 2, "rows": []}, open(p, "w"))
            with self.assertRaises(SystemExit):
                auto_fit.read_logs([p])
        self.assertEqual((s["n"], s["kept"], s["changed"], s["picks"]), (6, 2, 4, {"darker": 0, "auto": 4, "brighter": 2}))
        self.assertAlmostEqual(s["move"]["ev"], 0.2)
        self.assertAlmostEqual(s["move"]["sh"], 7.0)
        self.assertAlmostEqual(s["lean"]["ev"], 0.2 / 3)
        self.assertAlmostEqual(s["lean"]["sh"], -14 / 3)
        self.assertEqual(s["move"]["wh"], 0.0)

    def test_carry_replay(self):
        # a shoot the owner finishes 0.4 stops over the recipe: from the second photo on, the carry closes most of it
        rec = {"ev": 0.2, "hl": -70, "sh": 54, "wh": 13, "bl": -20, "con": 6, "vib": 15}
        rows = [{auto_fit.TARGETS[k]: rec[k] + (0.4 if k == "ev" else 0) for k in rec} for _ in range(8)]
        plain, carried = auto_fit.replay(rows, [rec] * 8)
        self.assertEqual(len(plain["ev"]), 7)
        self.assertAlmostEqual(float(np.mean(plain["ev"])), 0.4)
        self.assertLess(carried["ev"][-1], 0.11)
        self.assertLess(carried["ev"][-1], carried["ev"][0])
        self.assertEqual(max(carried["hl"]), 0)

    def test_three(self):
        # a shoot the owner wants 0.45 stops over the recipe, taking only the nearest of Auto's three (±0.30)
        rec = {"ev": 0.2, "hl": -70, "sh": 54, "wh": 13, "bl": -20, "con": 6, "vib": 15}
        rows = [{auto_fit.TARGETS[k]: rec[k] + (0.45 if k == "ev" else 0) for k in rec} for _ in range(8)]
        plain, picked, picks = auto_fit.replay_three(rows, [rec] * 8, 0.3)
        self.assertEqual(picks[0], 1)                      # the first photo: brighter
        self.assertAlmostEqual(picked[0], 0.15)            # … which leaves 0.15
        self.assertAlmostEqual(float(np.mean(plain)), 0.45)
        self.assertLess(float(np.mean(picked)), 0.12)      # the picks alone teach the carry
        self.assertIn(0, picks[3:])                        # and soon Auto itself is the nearest
        # a photo right on Auto: the middle, and nothing is learnt from it
        plain, picked, picks = auto_fit.replay_three([{auto_fit.TARGETS[k]: rec[k] for k in rec}] * 3, [rec] * 3, 0.3)
        self.assertEqual((picks, picked), ([0, 0, 0], [0.0, 0.0, 0.0]))

    def test_recipe_filter(self):
        self.assertFalse(auto_fit.carries_recipe({"Contrast2012": 0, "Vibrance": 0, "Highlights2012": 0}))
        self.assertTrue(auto_fit.carries_recipe({"Contrast2012": 6, "Vibrance": 0, "Highlights2012": 0}))


if __name__ == "__main__":
    unittest.main()
