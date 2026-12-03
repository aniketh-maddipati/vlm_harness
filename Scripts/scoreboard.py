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
    head = f"{'sha':<9}{'at':<12}{'min':>4}  {'suites':<8}{'smoke':<6}{'scrn':<6}{'prosim m/1k·keep':<30}{'plan':<6}{'p95 nx/100%':<12}{'open':<5} landed"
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
                   f"{opened:<5} {land.get('branch', '–')}{reg}")
    return "\n".join(out)


def main(argv):
    p = argparse.ArgumentParser(prog="scoreboard.py")
    p.add_argument("-n", type=int, default=10)
    p.add_argument("--json", action="store_true")
    o = p.parse_args(argv)
    rs = rows()[-o.n:]
    if o.json:
        for r in rs: print(json.dumps(r, ensure_ascii=False))
    elif not rs:
        print(f"no rows yet ({FILE})")
    else:
        print(table(rs))
        print("open now: " + " ".join(f"{a}={n}" for a, n in issue.counts().items()))


if __name__ == "__main__":
    main(sys.argv[1:])
