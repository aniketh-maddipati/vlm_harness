#!/usr/bin/env python3
"""The landing loop's verify rules (Scripts/verify.py), no suites run: python3 Tests/loop/verify_rules_test.py

decide(): the loop's own commits are never a culprit, a revert that fixed nothing is undone and its landing pardoned,
blame only inside a landing's areas. parse_results(): a guard line is not a suite. normal_qos(): out of the background
band. revert(undo=…): a Loop undo commit on a scratch hot/dev, and land.sh's undone() sees it."""
import atexit, json, os, shutil, subprocess, sys, tempfile, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TMP = tempfile.mkdtemp(prefix="verify-rules-")
atexit.register(shutil.rmtree, TMP, True)
os.environ["LUMINA_LOOP_DIR"] = os.path.join(TMP, "loop")          # never the real loop folder
os.environ["LUMINA_HOT_DIR"] = os.path.join(TMP, "hot")
os.environ["LUMINA_VERIFY_PUSH"] = "0"
sys.path.insert(0, os.path.join(ROOT, "Scripts"))
import verify  # noqa: E402

A, B, R = "a" * 40, "b" * 40, "c" * 40


def tip(sha, branch, base="0" * 40):
    return {"sha": sha, "base": base, "branch": branch}


def every(_):
    return None


class Parse(unittest.TestCase):
    def test_guard_line_is_not_a_suite(self):
        res, cut = verify.parse_results(
            "PASS  canvas-ops   97s  ok 1\nFAIL  ask-typed  16s  ok 7 FAIL 2\n"
            "FAIL  'web-suites-verify' reached its limit of 1200 s and was stopped\n"
            "  FAIL  ask-typed  16s\nFAIL  web_suites: 1 / 2 passed\n")
        self.assertEqual(res, {"canvas-ops": "PASS", "ask-typed": "FAIL"})
        self.assertTrue(cut)

    def test_whole_run(self):
        res, cut = verify.parse_results("PASS  lumina-core-v4.test  3s\nPASS  web_suites: 1 / 1 suites")
        self.assertEqual(res, {"lumina-core-v4.test": "PASS"})
        self.assertFalse(cut)


class Decide(unittest.TestCase):
    def test_loop_revert_is_never_a_culprit(self):
        # 12:57 on 2026-12-04: ask-typed red at the revert 6a39f07d itself → it reverted its own revert
        d = verify.decide({"failed": []}, ["edit-hand"], lambda s: tip(R, "loop-revert"), every)
        self.assertEqual(d["culprits"], {})
        self.assertIn("loop's own loop-revert", d["unblamed"]["edit-hand"])

    def test_loop_undo_is_never_a_culprit(self):
        d = verify.decide({"failed": []}, ["parity"], lambda s: tip(R, "loop-undo"), every)
        self.assertEqual(d["culprits"], {})

    def test_revert_that_fixed_nothing_is_undone_and_pardoned(self):
        w = {"landing": A, "revert": R, "revert_base": B, "branch": "claude/ask-integrate", "why": ["ask-typed"]}
        d = verify.decide({"failed": [], "watch": [w]}, ["ask-typed"], lambda s: self.fail("no blame for it"), every)
        self.assertEqual([u["landing"] for u in d["undo"]], [A])
        self.assertEqual(d["undo"][0]["still"], ["ask-typed"])
        self.assertEqual(d["pardoned"], {A: ["ask-typed"]})
        self.assertEqual(d["culprits"], {})

    def test_pardoned_landing_never_reverted_again(self):
        d = verify.decide({"failed": [], "pardoned": {A: ["ask-typed"]}}, ["ask-typed"],
                          lambda s: tip(A, "claude/ask-integrate"), every)
        self.assertEqual(d["culprits"], {})
        self.assertIn("stayed red", d["unblamed"]["ask-typed"])

    def test_pardon_is_per_suite(self):
        d = verify.decide({"failed": [], "pardoned": {A: ["ask-typed"]}}, ["canvas-ops"],
                          lambda s: tip(A, "claude/ask-integrate"), every)
        self.assertEqual(list(d["culprits"]), [A])

    def test_revert_that_fixed_some_stands(self):
        w = {"landing": A, "revert": R, "revert_base": B, "branch": "x", "why": ["ask-typed", "plumbing-harness"]}
        d = verify.decide({"failed": [], "watch": [w]}, ["ask-typed"], lambda s: None, every)
        self.assertEqual(d["undo"], [])
        self.assertEqual([x["still"] for x in d["stands"]], [["ask-typed"]])

    def test_revert_that_worked_is_left_alone(self):
        w = {"landing": A, "revert": R, "revert_base": B, "branch": "x", "why": ["ask-typed"]}
        d = verify.decide({"failed": [], "watch": [w]}, [], lambda s: None, every)
        self.assertEqual((d["undo"], d["stands"], d["pardoned"]), ([], [], {}))

    def test_blame_by_area(self):
        d = verify.decide({"failed": []}, ["edit-hand", "ask-typed"], lambda s: tip(A, "claude/ask-integrate"),
                          lambda t: {"ask-typed", "ask-line"})
        self.assertEqual(d["culprits"][A]["why"], ["ask-typed"])
        self.assertIn("outside", d["unblamed"]["edit-hand"])

    def test_no_web_files_no_blame(self):
        d = verify.decide({"failed": []}, ["canvas-ops"], lambda s: tip(A, "claude/native"), lambda t: set())
        self.assertEqual(d["culprits"], {})

    def test_no_landing(self):
        d = verify.decide({"failed": []}, ["canvas-ops"], lambda s: None, every)
        self.assertIn("no landing", d["unblamed"]["canvas-ops"])


class Reruns(unittest.TestCase):
    """Only a second FAIL counts; a red by its own time limit is rerun alone and reverts only when the Mac was quiet."""

    def test_timed_out(self):
        log = ("FAIL  ask-phrasing                  301s  ok 97   FAIL 1   exit 124 · /x/ask-phrasing.log\n"
               "FAIL  ask-typed                      16s  ok 7    FAIL 2   exit 1 · /x/ask-typed.log\n"
               "FAIL  'web-suites-verify' reached its limit of 1200 s and was stopped\n")
        self.assertEqual(verify.timed_out(log), {"ask-phrasing"})

    def test_verdicts(self):
        new = ["a-pass", "a-fail", "a-none", "t-pass", "t-assert", "t-again-busy", "t-again-quiet"]
        tout = {"t-pass", "t-assert", "t-again-busy", "t-again-quiet"}
        again = {"a-pass": "PASS", "a-fail": "FAIL"}
        alone = {"t-pass": "PASS", "t-assert": "FAIL", "t-again-busy": "FAIL", "t-again-quiet": "FAIL"}
        still, flaky, unconf, under = verify.classify_reruns(new, tout, again, alone, {"t-again-busy", "t-again-quiet"}, 30.0)
        self.assertEqual(still, ["a-fail", "t-assert"])
        self.assertEqual(flaky, ["a-pass", "t-pass"])
        self.assertEqual(unconf, ["a-none"])
        self.assertEqual(under, ["t-again-busy", "t-again-quiet"])
        still, _, _, under = verify.classify_reruns(new, tout, again, alone, {"t-again-busy", "t-again-quiet"}, 2.5)
        self.assertEqual(still, ["a-fail", "t-assert", "t-again-busy", "t-again-quiet"])   # quiet Mac: a real red
        self.assertEqual(under, [])


@unittest.skipUnless(sys.platform == "darwin", "Darwin's background band")
class Qos(unittest.TestCase):
    def test_out_of_the_background_band(self):
        code = ("import sys, subprocess; sys.path.insert(0, sys.argv[1]); import verify; was = verify.normal_qos(); "
                "pri = subprocess.run(['sh', '-c', 'ps -o pri= -p $$'], capture_output=True, text=True).stdout.strip(); "
                "print(was, pri)")
        out = subprocess.run(["/usr/sbin/taskpolicy", "-b", sys.executable, "-c", code, os.path.join(ROOT, "Scripts")],
                             capture_output=True, text=True, env=dict(os.environ)).stdout.split()
        self.assertEqual(out[0], "True")
        self.assertGreater(int(out[1]), 4, "a child still in the background band (pri 4)")


class Undo(unittest.TestCase):
    """revert(), then revert(undo=…) on a scratch hot/dev: the landing comes back, the trailers say so."""

    def git(self, *a):
        r = subprocess.run(["git", "-C", os.environ["LUMINA_HOT_DIR"], *a], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.strip()

    def test_revert_then_undo(self):
        hot = os.environ["LUMINA_HOT_DIR"]
        os.makedirs(hot, exist_ok=True)
        os.makedirs(verify.LOOP, exist_ok=True)
        self.git("init", "-q", "-b", "hot/dev")
        self.git("config", "user.email", "t@t"); self.git("config", "user.name", "t")
        open(os.path.join(hot, "f.txt"), "w").write("one\n")
        self.git("add", "."); self.git("commit", "-qm", "base")
        base = self.git("rev-parse", "HEAD")
        open(os.path.join(hot, "f.txt"), "w").write("one\nwrap\n")
        self.git("commit", "-qam", "the wrap")
        landing = self.git("rev-parse", "HEAD")
        with open(os.path.join(verify.LOOP, "landings.jsonl"), "w") as f:
            f.write(json.dumps({"sha": landing, "base": base, "branch": "claude/ask-integrate", "by": "ask-query",
                                "area": "ask-line"}) + "\n")
        rev, info = verify.revert({"sha": landing, "base": base}, "ask-typed red", TMP)
        self.assertTrue(rev, info)
        self.assertEqual(open(os.path.join(hot, "f.txt")).read(), "one\n")
        w = {"landing": landing, "revert": rev, "revert_base": landing, "branch": "claude/ask-integrate", "by": "ask-query",
             "area": "ask-line", "why": ["ask-typed"], "still": ["ask-typed"]}
        und, info = verify.revert({"sha": rev, "base": landing}, "ask-typed still red without it", TMP, undo=w)
        self.assertTrue(und, info)
        self.assertEqual(open(os.path.join(hot, "f.txt")).read(), "one\nwrap\n")
        msg = self.git("log", "-1", "--format=%B")
        self.assertIn(f"Lumina-Undoes: {rev}", msg)
        self.assertIn(f"Lumina-Restores: {landing}", msg)
        self.assertNotIn("Lumina-Revert-Branch", msg)
        rows = [json.loads(l) for l in open(os.path.join(verify.LOOP, "landings.jsonl"))]
        self.assertEqual([r["branch"] for r in rows], ["claude/ask-integrate", "loop-revert", "loop-undo"])
        self.assertEqual(verify.landing_row(und)["branch"], "loop-undo")
        # land.sh's undone(): the grep it runs finds the undo for that revert
        self.assertEqual(self.git("log", "-1", "--format=%H", f"--grep=^Lumina-Undoes: {rev}", "hot/dev"), und)


if __name__ == "__main__":
    unittest.main(verbosity=1)
