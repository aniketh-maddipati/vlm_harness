"""grade_fit.py: Lightroom's Color Grading as grade keys, the fit's bookkeeping, and the procedure
itself on a made-up Lightroom (the stage with other numbers), before anyone exports sweep 6."""
import json
import os
import sys
import unittest

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))
import grade_fit  # noqa: E402
import lookmath as lm  # noqa: E402
import parity  # noqa: E402

try:
    import scipy.optimize  # noqa: F401
    SCIPY = True
except ImportError:
    SCIPY = False


class GradeFitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(grade_fit.RULES) as f:
            cls.rules = json.load(f)

    def test_lightrooms_color_grading_becomes_the_grade_keys(self):
        look = parity.lr_to_look({"SplitToningShadowHue": 210, "SplitToningShadowSaturation": 40, "ColorGradeShadowLum": -10, "ColorGradeMidtoneHue": 360,
                                  "ColorGradeMidtoneSat": 5, "ColorGradeMidtoneLum": 3, "SplitToningHighlightHue": 40, "SplitToningHighlightSaturation": 30,
                                  "ColorGradeHighlightLum": 8, "ColorGradeGlobalHue": 300, "ColorGradeGlobalSat": 12, "ColorGradeGlobalLum": -4,
                                  "ColorGradeBlending": 75, "SplitToningBalance": -50, "Contrast": 20}, {}, (5200.0, 3.0))
        want = {"grade.sh.h": 210, "grade.sh.s": 40, "grade.sh.l": -10, "grade.mid.h": 0, "grade.mid.s": 5, "grade.mid.l": 3, "grade.hi.h": 40, "grade.hi.s": 30,
                "grade.hi.l": 8, "grade.all.h": 300, "grade.all.s": 12, "grade.all.l": -4, "grade.blend": 75, "grade.bal": -50, "con": 20}
        for key, v in want.items():
            self.assertEqual(look[key], v, key)
        # Lightroom's regions are fixed and it protects nothing: the look that stands for it does the same.
        self.assertFalse(look["grade.rel"])
        self.assertFalse(look["grade.skin"])
        self.assertTrue(lm.format_look(look).endswith("grade.blend:75 grade.bal:-50 grade.skin:0"))
        # Every key of the look string's grade has a Lightroom control, but the lift, the two switches.
        self.assertEqual(set(parity.LR_GRADE.values()) | {"grade.rel", "grade.lift", "grade.skin"}, set(lm.GRADE_RESET))
        # An export without a grade is the look it always was (Lightroom writes a hue and Blending 50 at rest).
        plain = parity.lr_to_look({"Exposure": 0.5, "SplitToningShadowHue": 210, "ColorGradeBlending": 50, "SplitToningBalance": 0}, {}, (5200.0, 3.0))
        self.assertNotIn("grade", lm.format_look(plain))
        self.assertTrue(plain["grade.skin"])
        self.assertEqual(grade_fit.grade_moves({"Exposure": 0.5, "SplitToningShadowHue": 210}), {})
        self.assertEqual(grade_fit.grade_moves({"SplitToningShadowHue": 210, "SplitToningShadowSaturation": 40}), {"grade.sh.h": 210, "grade.sh.s": 40})

    def test_sweep_6_is_55_grades_and_nothing_else(self):
        looks = grade_fit.sweep_looks()
        self.assertEqual(len(looks), 55)
        self.assertEqual(len({name for name, _ in looks}), 55)
        for name, look in looks:
            self.assertTrue(lm.grade_runs(look), name)
            rest = lm.format_look(look).split(" grade.")[0]
            self.assertEqual(rest, lm.format_look(lm.parse_look("")), f"{name} moves something that is not the grade")

    def test_pairs_are_a_photos_base_and_its_grade_only_exports(self):
        teal = {"SplitToningShadowHue": 210, "SplitToningShadowSaturation": 40}
        refs = [{"stem": "A", "kind": "base", "path": "A__base.jpg", "settings": {}},
                {"stem": "A", "kind": "position", "sweep": 6, "position": 3, "preset": "Shadows hue 210 sat 40", "path": "A__s06p03.jpg", "settings": teal},
                {"stem": "A", "kind": "position", "sweep": 4, "position": 1, "preset": "Texture +50", "path": "A__s04p01.jpg", "settings": {"Texture": 50}},
                {"stem": "A", "kind": "position", "sweep": 6, "position": 9, "preset": "mixed", "path": "A__s06p09.jpg", "settings": {**teal, "Exposure2012": 1.0}},
                {"stem": "A", "kind": "position", "sweep": 6, "position": 5, "preset": "broken", "path": "A__s06p05.jpg", "settings": teal, "error": "unreadable"},
                {"stem": "B", "kind": "position", "sweep": 6, "position": 3, "preset": "Shadows hue 210 sat 40", "path": "B__s06p03.jpg", "settings": teal}]
        pairs = grade_fit.pairs_of(refs)
        self.assertEqual([(stem, base, graded, preset) for stem, base, graded, _, preset in pairs], [("A", "A__base.jpg", "A__s06p03.jpg", "Shadows hue 210 sat 40")],
                         "B has no base; A's other exports are another feature's, a mix, or unreadable")
        self.assertEqual(pairs[0][3]["grade.sh.s"], 40)

    def test_sampling_leaves_clipped_pixels_out(self):
        base = np.array([[0.2, 0.3, 0.4], [0.99, 0.5, 0.5], [0.0, 0.2, 0.2], [0.5, 0.5, 0.5], [0.1, 0.1, 0.1]])
        ref = np.array([[0.2, 0.3, 0.4], [0.5, 0.5, 0.5], [0.1, 0.2, 0.2], [0.98, 0.5, 0.5], [0.1, 0.1, 0.2]])
        b, r = grade_fit.sample(base, ref, 10, seed=0)
        np.testing.assert_array_equal(b, base[[0, 4]])
        np.testing.assert_array_equal(r, ref[[0, 4]])
        b, _ = grade_fit.sample(np.full((500, 3), 0.3), np.full((500, 3), 0.3), 40, seed=1)
        self.assertEqual(len(b), 40)

    def test_bounds_keep_what_the_stage_needs(self):
        self.assertEqual(set(grade_fit.FREE), set(grade_fit.BOUNDS))
        start = grade_fit.start_of(self.rules)
        for n in grade_fit.FREE:
            lo, hi = grade_fit.BOUNDS[n]
            self.assertTrue(lo < start[n] < hi, f"{n}: the shipped {start[n]} is outside {lo} … {hi}")
            self.assertEqual(start[n], self.rules["stages"]["grade"]["coefficients"][n], f"{n}: the fallback is the shipped number")
        b = grade_fit.BOUNDS
        self.assertLessEqual(b["shadowsAt"][1], b["midtonesAt"][0])
        self.assertLessEqual(b["midtonesAt"][1], b["highlightsAt"][0])
        hues = [n for n, _ in lm.GRADE_HUES]
        for a, c in zip(hues, hues[1:]):
            self.assertLess(b[a][1], b[c][0], f"{a} could pass {c}")
        self.assertLess(b[hues[-1]][1], b[hues[0]][0] + 360)

    def test_a_fit_is_written_only_when_held_out_photos_agree(self):
        ok = {"start": {"heldOut": {"pairs": 55, "median": 1.7, "p95": 5.4}}, "fit": {"heldOut": {"pairs": 55, "median": 0.9, "p95": 3.0}}}
        self.assertIsNone(grade_fit.adoptable(ok))
        worse = {"start": ok["start"], "fit": {"heldOut": {"pairs": 55, "median": 1.8, "p95": 3.0}}}
        self.assertIn("worse", grade_fit.adoptable(worse))
        tail = {"start": ok["start"], "fit": {"heldOut": {"pairs": 55, "median": 1.0, "p95": 5.7}}}
        self.assertIn("worse", grade_fit.adoptable(tail))
        self.assertIn("no held-out", grade_fit.adoptable({"start": {"heldOut": {"pairs": 0}}, "fit": {"heldOut": {"pairs": 0}}}))

    @unittest.skipUnless(SCIPY, "scipy not installed")
    def test_the_fit_finds_a_made_up_lightrooms_numbers(self):
        data, truth = grade_fit.synthetic(self.rules, photos=2, pixels=140, seed=5)
        fitted, report = grade_fit.run(data, self.rules, holdout=2, max_nfev=30)
        self.assertEqual(report["heldOutPhotos"], ["photo1"])
        floor = grade_fit.score([d for d in data if d["stem"] == "photo1"], truth)
        start, held = report["start"]["heldOut"], report["fit"]["heldOut"]
        self.assertGreater(start["median"], 1.0, "the shipped numbers are not the made-up Lightroom's")
        self.assertLess(held["median"], floor["median"] + 0.1, f"held out {held} against the 8-bit floor {floor}")
        self.assertLess(held["p95"], floor["p95"] + 0.3)
        self.assertIsNone(grade_fit.adoptable(report))
        self.assertGreater(report["noGrade"]["median"], 3 * held["median"])
        for n, c in report["coefficients"].items():
            if not c["weak"] and not c["atBound"]:
                self.assertLess(abs(c["fit"] - grade_fit.TRUTH[n]), 0.12 * (grade_fit.BOUNDS[n][1] - grade_fit.BOUNDS[n][0]), f"{n}: {c}")
        # What sweep 6 pins: the regions, the strengths, the lightness scale. Honest about the rest.
        for n in ("shadowsAt", "midtonesAt", "highlightsAt", "chromaPerUnit", "luminancePerUnit", "balanceStops", "blendAt50"):
            self.assertFalse(report["coefficients"][n]["weak"], n)
        self.assertEqual(fitted["stages"]["grade"]["coefficients"]["gamutKnee"], self.rules["stages"]["grade"]["coefficients"]["gamutKnee"], "not the fit's to move")
        self.assertIn("held out", grade_fit.text(report))

    def test_relative_regions_land_one_grade_alike_across_exposures(self):
        rng = np.random.default_rng(2)
        L, C, h = rng.uniform(0.1, 0.95, 4000), rng.uniform(0, 0.08, 4000), rng.uniform(0, 2 * np.pi, 4000)
        scene = np.clip(lm.from_oklab(np.stack([L, C * np.cos(h), C * np.sin(h)], axis=-1)), 0.0, None)
        images = [(f"p{i}", np.clip(scene * gain, 0.0, 1.0)) for i, gain in enumerate((0.08, 0.2, 0.5, 1.0))]       # one scene, four exposures
        c = grade_fit.consistency(images, self.rules)
        for mode in ("fixed", "relative"):
            s = c[mode]["shares"]
            self.assertAlmostEqual(sum(s[n]["median"] for n in s), 1.0, delta=0.15)
        self.assertLess(c["relative"]["shares"]["shadows"]["sd"], 0.5 * c["fixed"]["shares"]["shadows"]["sd"])
        self.assertLess(c["relative"]["cast"]["spread"], 0.7 * c["fixed"]["cast"]["spread"])
        self.assertIn("relative", grade_fit.consistency_text(c))

    def test_nayatani_matches_the_published_implementations_values(self):
        # colour-science's doctests for colour.appearance.hke (Nayatani 1997): K_Br, and Γ for the
        # spectral colours at 430 … 630 nm against D65 with a 65 cd/m² adapting field (its default, VCC).
        np.testing.assert_allclose(grade_fit.nayatani_k_br(np.array([10.0, 30.0, 50.0, 70.0, 90.0])), [0.7134481, 0.8781172, 0.9606248, 1.0156689, 1.0567008], atol=1e-6)
        self.assertAlmostEqual(float(grade_fit.nayatani_k_br(63.66)), 1.0001284, places=6)
        xy = np.array([[0.1689, 0.0069], [0.0913, 0.1327], [0.1547, 0.8059], [0.5125, 0.4866], [0.7079, 0.2920]])       # CIE 1931 2°, the spectral locus
        d = -2 * xy[:, 0] + 12 * xy[:, 1] + 3
        uv = np.stack([4 * xy[:, 0] / d, 9 * xy[:, 1] / d], axis=-1)
        np.testing.assert_allclose(grade_fit.nayatani_gamma(uv, adapting=65, method="VCC"), [2.2468383, 1.4619799, 1.1801658, 0.9031318, 1.7999376], atol=5e-4)
        np.testing.assert_allclose(grade_fit.D65_UV, [0.19783, 0.46832], atol=1e-5)

    def test_a_colour_looks_lighter_than_a_grey_of_its_luminance(self):
        grey, blue, red, green, yellow = np.array([[0.5, 0.5, 0.5], [0, 0, 1], [1, 0, 0], [0, 1, 0], [1, 1, 0]], dtype=float)
        gap = lambda c: float(np.subtract(*grade_fit.equivalent_lightness(c)[::-1]))        # L*eq − L*
        self.assertAlmostEqual(gap(grey), 0.0, delta=0.02)
        self.assertAlmostEqual(float(grade_fit.equivalent_lightness(np.zeros(3))[1]), 0.0, delta=1e-6)
        # Strong in blue and red, weakest in yellow (High, Green & Nussbaum 2023 report the same order on displays).
        self.assertGreater(gap(blue), 10); self.assertGreater(gap(red), 10)
        self.assertLess(gap(yellow), gap(green)); self.assertLess(gap(green), gap(blue)); self.assertGreater(gap(yellow), 0)

    def test_cielab_at_d50_and_the_preferred_skin_colour(self):
        lab = grade_fit.lab_d50(np.array([[1, 1, 1], [1, 0, 0], [0, 0, 1]], dtype=float))
        np.testing.assert_allclose(lab[0], [100, 0, 0], atol=0.05)
        np.testing.assert_allclose(lab[1], [54.29, 80.81, 69.89], atol=0.05)        # sRGB red, Bradford-adapted (Lindbloom's table)
        np.testing.assert_allclose(lab[2], [29.57, 68.30, -112.03], atol=0.05)
        a, b = grade_fit.PREFERRED_SKIN
        self.assertAlmostEqual(float(np.degrees(np.arctan2(b, a))), 49.0, delta=0.7)      # the thesis: "a hue angle of 49° in D50"
        self.assertTrue(29.3 <= float(np.hypot(a, b)) <= 32.8)

    def test_three_measures_of_a_grade(self):
        rng = np.random.default_rng(4)
        n = 6000
        L, C, h = rng.uniform(0.15, 0.9, n), rng.uniform(0, 0.16, n), rng.uniform(0, 2 * np.pi, n)
        h[: n // 4] = np.radians(rng.normal(45.0, 4.0, n // 4))      # a quarter of it at real skin's hue (Oklab 45°, CIELAB 47°)
        C[: n // 4] = rng.uniform(0.05, 0.10, n // 4); L[: n // 4] = rng.uniform(0.5, 0.8, n // 4)
        scene = np.clip(lm.from_oklab(np.stack([L, C * np.cos(h), C * np.sin(h)], axis=-1)), 0.0, 1.0)
        q = grade_fit.quality([("a", scene), ("b", np.clip(scene * 0.7, 0.0, 1.0))], self.rules)
        s = q["skin"]
        self.assertEqual(s["photos"], 2)
        self.assertLess(s["on"]["turn"], s["off"]["turn"], "the protection holds skin's hue better than none")
        self.assertAlmostEqual(s["line"]["real"], 43.8, delta=1.0); self.assertAlmostEqual(s["line"]["preferred"], 45.3, delta=1.0)
        np.testing.assert_allclose(grade_fit.lab_d50(grade_fit.from_lab_d50([65.0, 21.0, 24.0])), [65.0, 21.0, 24.0], atol=1e-6)
        self.assertEqual(sorted(q["lightness"]), sorted(f"{x:g}" for x in grade_fit.QUALITY_HUES))
        for v in q["lightness"].values():
            self.assertLess(abs(v["lstar"]), 1.5, "a tint holds lightness (Oklab L; L* within a little of it)")
        # On greys every tint adds colour, so every tint looks lighter than the L* it holds, blue more than yellow.
        ramp = np.repeat(np.linspace(0.03, 0.8, 2000)[:, None], 3, axis=1)
        grey = grade_fit.quality([("g", ramp)], self.rules)
        self.assertEqual(grey["skin"]["photos"], 0)
        seen = {h: v["equivalent"] - v["lstar"] for h, v in grey["lightness"].items()}
        self.assertTrue(all(v > 0 for v in seen.values()), seen)
        self.assertGreater(seen["240"], seen["60"])
        self.assertIn("EV", grade_fit.quality_text(grey))
        self.assertEqual(list(q["hold"]), ["-2", "-1", "+0", "+1", "+2"])
        for ev, v in q["hold"].items():
            self.assertLessEqual(v["rolloff"]["hue"], v["clamp"]["hue"] + 0.05, f"{ev} EV: the roll-off keeps the asked hue at least as well as a clamp")
            self.assertLess(v["rolloff"]["hue"], 1.0)
            self.assertLessEqual(v["rolloff"]["chroma"], 1.0 + 1e-6)
        self.assertIn("preferred", grade_fit.quality_text(q))


if __name__ == "__main__":
    unittest.main()
