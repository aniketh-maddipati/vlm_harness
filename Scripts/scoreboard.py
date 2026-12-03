#!/usr/bin/env python3
"""The loop's scoreboard: ~/LuminaEvidence/loop/scoreboard.jsonl, one row per hot/dev sha the validator ran.

  scoreboard.py [-n N]          the last N rows (default 10) as a short table
  scoreboard.py --json [-n N]   the rows themselves

A row (written by Scripts/validator.py):
  sha, at, minutes, landed {branch, by, area}, suites {pass, fail, failed[], nongating{}},
  smoke / screens ("PASS" | "FAIL" | "SKIP"), prosim {persona: {min_per_1000, keep_agreement}},
  planner {runner, program}, speed {next_photo_p95_ms, zoom100_p95_ms}, open {area: n}, issues[] (regressions filed)

A row worse than the previous one by more than TOLERANCE files an issue tagged `regression`, owned by the
branch (and session) that landed it. LUMINA_LOOP_DIR moves the folder (dry runs).
"""
import argparse, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import issue

FILE = os.path.join(issue.LOOP, "scoreboard.jsonl")

# What counts as worse. Absolute AND relative where noise would otherwise file issues.
TOLERANCE = {
    "suites_fail": 0,             # any more failing gating suites
    "prosim_min_per_1000": 0.10,  # +10 % minutes per 1,000 photos
    "prosim_keep_agreement": 0.02,  # −2 points of keep agreement (0..1)
    "planner_program": 2.0,       # −2 points of held-out program accuracy (%)
    "speed_p95_rel": 0.20,        # +20 % p95 …
    "speed_p95_abs_ms": 5.0,      # … and at least +5 ms
}
SPEED_KEYS = {"next_photo_p95_ms": "next photo", "zoom100_p95_ms": "100 %"}

# The owner's Debug goals (2026-12-03), checked on every row: green / red / "–" (no number yet).
# Where a number comes from: phrases.json (Tools/loop/metrics/phrases.sh: first_result_p95_ms, pro_ok, pro_n),
# prosim.json personas, speed.json (*_5k keys when the run is at 5,000 photos, else the plain ones),
# the planner's held-out eval (program, unsafe).
def _g(row, *path):
    v = row
    for k in path:
        v = v.get(k) if isinstance(v, dict) else None
    return v


def _speed(row, key):
    sp = row.get("speed") or {}
    return sp.get(key + "_5k", sp.get(key))


TARGETS = [
    ("ask ⏎→result ms", lambda r: _g(r, "phrases", "first_result_p95_ms"), "<=", 150),
    ("pro phrases /20", lambda r: _g(r, "phrases", "pro_ok"), ">=", 18),
    ("wedding min/1k", lambda r: _g(r, "prosim", "wedding", "min_per_1000"), "<=", 15),
    ("travel min/1k", lambda r: _g(r, "prosim", "travel", "min_per_1000"), "<=", 20),
    ("prosim recall", lambda r: min([p.get("recall") for p in (r.get("prosim") or {}).values() if p.get("recall") is not None] or [None]) if r.get("prosim") else None, ">=", 0.90),
    ("next p95 ms (5k)", lambda r: _speed(r, "next_photo_p95_ms"), "<=", 50),
    ("Z→100% p95 ms", lambda r: _speed(r, "zoom100_p95_ms"), "<=", 150),
    ("planner program %", lambda r: _g(r, "planner", "program"), ">=", 65),
    ("planner unsafe", lambda r: _g(r, "planner", "unsafe"), "<=", 3),
    ("web MB at 5k", lambda r: _speed(r, "web_memory_mb") or _g(r, "memory", "web_mb_5k"), "<=", 1536),
]


def targets(row):
    """[(label, value, target, op, met: True/False/None)]"""
    out = []
    for label, get, op, want in TARGETS:
        try: v = get(row)
        except Exception: v = None
        met = None if v is None else (v <= want if op == "<=" else v >= want)
        out.append((label, v, want, op, met))
    return out


def targets_cell(row):
    t = targets(row)
    known = [x for x in t if x[4] is not None]
    return f"{sum(1 for x in known if x[4])}/{len(known)}" + (f"+{len(t) - len(known)}?" if len(t) > len(known) else "")


def rows():
    if not os.path.exists(FILE):
        return []
    return [json.loads(l) for l in open(FILE) if l.strip()]


def regressions(prev, row):
    """[(area, title, steps)] for each way `row` is worse than `prev`."""
    out = []
    if not prev:
        return out
    land = row.get("landed") or {}
    area = land.get("area") if land.get("area") in issue.AREAS else "native"
    for k in ("smoke", "screens"):
        if prev.get(k) == "PASS" and row.get(k) == "FAIL":
            out.append((area, f"probe {k} PASS → FAIL at {row['sha'][:8]}", f"bash Scripts/probe.sh {k} (evidence in the run folder)"))
    ps, rs = prev.get("suites") or {}, row.get("suites") or {}
    if "fail" in ps and "fail" in rs and rs["fail"] - ps["fail"] > TOLERANCE["suites_fail"]:
        new = sorted(set(rs.get("failed", [])) - set(ps.get("failed", [])))
        out.append((area, f"web suites {ps['fail']} → {rs['fail']} failing at {row['sha'][:8]}: {', '.join(new) or '?'}",
                    "bash Scripts/web_suites.sh --only " + ",".join(new)))
    pp, rp = prev.get("prosim") or {}, row.get("prosim") or {}
    for persona in sorted(set(pp) & set(rp)):
        a, b = pp[persona], rp[persona]
        # More asks working can add minutes (the person looks at what they show): not a regression then.
        more_asks = (b.get("asks_working") or 0) > (a.get("asks_working") or 0)
        if a.get("min_per_1000") and b.get("min_per_1000") and not more_asks and \
                b["min_per_1000"] > a["min_per_1000"] * (1 + TOLERANCE["prosim_min_per_1000"]):
            out.append(("speed", f"prosim {persona}: {a['min_per_1000']:.1f} → {b['min_per_1000']:.1f} min per 1,000 at {row['sha'][:8]}", "Tools/loop/metrics/prosim.sh"))
        if a.get("keep_agreement") is not None and b.get("keep_agreement") is not None and \
                a["keep_agreement"] - b["keep_agreement"] > TOLERANCE["prosim_keep_agreement"]:
            out.append((area, f"prosim {persona}: keep agreement {a['keep_agreement']:.2f} → {b['keep_agreement']:.2f} at {row['sha'][:8]}", "Tools/loop/metrics/prosim.sh"))
    pl, rl = prev.get("planner") or {}, row.get("planner") or {}
    if pl.get("program") is not None and rl.get("program") is not None and pl.get("runner") == rl.get("runner") and \
            pl["program"] - rl["program"] > TOLERANCE["planner_program"]:
        out.append(("ask-line", f"planner held-out program {pl['program']} → {rl['program']} % ({rl['runner']}) at {row['sha'][:8]}", "Tools/askplan/eval.mjs"))
    sp, sr = prev.get("speed") or {}, row.get("speed") or {}
    for k, label in SPEED_KEYS.items():
        a, b = sp.get(k), sr.get(k)
        if a and b and b - a > TOLERANCE["speed_p95_abs_ms"] and b > a * (1 + TOLERANCE["speed_p95_rel"]):
            out.append(("speed", f"speed p95 {label} {a:.0f} → {b:.0f} ms at {row['sha'][:8]}", "Tools/loop/metrics/speed.sh"))
    return out


def append(row, evidence=""):
    """Appends `row`, files regression issues against the previous row; returns the issue ids."""
    prev = rows()[-1] if rows() else None
    land = row.get("landed") or {}
    ids = []
    for area, title, steps in regressions(prev, row):
        owner = land.get("by") or land.get("branch") or ""
        i = issue.add(area, title, steps=steps, evidence=evidence, found_by="validator", owner=owner,
                      tags=["regression"], note=f"landed from {land.get('branch', '?')}")
        ids.append(i["id"])
    row["issues"] = ids
    os.makedirs(issue.LOOP, exist_ok=True)
    with open(FILE, "a") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")
    return ids


def cell_prosim(p):
    if not p:
        return "–"
    return " ".join(f"{k[:4]} {v.get('min_per_1000', 0):.0f}m/{(v.get('keep_agreement') or 0) * 100:.0f}%" for k, v in sorted(p.items()))


def table(rs):
    head = f"{'sha':<9}{'at':<12}{'min':>4}  {'suites':<8}{'smoke':<6}{'scrn':<6}{'prosim m/1k·keep':<30}{'plan':<6}{'p95 nx/100%':<12}{'goals':<8}{'open':<5} landed"
    out = [head]
    for r in rs:
        s = r.get("suites") or {}
        suites = f"{s['pass']}/{s['fail']}" if "pass" in s else "–"
        pl = r.get("planner") or {}
        plan = f"{pl['program']:.0f}%" if pl.get("program") is not None else "–"
        sp = r.get("speed") or {}
        speed = "/".join(f"{sp[k]:.0f}" if sp.get(k) is not None else "–" for k in SPEED_KEYS) if sp else "–"
        opened = sum((r.get("open") or {}).values())
        land = r.get("landed") or {}
        reg = f"  ⚠ {','.join(r['issues'])}" if r.get("issues") else ""
        out.append(f"{r['sha'][:8]:<9}{r.get('at', '')[5:16].replace('T', ' '):<12}{r.get('minutes', 0):>4.0f}  {suites:<8}"
                   f"{r.get('smoke', '–'):<6}{r.get('screens', '–'):<6}{cell_prosim(r.get('prosim')):<30}{plan:<6}{speed:<12}"
                   f"{targets_cell(r):<8}{opened:<5} {land.get('branch', '–')}{reg}")
    return "\n".join(out)


def main(argv):
    p = argparse.ArgumentParser(prog="scoreboard.py")
    p.add_argument("-n", type=int, default=10)
    p.add_argument("--json", action="store_true")
    p.add_argument("--targets", action="store_true", help="the last row against the owner's goals")
    o = p.parse_args(argv)
    rs = rows()[-o.n:]
    if o.json:
        for r in rs: print(json.dumps(r, ensure_ascii=False))
    elif not rs:
        print(f"no rows yet ({FILE})")
    elif o.targets:
        r = rs[-1]
        print(f"goals at {r['sha'][:8]} ({r.get('at', '')}):")
        for label, v, want, op, met in targets(r):
            mark = "–" if met is None else ("✓" if met else "✗")
            val = "no number yet" if v is None else (f"{v:.2f}" if isinstance(v, float) and v < 1 else f"{v:.0f}" if isinstance(v, (int, float)) else str(v))
            print(f"  {mark} {label:<18} {val:>14}   target {op} {want}")
    else:
        print(table(rs))
        print("open now: " + " ".join(f"{a}={n}" for a, n in issue.counts().items()))


if __name__ == "__main__":
    main(sys.argv[1:])
