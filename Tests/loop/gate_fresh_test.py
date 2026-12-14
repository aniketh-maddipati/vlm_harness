#!/usr/bin/env python3
"""What a landing's gate leaves out (Scripts/gate_fresh.py), no suites run: python3 Tests/loop/gate_fresh_test.py"""
import atexit, json, os, shutil, subprocess, sys, tempfile, time, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TMP = tempfile.mkdtemp(prefix="gate-fresh-")
atexit.register(shutil.rmtree, TMP, True)
os.environ["LUMINA_LOOP_DIR"] = os.path.join(TMP, "loop")          # never the real loop folder
sys.path.insert(0, os.path.join(ROOT, "Scripts"))
import gate_fresh as G  # noqa: E402
import verify  # noqa: E402

A, B, C = "a" * 40, "b" * 40, "c" * 40
NOW = 1_000_000_000


class Rules(unittest.TestCase):
    def test_a_pass_holds_only_while_nothing_it_reads_changed(self):
        have = {"grid-zoom": [(A, NOW)], "ask-line": [(A, NOW)]}
        self.assertEqual(G.reusable(have, lambda s: {"ask-line"}, NOW), {"grid-zoom": A})

    def test_a_map_that_cannot_say_runs_everything(self):
        self.assertEqual(G.reusable({"grid-zoom": [(A, NOW)]}, lambda s: None, NOW), {})

    def test_an_old_pass_runs_again(self):
        self.assertEqual(G.reusable({"grid-zoom": [(A, NOW - verify.FRESH_MAX - 1)]}, lambda s: set(), NOW), {})

    def test_an_older_commit_still_answers_when_the_newest_changed_the_suite(self):
        have = {"grid-zoom": [(B, NOW), (A, NOW - 60)]}              # B is another branch's commit
        self.assertEqual(G.reusable(have, lambda s: {"grid-zoom"} if s == B else set(), NOW), {"grid-zoom": A})

    def test_only_so_many_commits_are_compared(self):
        seen = []
        G.reusable({f"s{i}": [(f"{i:040d}", NOW - i)] for i in range(20)}, lambda s: seen.append(s) or None, NOW)
        self.assertEqual(len(seen), G.COMMITS)

    def test_branches_taking_turns_keep_each_others_passes(self):
        st = G.after({}, {"grid-zoom": "PASS"}, A, NOW)
        st = G.after(st, {"grid-zoom": "PASS"}, B, NOW + 1)
        self.assertEqual([p["sha"] for p in st["grid-zoom"]], [B, A])

    def test_a_red_takes_back_the_pass_at_its_commit_only(self):
        st = G.after(G.after({}, {"x": "PASS"}, A, NOW), {"x": "PASS"}, B, NOW)
        self.assertEqual([p["sha"] for p in G.after(st, {"x": "FAIL"}, B, NOW)["x"]], [A])

    def test_verify_passes_count_too(self):
        self.assertEqual(G.passes({"x": [{"sha": A, "at": 5}]}, {"x": {"sha": B, "at": 9}, "y": {"sha": C, "at": 1}}),
                         {"x": [(B, 9.0), (A, 5.0)], "y": [(C, 1.0)]})

    def test_a_gate_that_was_stopped_still_proved_what_it_ran(self):
        land = os.path.join(TMP, "land")
        for name, age in (("stopped", 300), ("running", 5)):
            d = os.path.join(land, name); os.makedirs(d)
            open(os.path.join(d, "sha"), "w").write((A if name == "stopped" else B) + "\n")
            p = os.path.join(d, "web_suites.log")
            open(p, "w").write("PASS  grid-zoom   9s  ok 3\nFAIL  inputs 3s ok 1 FAIL 1\n")
            os.utime(p, (NOW - age, NOW - age))
        st = G.harvest({}, land, NOW)
        self.assertEqual({n: [x["sha"] for x in l] for n, l in st.items()}, {"grid-zoom": [A]})

    def test_jobs(self):
        self.assertEqual([G.jobs(3, 60), G.jobs(3, 25), G.jobs(9, 60), G.jobs(3, 10), G.jobs(3, None)], [6, 4, 4, 2, 6])


class Here(unittest.TestCase):
    """The commands, in a scratch checkout of this repo at HEAD."""
    @classmethod
    def setUpClass(cls):
        cls.tree = os.path.join(TMP, "tree")
        subprocess.run(["git", "clone", "-q", "--shared", ROOT, cls.tree], check=True)
        shutil.copy(os.path.join(ROOT, "Scripts/gate_fresh.py"), os.path.join(cls.tree, "Scripts/gate_fresh.py"))
        cls.git("add", "-A"); cls.git("commit", "-qm", "gate", "--allow-empty")
        cls.sha = cls.git("rev-parse", "HEAD")
        log = os.path.join(TMP, "web_suites.log")
        with open(log, "w") as f:
            f.write("PASS  grid-zoom   9s  ok 3\nPASS  skim-playback-browser 8s ok 2\nPASS  lumina-core-v4.test 1s ok 9\n"
                    "PASS  ask-line 4s ok 2\nFAIL  web_suites: 4 / 5 passed\n")
        cls.gate("record", cls.sha, log)
        json.dump({"sha": A, "failed": ["ask-line"]}, open(os.path.join(TMP, "loop", "baseline.json"), "w"))

    @classmethod
    def git(cls, *a):
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=cls.tree, check=True,
                              capture_output=True, text=True).stdout.strip()

    @classmethod
    def gate(cls, *a):
        r = subprocess.run([sys.executable, "Scripts/gate_fresh.py", *a], cwd=cls.tree, capture_output=True, text=True)
        assert r.returncode == 0, r.stderr
        return set(r.stdout.split())

    def test_1_same_commit(self):          # the fixture always runs, the known red is left to verify.py
        self.assertEqual(self.gate("skip"), {"grid-zoom", "skim-playback-browser", "ask-line"})

    def test_2_a_canvas_change_runs_the_canvas_suite_again(self):
        with open(os.path.join(self.tree, "design/handoff/lumina-cull/lumina-canvas.js"), "a") as f:
            f.write("\n// touched\n")
        self.assertEqual(self.gate("skip"), {"ask-line"})            # uncommitted: nothing is reused
        self.git("commit", "-qam", "canvas")
        self.assertEqual(self.gate("skip"), {"skim-playback-browser", "ask-line"})


if __name__ == "__main__":
    unittest.main()
