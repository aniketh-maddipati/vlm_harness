#!/usr/bin/env python3
"""Replay of hot/dev on 2026-12-04, 12:20 → 13:12, through verify's old rules and its new ones (Scripts/verify.py decide()).

  python3 Tests/loop/verify_replay.py [--more N]

The reds are what verify's runs recorded (~/LuminaEvidence/loop/verify/runs/<sha8>/result.json, again.log): ask-typed
was red under load with the wrap 22c94d98 in and with it out. --more N adds N runs after 13:12 with the same reds
(load stays high): the old rules revert once per run, forever.
Old rules: every new red after a rerun (a rerun that printed nothing counts as red) is blamed on the first red tip,
whatever it is, the loop's own reverts too; a guard line counted as a suite; a run cut short by its limit still blames.
"""
import os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "Scripts"))
os.environ.setdefault("LUMINA_LOOP_DIR", "/nonexistent-replay")    # nothing written
import verify  # noqa: E402

BASE_RED = {"ask-phrasing", "ask-release", "canvas-ops", "compound-view", "x1", "x2", "x3", "x4"}   # 70ca5920: 8 red
# what the runs saw, by the wrap's state (the ask-typed red does not depend on it)
WRAP_IN = {"fails": {"ask-phrasing", "ask-release", "ask-typed", "canvas-ops", "compound-view", "edit-hand", "plumbing-harness"},
           "again": {}, "cut": False}       # 7884872a 12:57: full run; its rerun was stopped after 8 s (printed nothing)
WRAP_OUT = {"fails": {"ask-phrasing", "ask-release", "ask-typed", "canvas-jobs", "canvas-ops", "compound-view", "edit-hand",
                      "parity", "'web-suites-verify'"},
            "again": {}, "cut": True}      # 6a39f07d 12:37: cut at 1200 s (74 pass), rerun refused ("no suite 'web-suites-verify'")
FIRST = {"fails": {"ask-phrasing", "ask-release", "ask-typed", "canvas-ops", "compound-view"},
         "again": {"ask-typed": "FAIL"}, "cut": False}   # a2b2fedb 12:20: ask-typed red twice; bisect → 22c94d98
# the wrap's files reach every ask suite and every suite importing Tests/web/lib.mjs (web_suites.sh --dry-run)
WRAP_SELECTS = None


def run(rules, more):
    # state: tips on hot/dev since the baseline, the wrap in or out, the baseline
    wrap_in, n_rev, n_undo, log = True, 0, 0, []
    base = {"sha": "70ca5920", "failed": sorted(BASE_RED), "verified": "70ca5920"}
    tips = [{"sha": "22c94d98", "base": "70ca5920", "branch": "claude/ask-integrate"},
            {"sha": "a2b2fedb", "base": "22c94d98", "branch": "claude/ask-integrate"}]
    seen = [FIRST] + [None] * (2 + more)
    k = 0
    for i, rec in enumerate(seen):
        rec = rec or (WRAP_IN if wrap_in else WRAP_OUT)
        if rules == "new" and i == 1:
            rec = dict(rec, cut=False)     # new rules: 30 min limit when loaded; assume it then finishes with these reds
        at = tips[-1]["sha"]
        fails = set(rec["fails"])
        if rules == "new":
            fails.discard("'web-suites-verify'")       # parse_results: a guard line is not a suite
            if rec["cut"]:
                log.append(f"{at}: unfinished, nothing blamed"); continue
        new = sorted(fails - set(base["failed"]))
        again = rec["again"]
        # The recorded reruns after 12:34 printed nothing (refused, then yielded): the old rules counted that as red.
        # The new rules re-queue a yielded rerun; here it is taken to fail again (ask-typed was red in every run that
        # day), the worst case for them.
        new = [s for s in new if again.get(s) != "PASS"]
        first = lambda s: tips[0]          # one tip, or the bisect's answer at 12:34 (22c94d98)
        if rules == "old":
            culprit = first(new[0]) if new else None
            if culprit:
                k += 1; n_rev += 1
                r = {"sha": f"R{k}", "base": at, "branch": "loop-revert"}
                log.append(f"{at}: new {','.join(new)} → REVERT {culprit['sha']} ({culprit['branch']}) in {r['sha']}")
                wrap_in = not wrap_in
                tips = [r]
                base = {"sha": r["sha"], "failed": sorted(fails - set(new)), "verified": at}
            else:
                log.append(f"{at}: green vs baseline"); tips = [tips[-1]]
            continue
        d = verify.decide(base, new, first, lambda t: WRAP_SELECTS)
        watch, moved = [], None
        for w in d["undo"]:
            k += 1; n_undo += 1; wrap_in = True
            moved = {"sha": f"U{k}", "base": at, "branch": "loop-undo"}
            log.append(f"{at}: {','.join(w['still'])} still red without {w['landing']} → UNDO its revert {w['revert']} in {moved['sha']}, pardoned")
        for c in d["culprits"].values():
            k += 1; n_rev += 1; wrap_in = False
            moved = {"sha": f"R{k}", "base": at, "branch": "loop-revert"}
            watch.append({"landing": c["tip"]["sha"], "revert": moved["sha"], "revert_base": at,
                          "branch": c["tip"]["branch"], "why": c["why"]})
            log.append(f"{at}: new {','.join(c['why'])} → REVERT {c['tip']['sha']} ({c['tip']['branch']}) in {moved['sha']}")
        if d["unblamed"]:
            log.append(f"{at}: not blamed: " + "; ".join(f"{s} ({why})" for s, why in sorted(d["unblamed"].items())))
        if not (d["undo"] or d["culprits"] or d["unblamed"]):
            log.append(f"{at}: green vs baseline")
        gone = {s for w in watch for s in w["why"]}
        tips = [moved] if moved else [tips[-1]]
        base = {"sha": tips[-1]["sha"], "failed": sorted(fails - gone), "verified": at, "watch": watch, "pardoned": d["pardoned"]}
    return n_rev, n_undo, log


if __name__ == "__main__":
    more = int(sys.argv[sys.argv.index("--more") + 1]) if "--more" in sys.argv else 0
    out = {}
    for rules in ("old", "new"):
        n_rev, n_undo, log = run(rules, more)
        out[rules] = (n_rev, n_undo)
        print(f"— {rules} rules: {n_rev} reverts, {n_undo} undos")
        for l in log:
            print("   " + l)
    print(f"reverts before {out['old'][0]} → after {out['new'][0]} (+{out['new'][1]} undo) over {3 + more} runs")
    sys.exit(0 if out["new"][0] <= 1 else 1)
