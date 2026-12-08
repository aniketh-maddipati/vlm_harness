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


def dead_pid():
    p = subprocess.Popen([sys.executable, "-c", "pass"])
    p.wait()
    return p.pid


class Survive(unittest.TestCase):
    """Verify survives the Mac (2026-12-08): a sleep voids the run, a dead run's record is cleared, an unfinished tip is
    tried again RETRY_MAX times and no more."""

    def setUp(self):
        self.off, verify.OFF = verify.OFF, os.path.join(TMP, "no-tests-off")
        shutil.rmtree(verify.Q, True)
        os.makedirs(verify.Q)

    def tearDown(self):
        verify.OFF = self.off

    def test_slept(self):
        self.assertFalse(verify.slept(1800, 1800))
        self.assertFalse(verify.slept(1800 + verify.SLEEP_SLACK, 1800))
        self.assertTrue(verify.slept(39000, 1800), "a night asleep is not a 30 min run")

    def test_may_retry(self):
        self.assertTrue(verify.may_retry({"sha": A, "verdict": "unfinished"}, A))
        self.assertTrue(verify.may_retry({"sha": A, "verdict": "unfinished", "tries": verify.RETRY_MAX}, A))
        self.assertFalse(verify.may_retry({"sha": A, "verdict": "unfinished", "tries": verify.RETRY_MAX + 1}, A))
        self.assertFalse(verify.may_retry({"sha": A, "verdict": "green"}, A))
        self.assertFalse(verify.may_retry({"sha": B, "verdict": "unfinished"}, A))

    def test_unfinished_counts_tries(self):
        verify.unfinished(A, "exit 124")
        self.assertEqual(verify.read(verify.LAST)["tries"], 1)
        verify.unfinished(A, "exit 124")
        self.assertEqual(verify.read(verify.LAST)["tries"], 2)
        note = verify.read(os.path.join(verify.INBOX, f"verify-unfinished-{A[:8]}.json"))
        self.assertIn("heartbeat", note["next"])
        verify.unfinished(A, "exit 124")
        note = verify.read(os.path.join(verify.INBOX, f"verify-unfinished-{A[:8]}.json"))
        self.assertIn("not tried again", note["next"])
        verify.unfinished(B, "exit 124")
        self.assertEqual(verify.read(verify.LAST)["tries"], 1, "another tip starts at one")

    def test_kick_queues_an_unfinished_tip_again_then_stops(self):
        verify.unfinished(A, "exit 124")
        verify.kick(A, spawn=False)
        self.assertEqual(verify.read(verify.PENDING)["sha"], A)
        os.remove(verify.PENDING)
        verify.unfinished(A, "exit 124"); verify.unfinished(A, "exit 124")          # tries 3: the retries are used
        verify.kick(A, spawn=False)
        self.assertFalse(os.path.exists(verify.PENDING))

    def test_kick_leaves_a_verdict_alone(self):
        for v in ("green", "red", "reverted"):
            verify.write(verify.LAST, {"sha": A, "verdict": v})
            verify.kick(A, spawn=False)
            self.assertFalse(os.path.exists(verify.PENDING), v)

    def test_a_dead_runs_record_is_cleared_and_the_tip_queued(self):
        verify.write(verify.RUNNING, {"sha": A, "pid": dead_pid(), "started": "2026-12-08T10:55:00"})
        verify.write(verify.XPENDING, {"sha": A})
        verify.kick(A, spawn=False)
        self.assertFalse(os.path.exists(verify.RUNNING))
        self.assertFalse(os.path.exists(verify.XPENDING))
        last = verify.read(verify.LAST)
        self.assertEqual((last["sha"], last["verdict"], last["tries"]), (A, "unfinished", 1))
        self.assertIn("died", last["why"])
        self.assertEqual(verify.read(verify.PENDING)["sha"], A)

    def test_a_live_run_is_left_alone(self):
        verify.write(verify.RUNNING, {"sha": A, "pid": os.getpid()})
        verify.kick(A, spawn=False)
        self.assertEqual(verify.read(verify.RUNNING)["sha"], A)
        self.assertFalse(os.path.exists(verify.PENDING))
        self.assertFalse(os.path.exists(verify.LAST))


class Turn(unittest.TestCase):
    """Verify's turn (2026-12-08): after TURN_LANDINGS landings or TURN_AGE unverified it holds the slot and landings
    wait (land.sh's wait reads verify/turn.json), at most once in TURN_GAP."""

    def test_turn_due(self):
        hour = 3600
        self.assertEqual(verify.turn_due(0, 9 * hour, 9 * hour), "")
        self.assertEqual(verify.turn_due(verify.TURN_LANDINGS - 1, verify.TURN_AGE - 1, 9 * hour), "")
        self.assertIn("landings", verify.turn_due(verify.TURN_LANDINGS, 60, 9 * hour))
        self.assertIn("h", verify.turn_due(1, verify.TURN_AGE, 9 * hour))
        self.assertEqual(verify.turn_due(40, 40 * hour, verify.TURN_GAP - 1), "", "one turn per TURN_GAP")

    def test_unverified_counts_hot_devs_moves_since_the_verified_tip(self):
        d = os.path.join(TMP, "turn-repo")
        os.makedirs(d)

        def g(*a):
            return subprocess.run(["git", *a], cwd=d, capture_output=True, text=True)
        g("init", "-q", "-b", "hot/dev"); g("config", "user.email", "t@t"); g("config", "user.name", "t")
        shas = []
        for i in range(4):
            open(os.path.join(d, "f.txt"), "w").write(f"{i}\n")
            g("add", "."); g("commit", "-qm", f"c{i}")
            shas.append(g("rev-parse", "HEAD").stdout.strip())
        was, verify.git = verify.git, g
        try:
            n, oldest = verify.unverified(shas[1])
            self.assertEqual(n, 2)
            self.assertLessEqual(abs(oldest - __import__("time").time()), 60)
            self.assertEqual(verify.unverified(shas[3])[0], 0, "the tip is the verified one")
            self.assertEqual(verify.unverified("")[0], 4)
        finally:
            verify.git = was

    def wait(self, turn, wait="1"):
        """land.sh's wait_slot, as land.sh runs it, on a scratch loop folder."""
        import re
        src = re.search(r"wait_slot\(\) \{\n.*?<<'PY'\n(.*?)\nPY\n", open(os.path.join(ROOT, "Scripts/land.sh")).read(), re.S)[1]
        loop = tempfile.mkdtemp(dir=TMP)
        os.makedirs(os.path.join(loop, "verify")); os.makedirs(os.path.join(loop, "runs"))
        json.dump(turn, open(os.path.join(loop, "verify", "turn.json"), "w"))
        return subprocess.run([sys.executable, "-c", src, os.path.join(loop, "runs"), "land-stills", wait, "", "stills", loop],
                              capture_output=True, text=True, timeout=60)

    def test_a_landing_waits_for_verifys_turn(self):
        import time
        r = self.wait({"sha": A, "pid": os.getpid(), "since": "now", "until": time.time() + 600, "why": "5 landings unverified"})
        self.assertEqual(r.returncode, 1, r.stderr)                         # still its turn after the wait: the landing gives up
        self.assertIn("its turn (5 landings unverified)", r.stdout)

    def test_a_turn_that_ended_ran_out_or_died_holds_nobody(self):
        import time
        for t in ({"pid": os.getpid(), "until": time.time() + 600, "ended": time.time()},
                  {"pid": os.getpid(), "until": time.time() - 1},
                  {"pid": dead_pid(), "until": time.time() + 600}):
            r = self.wait(dict(t, sha=A))
            self.assertEqual((r.returncode, r.stdout), (0, ""), (t, r.stderr))


if __name__ == "__main__":
    unittest.main(verbosity=1)
