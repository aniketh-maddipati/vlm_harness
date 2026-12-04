#!/usr/bin/env python3
"""Landing lanes (Scripts/land_lanes.py, land_batch.py's onto(), verify.py's lane rule): python3 Tests/loop/land_lanes_test.py

Which lane a file takes, which suites are whose, when a move of hot/dev during a gate needs a new gate, the lock order,
and the last step on a scratch hot/dev: unmoved → fast-forward; moved in the other lane → merged in, no new gate;
moved in this lane → refused (land again). No suite runs, nothing on the real hot/dev or loop folder."""
import atexit, json, os, shutil, subprocess, sys, tempfile, threading, time, types, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TMP = tempfile.mkdtemp(prefix="land-lanes-")
atexit.register(shutil.rmtree, TMP, True)
os.environ["LUMINA_LOOP_DIR"] = os.path.join(TMP, "loop")
os.environ["LUMINA_HOT_DIR"] = os.path.join(TMP, "repo")
os.environ["LUMINA_VERIFY_PUSH"] = "0"
sys.path.insert(0, os.path.join(ROOT, "Scripts"))
import land_lanes as L  # noqa: E402
import land_batch  # noqa: E402
import verify  # noqa: E402

S, V = frozenset({"stills"}), frozenset({"video"})


class Files(unittest.TestCase):
    def test_lanes(self):
        cases = {
            "design/handoff/lumina-cull/Lumina Sets v12.dc.html": S,
            "design/handoff/lumina-cull/lumina-canvas.js": S,
            "Lumina/Sets/Web/Lumina Sets v12.dc.html": S,
            "Lumina/Sets/Web/lumina-ask.js": S,
            "design/handoff/lumina-ingest/lumina-ingest-shoots.js": S,
            "Tests/web/ask-typed.mjs": S,
            "Tests/web/ask-lib.mjs": S,
            "design/handoff/lumina-skim/Lumina Skim v3.dc.html": V,
            "Lumina/Sets/Web/Lumina Skim v3.dc.html": V,
            "Lumina/Sets/Web/lumina-video-data-mvp.js": V,
            "Lumina/Sets/Video/SkimExport.swift": V,
            "Lumina/Sets/Core/SkimFollower.swift": V,
            "Tests/web/skim-grid.test.mjs": V,
            "Tests/web/skim-export.mjs": V,
            "Config/Skim.xcconfig": V,
            "Lumina/Sets/Web/plumbing.js": L.BOTH,
            "Lumina/Sets/Web/support.js": L.BOTH,
            "Lumina/Sets/Core/SetsBridge.swift": L.BOTH,
            "Lumina/Sets/Core/SetsOffline.swift": L.BOTH,
            "Lumina/Sets/Look/LookMath.swift": L.BOTH,
            "Scripts/land.sh": L.BOTH,
            "Config/Lumina-Sets.entitlements": L.BOTH,
            "Tests/web/lib.mjs": L.BOTH,
            "design/handoff/vendor/react.production.min.js": L.BOTH,
            "Tools/prosim/sim.mjs": frozenset(),
            "Tools/LuminaProbe/Sources/LuminaProbe/Runner.swift": L.BOTH,
            "AGENTS.md": frozenset(),
        }
        for f, want in cases.items():
            self.assertEqual(L.lanes_of_file(f), want, f)

    def test_trust_inventory_is_shared(self):
        # TRUST.md is what trust_check.py (every lane's gate) reads: shared, though docs and Markdown take no lane
        self.assertEqual(L.lanes_of_file("docs/release/TRUST.md"), L.BOTH)

    def test_union(self):
        self.assertEqual(L.lanes_of(["Tests/web/skim-grid.test.mjs", "Tests/web/ask-typed.mjs"]), L.BOTH)
        self.assertEqual(L.lanes_of(["Tools/x.py", "Tests/web/skim-grid.test.mjs"]), V)
        self.assertEqual(L.lanes_of([]), frozenset())

    def test_suites(self):
        self.assertEqual(L.suite_lane("skim-grid.test"), "video")
        self.assertEqual(L.suite_lane("ask-typed"), "stills")
        self.assertEqual(L.suite_lane("lumina-core-v4.test"), "stills")

    def test_regate(self):
        self.assertFalse(L.needs_regate(S, ["design/handoff/lumina-skim/Lumina Skim v3.dc.html"]))
        self.assertFalse(L.needs_regate(V, ["design/handoff/lumina-cull/lumina-core-v4.js"]))
        self.assertTrue(L.needs_regate(S, ["design/handoff/lumina-cull/lumina-core-v4.js"]))
        self.assertTrue(L.needs_regate(V, ["Lumina/Sets/Web/plumbing.js"]))             # shared moves re-gate both
        self.assertFalse(L.needs_regate(S, ["Tools/prosim/sim.mjs", "docs/x.md"]))      # no lane
        self.assertFalse(L.needs_regate(frozenset(), ["Lumina/Sets/Web/plumbing.js"]))   # a no-lane landing

    def test_slots_lock_order(self):
        self.assertEqual(L.slots(L.BOTH), ["land-stills", "land-video"])
        self.assertEqual(L.slots(V), ["land-video"])
        self.assertEqual(L.slots(frozenset()), ["land-none"])
        self.assertEqual(L.parse("video stills x"), L.BOTH)


class Screen(unittest.TestCase):
    """live-check owns the screen: no landing, lane gate, batch or verify takes ~/LuminaEvidence/.screen.lock."""

    def test_no_screen_lock(self):
        for f in ("land.sh", "land_batch.py", "land_lanes.py", "verify.py"):
            text = open(os.path.join(ROOT, "Scripts", f)).read()
            self.assertNotIn("--screen", text, f)
            self.assertNotIn(".screen.lock", text, f)
            self.assertNotIn("LUMINA_SCREEN_LOCK_HELD", text, f)


class Lock(unittest.TestCase):
    def test_one_holder(self):
        got = threading.Event()
        release = threading.Event()

        def hold():
            with L.ff_lock():
                got.set(); release.wait(5)
        t = threading.Thread(target=hold); t.start()
        got.wait(5)
        # a second process (flock is per open file: another process sees it)
        code = ("import sys, os; sys.path.insert(0, sys.argv[1]); import land_lanes as L\n"
                "try:\n    with L.ff_lock(wait=1): print('got')\nexcept TimeoutError: print('busy')")
        out = subprocess.run([sys.executable, "-c", code, os.path.join(ROOT, "Scripts")], capture_output=True, text=True,
                             env=dict(os.environ)).stdout.strip()
        release.set(); t.join()
        self.assertEqual(out, "busy")


def sh(*a, cwd):
    r = subprocess.run(list(a), cwd=cwd, capture_output=True, text=True)
    assert r.returncode == 0, (a, r.stderr)
    return r.stdout.strip()


def commit(cwd, path, text, msg):
    p = os.path.join(cwd, path)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "w").write(text)
    sh("git", "add", "-A", cwd=cwd); sh("git", "commit", "-qm", msg, cwd=cwd)
    return sh("git", "rev-parse", "HEAD", cwd=cwd)


class LastStep(unittest.TestCase):
    """land_lanes.ff on a scratch repo: hot = the hot checkout on hot/dev, wt = a landing's worktree."""

    def setUp(self):
        self.d = tempfile.mkdtemp(dir=TMP)
        self.hot = os.path.join(self.d, "hot")
        os.makedirs(self.hot)
        sh("git", "init", "-q", "-b", "hot/dev", cwd=self.hot)
        sh("git", "config", "user.email", "t@t", cwd=self.hot); sh("git", "config", "user.name", "t", cwd=self.hot)
        self.base = commit(self.hot, "design/handoff/lumina-cull/a.js", "a\n", "base")
        commit(self.hot, "design/handoff/lumina-skim/v.js", "v\n", "video base")
        self.base = sh("git", "rev-parse", "HEAD", cwd=self.hot)
        self.wt = os.path.join(self.d, "wt")
        sh("git", "worktree", "add", "-q", "-b", "claude/stills", self.wt, self.base, cwd=self.hot)
        self.sha = commit(self.wt, "design/handoff/lumina-cull/a.js", "a\nstills change\n", "stills landing")

    def move_hot(self, path, text):
        """another landing fast-forwards hot/dev while this one gated"""
        other = os.path.join(self.d, "other")
        sh("git", "worktree", "add", "-q", "--detach", other, "hot/dev", cwd=self.hot)
        c = commit(other, path, text, "the other landing")
        sh("git", "merge", "-q", "--ff-only", c, cwd=self.hot)
        sh("git", "worktree", "remove", "--force", other, cwd=self.hot)
        return c

    def test_unmoved(self):
        code, out = L.ff(self.hot, self.sha, self.base, S, self.wt, "claude/stills")
        self.assertEqual(code, 0, out)
        self.assertEqual(out["sha"], self.sha)
        self.assertIsNone(out["merged"])
        self.assertEqual(sh("git", "rev-parse", "hot/dev", cwd=self.hot), self.sha)

    def test_other_lane_moved_is_merged_without_a_gate(self):
        moved = self.move_hot("design/handoff/lumina-skim/v.js", "v\nvideo change\n")
        code, out = L.ff(self.hot, self.sha, self.base, S, self.wt, "claude/stills")
        self.assertEqual(code, 0, out)
        self.assertEqual(out["merged"]["hot"], moved)
        self.assertEqual(out["merged"]["lanes"], "video")
        tip = sh("git", "rev-parse", "hot/dev", cwd=self.hot)
        self.assertEqual(tip, out["sha"])
        self.assertEqual(sh("git", "show", f"{tip}:design/handoff/lumina-skim/v.js", cwd=self.hot), "v\nvideo change")
        self.assertEqual(sh("git", "show", f"{tip}:design/handoff/lumina-cull/a.js", cwd=self.hot), "a\nstills change")

    def test_same_lane_moved_lands_again(self):
        moved = self.move_hot("design/handoff/lumina-cull/b.js", "b\n")
        code, out = L.ff(self.hot, self.sha, self.base, S, self.wt, "claude/stills")
        self.assertEqual(code, 3)
        self.assertIn("land again", out["why"])
        self.assertEqual(sh("git", "rev-parse", "hot/dev", cwd=self.hot), moved)

    def test_shared_moved_lands_again(self):
        self.move_hot("Lumina/Sets/Web/plumbing.js", "p\n")
        code, _ = L.ff(self.hot, self.sha, self.base, S, self.wt, "claude/stills")
        self.assertEqual(code, 3)

    def test_batch_onto_other_lane(self):
        """land_batch.onto: the batch's members merged again, in order, onto the other lane's move"""
        moved = self.move_hot("design/handoff/lumina-skim/v.js", "v\nvideo change\n")
        land_batch.HOT = self.hot
        steps = [({"branch": "claude/stills", "sha": self.sha}, self.sha)]
        new, err = land_batch.onto(steps, self.base, moved, S)
        self.assertIsNone(err)
        self.assertEqual(len(new), 1)
        c = new[0][1]
        self.assertEqual(sh("git", "rev-parse", f"{c}^1", cwd=self.hot), moved)
        self.assertEqual(sh("git", "show", f"{c}:design/handoff/lumina-cull/a.js", cwd=self.hot), "a\nstills change")
        new, err = land_batch.onto(steps, self.base, self.move_hot("design/handoff/lumina-cull/b.js", "b\n"), S)
        self.assertIsNone(new)
        self.assertIn("this batch's lane", err)


    def land_batch_through_records(self, moved):
        """land_batch.land, the whole last step: onto (if hot/dev moved), fast-forward, landings row, inbox note, push"""
        land_batch.HOT = self.hot
        land_batch.LOOP = loop = os.path.join(self.d, "loop")
        os.makedirs(loop)
        origin = os.path.join(self.d, "origin.git")
        sh("git", "init", "-q", "--bare", origin, cwd=self.d)
        sh("git", "remote", "add", "origin", origin, cwd=self.hot)
        steps = [({"branch": "claude/stills", "sha": self.sha, "by": "t", "area": "a"}, self.sha)]
        err = land_batch.land(steps, self.base, "suites 7/0", types.SimpleNamespace(log="L"), S)
        self.assertIsNone(err)
        tip = sh("git", "rev-parse", "hot/dev", cwd=self.hot)
        self.assertEqual(sh("git", "rev-parse", "refs/heads/hot/dev", cwd=origin), tip)   # pushed
        rows = [json.loads(l) for l in open(os.path.join(loop, "landings.jsonl"))]
        self.assertEqual(len(rows), 1)
        r = rows[0]
        self.assertEqual((r["sha"], r["branch"], r["batch"]), (tip, "claude/stills", 1))
        self.assertRegex(r["at"], r"^\d{4}-\d\d-\d\dT")                           # the clock, not a sha
        note = json.load(open(os.path.join(loop, "inbox", f"landed-{tip[:8]}.json")))
        self.assertEqual(note["branch"], "claude/stills")
        self.assertEqual(steps[0][0]["landed"], tip)
        self.assertEqual(sh("git", "show", f"{tip}:design/handoff/lumina-cull/a.js", cwd=self.hot), "a\nstills change")
        return r, tip

    def test_batch_land_records_unmoved(self):
        r, tip = self.land_batch_through_records(None)
        self.assertEqual((tip, r["base"], r["gate"]), (self.sha, self.base, "suites 7/0"))

    def test_batch_land_records_onto_the_other_lane(self):
        """the lanes' main path (hot/dev moved in the other lane while the batch gated): 39bb54f3 crashed here,
        `now` the sha shadowing now() the clock"""
        moved = self.move_hot("design/handoff/lumina-skim/v.js", "v\nvideo change\n")
        r, tip = self.land_batch_through_records(moved)
        self.assertEqual(r["base"], moved)
        self.assertIn(f"onto the other lane's {moved[:8]}, no new gate", r["gate"])
        self.assertEqual(sh("git", "rev-parse", f"{tip}^1", cwd=self.hot), moved)
        self.assertEqual(sh("git", "show", f"{tip}:design/handoff/lumina-skim/v.js", cwd=self.hot), "v\nvideo change")

    def test_batch_waiters_need_both_filters(self):
        """land_batch.waiters: a waiter joins only when its file lanes ⊆ the holder's AND its branch lane matches"""
        land_batch.HOT = self.hot
        land_batch.LANDQ = q = os.path.join(self.d, "landq")
        os.makedirs(q)
        for i, (br, ln) in enumerate([("claude/s2", "stills"),          # joins
                                      ("land/v", "video"),              # neither
                                      ("land/s", "stills"),             # file lanes fit, branch lane is video: out
                                      ("claude/both", "stills video")], # branch lane fits, file lanes don't: out
                                     1001):
            sh("git", "branch", br, self.sha, cwd=self.hot)
            json.dump({"pid": os.getpid(), "branch": br, "sha": self.sha, "lanes": ln, "since": str(i)},
                      open(os.path.join(q, f"{i}.json"), "w"))
        self.assertEqual([w["branch"] for w in land_batch.waiters(1, S, "claude/stills")], ["claude/s2"])
        self.assertEqual([w["branch"] for w in land_batch.waiters(1, L.BOTH, "land/x")], ["land/v", "land/s"])
        self.assertIs(land_batch.lane, L.branch_lane)     # one lane module


class VerifyLanes(unittest.TestCase):
    def test_video_red_never_reverts_a_stills_landing(self):
        t = {"sha": "a" * 40, "base": "b" * 40, "branch": "claude/stills"}
        d = verify.decide({"failed": []}, ["skim-grid.test", "ask-typed"], lambda s: t, lambda _t: None, lanes=lambda _t: S)
        self.assertEqual(d["culprits"][t["sha"]]["why"], ["ask-typed"])
        self.assertIn("a video suite", d["unblamed"]["skim-grid.test"])

    def test_stills_red_never_reverts_a_video_landing(self):
        t = {"sha": "a" * 40, "base": "b" * 40, "branch": "claude/skim"}
        d = verify.decide({"failed": []}, ["ask-typed"], lambda s: t, lambda _t: None, lanes=lambda _t: V)
        self.assertEqual(d["culprits"], {})

    def test_shared_landing_takes_both(self):
        t = {"sha": "a" * 40, "base": "b" * 40, "branch": "claude/native"}
        d = verify.decide({"failed": []}, ["ask-typed", "skim-grid.test"], lambda s: t, lambda _t: None, lanes=lambda _t: L.BOTH)
        self.assertEqual(sorted(d["culprits"][t["sha"]]["why"]), ["ask-typed", "skim-grid.test"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
