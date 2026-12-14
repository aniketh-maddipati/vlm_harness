#!/usr/bin/env python3
"""What a landing's gate need not run again, and how many browsers it may open (land.sh, land_batch.py).

  gate_fresh.py skip [--base SHA]   run in the checkout that lands, committed: the suites to leave out, space separated, and one
                                    line on stderr saying why
  gate_fresh.py record SHA LOG…     keep the passes a gate's web_suites logs proved at commit SHA (green or refused)
  gate_fresh.py jobs                suites at once: 6 on a quiet Mac (load under 6, 35 % memory free), 2 when memory is short, else 4

A pass carries to this commit when no file that differs between the two reaches its suite (verify.py's reach: the same map the
gate picks suites with) and it is under verify.FRESH_MAX old. Passes come from earlier gates (loop/gate/passed.json, the last
KEEP commits per suite, so branches taking turns don't wipe each other's) and from verify (loop/verify/fresh.json).
A suite red on hot/dev's last verified tip (loop/baseline.json) is left out too: it can refuse nothing, and verify.py runs it
after the landing. On any doubt (a commit git lost, a map that can't say, uncommitted files) a suite runs, and the design
fixtures always do: seconds of node, and the map doesn't name everything they read. Tests: Tests/loop/gate_fresh_test.py."""
import glob, json, os, re, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify  # noqa: E402

STORE = os.path.join(verify.LOOP, "gate", "passed.json")     # {suite: [{sha, at}, …newest first]}
KEEP, COMMITS = 4, 8                                          # passes kept per suite; commits compared at most


def passes(store, fresh):
    """Both stores as one: {suite: [(sha, at), …newest first]} (pure)."""
    out = {}
    for n, l in store.items():
        out.setdefault(n, []).extend((p["sha"], float(p["at"])) for p in l)
    for n, p in fresh.items():
        if p.get("sha"):
            out.setdefault(n, []).append((p["sha"], float(p.get("at") or 0)))
    return {n: sorted(l, key=lambda p: -p[1]) for n, l in out.items()}


def reusable(have, reach_from, t, commits=COMMITS):
    """{suite: commit it passed at} for the passes that hold here (pure). Newest commits first, `commits` of them at most."""
    young = {n: [p for p in l if t - p[1] <= verify.FRESH_MAX] for n, l in have.items()}
    at = {}
    for l in young.values():
        for sha, a in l:
            at[sha] = max(a, at.get(sha, 0))
    out = {}
    for sha in sorted(at, key=lambda s: -at[s])[:commits]:
        left = [n for n, l in young.items() if n not in out and any(p[0] == sha for p in l)]
        if not left:
            continue
        r = reach_from(sha)
        if r is not None:
            out.update({n: sha for n in left if n not in r})
    return out


def after(store, res, sha, t):
    """The store after a gate's results (pure): a PASS goes first; a FAIL at this commit takes back a pass there."""
    out = {n: list(l) for n, l in store.items()}
    for n, v in res.items():
        l = [p for p in out.get(n, []) if p["sha"] != sha]
        out[n] = ([{"sha": sha, "at": t}] if v == "PASS" else []) + l
        out[n] = out[n][:KEEP]
    return {n: l for n, l in out.items() if l}


def jobs(load, free):
    if free is not None and free < 20:
        return 2
    return 6 if load < 6 and (free is None or free >= 35) else 4


def kinds(listing):
    """web_suites.sh --list → {suite: kind} (pure)."""
    return {l.split()[0]: l.split()[1] for l in listing.splitlines() if len(l.split()) == 2}


def harvest(store, land, t):
    """The store with the passes of gates that were stopped before they could record (loop/land/<run>/sha still there and
    its web_suites.log quiet for a minute: a running gate is left alone)."""
    for p in sorted(glob.glob(os.path.join(land, "*", "sha"))):
        log = os.path.join(os.path.dirname(p), "web_suites.log")
        try:
            at = os.path.getmtime(log)
            if not 60 < t - at <= verify.FRESH_MAX:
                continue
            store = after(store, verify.parse_results(open(log, errors="replace").read())[0], open(p).read().strip(), at)
        except OSError:
            continue
    return store


def cmd_skip():
    here = os.getcwd()
    store = harvest(verify.read(STORE) or {}, os.path.join(verify.LOOP, "land"), time.time())
    kind = kinds(subprocess.run(["bash", "Scripts/web_suites.sh", "--list"], cwd=here, capture_output=True, text=True).stdout)
    red = [n for n in ((verify.read(os.path.join(verify.LOOP, "baseline.json")) or {}).get("failed") or [])]
    dirty = subprocess.run(["git", "status", "--porcelain"], cwd=here, capture_output=True, text=True).stdout.strip()
    had = {} if dirty else reusable(passes(store, verify.read(verify.FRESH) or {}),
                                    lambda s: verify.reach(s, "HEAD", cwd=here), time.time())
    had = {n: s for n, s in had.items() if n not in red and kind.get(n) in ("page", "unit")}
    print(" ".join(sorted(set(red) | set(had))))
    print(f"gate: {len(had)} suites passed already and nothing they read changed since; {len(red)} known red on hot/dev left to verify.py"
          + (": " + ", ".join(red) if red else ""), file=sys.stderr)
    return 0


def cmd_record(sha, logs):
    res = {}
    for p in logs:
        if os.path.exists(p):
            res.update(verify.parse_results(open(p, errors="replace").read())[0])   # a suite's second run, alone, is its answer
    if res:
        verify.write(STORE, after(verify.read(STORE) or {}, res, sha, time.time()))
    return 0


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["skip"]:
        sys.exit(cmd_skip())
    if a[:1] == ["record"] and len(a) > 2:
        sys.exit(cmd_record(a[1], a[2:]))
    if a == ["jobs"]:
        m = re.search(r"free percentage: (\d+)%", subprocess.run(["memory_pressure", "-Q"], capture_output=True, text=True).stdout)
        print(jobs(os.getloadavg()[0], int(m[1]) if m else None))
        sys.exit(0)
    print(__doc__, file=sys.stderr)
    sys.exit(2)
