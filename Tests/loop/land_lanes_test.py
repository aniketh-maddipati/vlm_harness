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
            # native Swift and its XCTests: no lane for the web gate (verify.py's XCTest checks them), Skim's are video
            "Lumina/Sets/Core/SetsBridge.swift": frozenset(),
            "Lumina/Sets/Core/SetsSchemeHandler.swift": frozenset(),
            "Lumina/Sets/SetsHotReload.swift": frozenset(),
            "Lumina/Sets/Look/LookMath.swift": frozenset(),
            "LuminaLogicTests/SetsDevBusyTests.swift": frozenset(),
            "Tests/linux-swift/run.sh": frozenset(),
            "LuminaLogicTests/SkimSoundTests.swift": V,
            "LuminaLogicTests/SkimSkyTests.swift": V,
            "Lumina/Sets/SetsTourRunner.swift": S,      # selects stills-tour
            "Lumina/Sets/SetsAskRunner.swift": S,       # selects ask-runner
            "Lumina/Sets/SetsRootView.swift": S,        # stills-tour reads it
            "Lumina/Sets/Core/SetsOffline.swift": L.BOTH,   # webkit.py's offline test reads it
            "docs/release/TRUST.md": L.BOTH,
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

    def test_run_names_per_lane(self):
        """the gate's web_suites run name: one per lane, never the pre-lanes land.sh's bare web-suites-land (15:08:20:
        a lane gate and ask-185's pre-lanes gate both named web-suites-land, the second refused with exit 75)"""
        names = {L.run_name(S), L.run_name(V), L.run_name(L.BOTH), L.run_name(frozenset())}
        self.assertEqual(names, {"web-suites-land-stills", "web-suites-land-video", "web-suites-land-both", "web-suites-land-none"})
        out = subprocess.run([sys.executable, os.path.join(ROOT, "Scripts/land_lanes.py"), "run-name", "video"],
                             capture_output=True, text=True).stdout.strip()
        self.assertEqual(out, "web-suites-land-video")
        sh_src = open(os.path.join(ROOT, "Scripts/land.sh")).read()
        self.assertIn('sname="$(python3 "$LANES_PY" run-name $LANES', sh_src)
        self.assertNotRegex(sh_src, r"sname=web-suites-land[\s;]")
        py = open(os.path.join(ROOT, "Scripts/land_batch.py")).read()
        self.assertNotIn('"web-suites-land"', py)
        self.assertNotIn('"web-suites-land-video" if video', py)

    def test_web_copy_takes_its_sources_lane(self):
        """land/timeline: Lumina/Sets/Web/lumina-cut.js (new, from design/handoff/lumina-skim) matched the stills pattern"""
        self.assertEqual(L.lanes_of(["design/handoff/lumina-skim/lumina-cut.js", "Lumina/Sets/Web/lumina-cut.js"]), V)
        self.assertEqual(L.lanes_of(["Lumina/Sets/Web/lumina-cut.js"]),
                         V if os.path.exists(os.path.join(ROOT, "design/handoff/lumina-skim/lumina-cut.js")) else S)
        self.assertEqual(L.lanes_of(["design/handoff/lumina-cull/lumina-new.js", "Lumina/Sets/Web/lumina-new.js"]), S)
        self.assertEqual(L.lanes_of(["Lumina/Sets/Web/lumina-video-data-mvp.js"]), V)
        self.assertEqual(L.lanes_of(["Lumina/Sets/Web/Lumina Sets v12.dc.html"]), S)

    def test_slot_limit_scales_with_load(self):
        """motion-fix's land-stills was stopped at 1,204 s of a 1,200 s limit under load 20-49 (2026-12-04)"""
        self.assertEqual(L.slot_limit(4, 1), 1800)          # quiet Mac: 30 min (a whole selection: 1,264 to 1,298 s, 2026-12-14)
        self.assertEqual(L.slot_limit(4, 2), 2400)          # +10 min per other waiter
        self.assertEqual(L.slot_limit(10, 1), 2250)         # load 10: × 1.25
        self.assertEqual(L.slot_limit(20, 1), 2700)         # today's load: the 45 min cap
        self.assertEqual(L.slot_limit(49, 9), 2700)
        out = subprocess.run([sys.executable, os.path.join(ROOT, "Scripts/land_lanes.py"), "slot-limit", "9", "0"],
                             capture_output=True, text=True).stdout.strip()
        self.assertEqual(out, "2025")
        self.assertIn('slot_limit="$(python3 "$LANES_PY" slot-limit', open(os.path.join(ROOT, "Scripts/land.sh")).read())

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


class Busy(unittest.TestCase):
    """land_batch: a web_suites run refused with exit 75 while tests are on is BUSY: the whole batch waits and is gated
    again, never red, never split (20261204-150815-land_salvage3: two busy refusals split the batch into halves)."""

    def setUp(self):
        self.d = tempfile.mkdtemp(dir=TMP)
        self.saved = {k: getattr(land_batch, k) for k in ("gate", "land", "waiters", "LANDQ", "BUSY_SLEEP", "BUSY_WAIT")}
        land_batch.LANDQ = os.path.join(self.d, "landq")
        os.makedirs(land_batch.LANDQ)
        land_batch.BUSY_SLEEP = 0
        self.calls = []
        self.members = [{"pid": 900001, "sha": "b" * 40, "branch": "claude/two", "by": "t"},
                        {"pid": 900002, "sha": "c" * 40, "branch": "claude/three", "by": "t"}]
        land_batch.waiters = lambda pid, lanes, branch: list(self.members)

        def land(steps, base, why, a, lanes):
            for m, c in steps:
                m["landed"] = c
            return None
        land_batch.land = land

    def tearDown(self):
        for k, v in self.saved.items():
            setattr(land_batch, k, v)

    def run_main(self):
        argv = sys.argv
        sys.argv = ["land_batch.py", "--sha", "a" * 40, "--branch", "claude/one", "--log", self.d, "--pid", "900000"]
        try:
            return land_batch.main()
        finally:
            sys.argv = argv

    def results(self):
        return {m["pid"]: json.load(open(os.path.join(land_batch.LANDQ, f"result-{m['pid']}.json"))) for m in self.members}

    def test_busy_then_lands_the_whole_batch(self):
        def gate(group, logdir, tag, lanes):
            self.calls.append((tag, [m["branch"] for m in group]))
            if len(self.calls) < 3:
                raise land_batch.Busy("REFUSED  'web-suites-land-stills' is already running")
            return True, "suites 7/0", [(m, m["sha"]) for m in group], [], "t" * 40, "h" * 40
        land_batch.gate = gate
        self.assertEqual(self.run_main(), 0)
        whole = ["claude/one", "claude/two", "claude/three"]
        self.assertEqual(self.calls, [("1", whole)] * 3)          # the same whole batch each time: no halves
        self.assertTrue(all(r["code"] == 0 and "LANDED" in r["line"] for r in self.results().values()))

    def test_busy_too_long_is_75_not_red(self):
        land_batch.BUSY_WAIT = 0

        def gate(group, logdir, tag, lanes):
            self.calls.append((tag, len(group)))
            if len(self.calls) > 1:
                import time as _t; _t.sleep(0.01)
            raise land_batch.Busy("REFUSED  busy")
        land_batch.gate = gate
        self.assertEqual(self.run_main(), 75)
        self.assertTrue(all(t == "1" and n == 3 for t, n in self.calls))   # never split
        for r in self.results().values():
            self.assertEqual(r["code"], 75)
            self.assertIn("stayed busy", r["line"])
            self.assertNotIn("red", r["line"])

    def test_a_real_red_still_splits(self):
        def gate(group, logdir, tag, lanes):
            self.calls.append((tag, len(group)))
            if len(group) > 1:
                return False, "page-bytes failed (x)", [(m, m["sha"]) for m in group], [], "t" * 40, "h" * 40
            return True, "suites 1/0", [(m, m["sha"]) for m in group], [], "t" * 40, "h" * 40
        land_batch.gate = gate
        self.run_main()
        self.assertIn(("1a", 1), self.calls)


class GateBusy(unittest.TestCase):
    """land_batch.gate on a scratch repo whose web_suites.sh is refused like a busy guard (exit 75)"""

    def setUp(self):
        self.d = tempfile.mkdtemp(dir=TMP)
        self.hot = os.path.join(self.d, "hot")
        os.makedirs(self.hot)
        sh("git", "init", "-q", "-b", "hot/dev", cwd=self.hot)
        sh("git", "config", "user.email", "t@t", cwd=self.hot); sh("git", "config", "user.name", "t", cwd=self.hot)
        commit(self.hot, "Scripts/page_bytes.py", "", "stubs")
        commit(self.hot, "Scripts/trust_check.py", "", "stubs")
        commit(self.hot, "Scripts/web_suites.sh",
               "echo \"REFUSED  '$LUMINA_WEB_SUITES_NAME' is already running\"\n"
               "echo \"FAIL  web_suites:  / 3 passed · guard exit 75\"\nexit 75\n", "busy web_suites")
        base = sh("git", "rev-parse", "HEAD", cwd=self.hot)
        sh("git", "branch", "claude/one", base, cwd=self.hot)
        self.sha = commit(self.hot, "Tests/web/x.mjs", "x\n", "one") or sh("git", "rev-parse", "HEAD", cwd=self.hot)
        sh("git", "reset", "-q", "--hard", base, cwd=self.hot)
        self.saved = (land_batch.HOT, os.environ.get("LUMINA_GUARD_DIR"))
        land_batch.HOT = self.hot
        os.environ["LUMINA_GUARD_DIR"] = self.d

    def tearDown(self):
        land_batch.HOT = self.saved[0]
        if self.saved[1] is None:
            os.environ.pop("LUMINA_GUARD_DIR", None)
        else:
            os.environ["LUMINA_GUARD_DIR"] = self.saved[1]

    def test_exit_75_raises_busy_with_the_lane_name(self):
        with self.assertRaises(land_batch.Busy) as c:
            land_batch.gate([{"branch": "claude/one", "sha": self.sha}], self.d, "1", S)
        log = open(os.path.join(self.d, "batch-1-web-suites.log")).read()
        self.assertIn("'web-suites-land-stills' is already running", log)
        self.assertIn("guard exit 75", str(c.exception))

    def test_exit_75_with_tests_off_is_a_refusal(self):
        open(os.path.join(self.d, ".tests-off"), "w").close()
        ok, why, *_ = land_batch.gate([{"branch": "claude/one", "sha": self.sha}], self.d, "1", S)
        self.assertFalse(ok)
        self.assertIn("tests are off", why)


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
