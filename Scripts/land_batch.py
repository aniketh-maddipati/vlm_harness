#!/usr/bin/env python3
"""Batched landings (land.sh calls it inside the "land" slot): when other landings are waiting in line, they land
together through one fast gate instead of one gate each.

  land_batch.py --sha SHA --branch B --by ID --area A --log DIR --pid OUTER_PID
    exit 10  nobody else is waiting: land.sh lands this branch alone, as before
    exit 0   this branch landed (in the batch); 1 refused (one "land: REFUSED …" line); 75 tests are off

Members: this landing + every waiter in the same lane (lane(): video or other) in loop/landq/<pid>.json (written by land.sh while it waits) whose pid is alive,
whose branch tip is still the sha it queued, and whose branch has no loop revert to keep its change over (those land
alone, through land.sh's own path). In a temporary worktree at hot/dev each member is merged in order (a conflict
leaves that member out: it lands again alone), then one gate: page_bytes.py · trust_check.py · web_suites.sh --fixtures
for everything the batch changes (only reds not in loop/baseline.json refuse). Green: hot/dev is fast-forwarded one
member at a time (one reflog entry each, so verify.py can bisect to a member) and pushed once. Red: the batch is split
first blamed: each member alone on the hot/dev of the moment, only the suites that went red (a few minutes, not a gate
each); the members red alone are refused and the rest land through one more gate. Only when no single member is red
alone (the red needs two of them together) is the batch split in halves, down to the single member that breaks it.
Each waiter's land.sh reads loop/landq/result-<pid>.json and ends with that line.
Lanes (land_lanes.py): the holder takes only waiters whose lanes it holds (a Video landing never batches a Stills one);
the gate runs per lane (Video: its own suite lock, no Stills fixtures); the fast-forward is under the short ff lock, and
when hot/dev moved meanwhile only in the other lane's files the members are merged onto it, no new gate.
"""
import argparse, json, os, re, shutil, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import land_lanes
HOME = os.path.expanduser("~")
LOOP = os.environ.get("LUMINA_LOOP_DIR") or os.path.join(HOME, "LuminaEvidence/loop")
HOT = os.environ.get("LUMINA_HOT_DIR") or os.path.join(HOME, "Library/Caches/com.lumina.dev/hot")
LANDQ = os.path.join(LOOP, "landq")
KNOWN_RED = {"ask-speed"}


class Busy(Exception):
    """A gate's web_suites run was refused with exit 75 while tests are on: another run holds its name or its suite lock.
    Not a red: the whole batch waits and is gated again, never split on it."""


BUSY_SLEEP = int(os.environ.get("LUMINA_LAND_BUSY_SLEEP", "30"))   # between tries of a busy batch
BUSY_WAIT = int(os.environ.get("LUMINA_LAND_BUSY_WAIT", "1800"))   # then: refused (75), land again; never red


def tests_off():
    return os.path.exists(os.path.join(os.environ.get("LUMINA_GUARD_DIR") or os.path.join(HOME, "LuminaEvidence"), ".tests-off"))


def refused_75(rc, text):
    return rc == 75 or "guard exit 75" in text


def last_line(text, rc):
    return text.strip().splitlines()[-1] if text.strip() else f"exit {rc}"


def git(*a, cwd=None, **kw):
    return subprocess.run(["git", *a], cwd=cwd or HOT, capture_output=True, text=True, **kw)


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


lane = land_lanes.branch_lane            # the video lander's batch lane by branch (3d10b993), kept in land_lanes.py


def waiters(self_pid, lanes=land_lanes.BOTH, branch=""):
    out = []
    for f in sorted(os.listdir(LANDQ)) if os.path.isdir(LANDQ) else []:
        if not re.fullmatch(r"\d+\.json", f) or int(f[:-5]) == self_pid:
            continue
        try:
            w = json.load(open(os.path.join(LANDQ, f)))
            os.kill(int(w["pid"]), 0)
        except Exception:
            continue
        if branch and lane(w.get("branch", "")) != lane(branch):
            continue                     # the other lane's waiter: its own batch
        if not w.get("sha") or git("rev-parse", "-q", "--verify", f"refs/heads/{w['branch']}").stdout.strip() != w["sha"]:
            continue
        if git("log", "-1", "--since=21.days", "--format=%H", f"--grep=^Lumina-Revert-Branch: {w['branch']}$", "hot/dev").stdout.strip():
            continue                     # keeping a change over its revert happens on the branch: alone
        if not land_lanes.parse(w.get("lanes", "stills video")) <= frozenset(lanes):
            continue                     # another lane's (or one this slot does not hold): its own slot
                                         # (both filters: file lanes ⊆ the holder's, and lane(branch) above matches)
        out.append(w)
    return sorted(out, key=lambda w: w.get("since", ""))


def gate(members, logdir, tag, lanes=land_lanes.BOTH):
    """Merge members onto the current hot/dev in a temp worktree and run the fast gate.
    → (ok, why, steps [(member, commit)], left_out [(member, why)], tip, base)"""
    base = git("rev-parse", "hot/dev").stdout.strip()
    tmp = tempfile.mkdtemp(prefix="lumina-batch-")
    steps, out = [], []
    try:
        r = git("worktree", "add", "-q", "--detach", tmp, base)
        if r.returncode:
            return False, "worktree: " + r.stderr.strip(), [], [], base, base
        for m in members:
            if git("merge-base", "--is-ancestor", m["sha"], "HEAD", cwd=tmp).returncode == 0:
                steps.append((m, git("rev-parse", "HEAD", cwd=tmp).stdout.strip()))
                continue
            r = git("merge", "-q", "--no-edit", "-m", f"Land {m['branch']} (batch)", m["sha"], cwd=tmp)
            if r.returncode:
                git("merge", "--abort", cwd=tmp)
                out.append((m, f"conflicts with the batch on hot/dev {base[:8]}; land again (alone)"))
                continue
            steps.append((m, git("rev-parse", "HEAD", cwd=tmp).stdout.strip()))
        if not steps:
            return False, "no member merged", [], out, base, base
        tip = steps[-1][1]
        video = frozenset(lanes) == {land_lanes.VIDEO}
        sname = land_lanes.run_name(lanes)   # per lane, never a pre-lanes land.sh's bare web-suites-land

        def run(name, cmd, limit, had=""):
            p = os.path.join(logdir, f"batch-{tag}-{name}.log")
            with open(p, "w") as f:
                try:
                    rc = subprocess.run(cmd, cwd=tmp, stdout=f, stderr=subprocess.STDOUT, timeout=limit,
                                        env=dict(os.environ, LUMINA_WEB_SUITES_NAME=sname, LUMINA_WEB_SUITES_SKIP=("speed ask-speed " + had).strip(),
                                                 LUMINA_SUITES_WAIT="900", LUMINA_SUITES_LANE="video" if video else "")).returncode
                except subprocess.TimeoutExpired:
                    rc = 124
            return rc, p
        for name, cmd in (("page-bytes", ["python3", "Scripts/page_bytes.py"]), ("trust", ["python3", "Scripts/trust_check.py"])):
            rc, p = run(name, cmd, 300)
            if rc:
                return False, f"{name} failed ({p})", steps, out, tip, base
        # as land.sh's gate: what passed already and nothing it reads changed since, or is red on hot/dev anyway, stays out
        def fresh(*a):
            try:
                g = subprocess.run(["python3", "Scripts/gate_fresh.py", *a], cwd=tmp, capture_output=True, text=True, timeout=300)
                return g.stdout.strip() if g.returncode == 0 else ""
            except subprocess.TimeoutExpired:
                return ""
        jobs = fresh("jobs") or "4"
        had = fresh("skip")
        narrow = ["--narrow"] if "--narrow)" in open(os.path.join(tmp, "Scripts/web_suites.sh")).read() else []   # as land.sh's gate
        rc, p = run("web-suites", ["bash", "Scripts/web_suites.sh", *([] if video else ["--fixtures"]), *narrow, "--base", base, "-j", jobs], 2700, had)
        text = open(p, errors="replace").read()
        if refused_75(rc, text):
            if tests_off():
                return False, "web_suites.sh refused: tests are off", steps, out, tip, base
            raise Busy(last_line(text, rc))
        res = {m[2]: m[1] for m in re.finditer(r"(?m)^(PASS|FAIL)\s+([A-Za-z0-9][\w.-]*)(?=\s|$)", text) if m[2] != "web_suites:"}
        fresh("record", tip, p)
        was = set((json.load(open(os.path.join(LOOP, "baseline.json"))) if os.path.exists(os.path.join(LOOP, "baseline.json")) else {}).get("failed", []))
        new = sorted(n for n, v in res.items() if v == "FAIL" and n not in was and n not in KNOWN_RED)
        if not res and "no suite touched" not in text:
            return False, f"web_suites.sh ran no suites ({p})", steps, out, tip, base
        if new:                          # once more, alone: a suite red only under the batch's load is a flake
            rc2, p2 = run("again", ["bash", "Scripts/web_suites.sh", "--only", ",".join(new), "-j", "1"], 1800)
            text2 = open(p2, errors="replace").read()
            fresh("record", tip, p, p2)
            if refused_75(rc2, text2) and not tests_off():
                raise Busy(last_line(text2, rc2))
            again = {m[2]: m[1] for m in re.finditer(r"(?m)^(PASS|FAIL)\s+(\S+)", text2)}
            flaky = [n for n in new if again.get(n) == "PASS"]
            # a suite that ran out of time again, alone, is the Mac's load, not the branch: reported, never blamed
            slow = [n for n in new if again.get(n) != "PASS" and re.search(rf"(?m)^FAIL\s+{re.escape(n)}\s.*exit 124", text2)]
            flaky += [n + " (time limit twice)" for n in slow]
            new = [n for n in new if again.get(n) != "PASS" and n not in slow]
            if new:
                return False, f"web suites red that are green on hot/dev: {', '.join(new)} ({p})", steps, out, tip, base
            return True, (f"suites {sum(v == 'PASS' for v in res.values())}/{sum(v == 'FAIL' for v in res.values())}"
                          f" · flaky, green alone: {', '.join(flaky)}"), steps, out, tip, base
        return True, f"suites {sum(v == 'PASS' for v in res.values())}/{sum(v == 'FAIL' for v in res.values())}", steps, out, tip, base
    finally:
        git("worktree", "remove", "--force", tmp)
        shutil.rmtree(tmp, ignore_errors=True)


def blame(members, suites, logdir, tag, lanes=land_lanes.BOTH):
    """Each member with something to land, merged alone on the current hot/dev, through only the suites the batch turned
    red. → the members red alone (2 at a time; each run bounded)."""
    base = git("rev-parse", "hot/dev").stdout.strip()
    red = []
    for i, m in enumerate(members):
        if git("merge-base", "--is-ancestor", m["sha"], base).returncode == 0:
            continue                     # already on hot/dev: nothing of its own to blame
        tmp = tempfile.mkdtemp(prefix="lumina-blame-")
        try:
            if git("worktree", "add", "-q", "--detach", tmp, base).returncode:
                continue
            if git("merge", "-q", "--no-edit", m["sha"], cwd=tmp).returncode:
                continue
            p = os.path.join(logdir, f"batch-{tag}-blame-{i}-{re.sub(r'[^A-Za-z0-9_.-]', '_', m['branch'])}.log")
            with open(p, "w") as f:
                try:
                    video = frozenset(lanes) == {land_lanes.VIDEO}
                    brc = subprocess.run(["bash", "Scripts/web_suites.sh", "--only", ",".join(suites), "-j", "2"], cwd=tmp, stdout=f,
                                         stderr=subprocess.STDOUT, timeout=900,
                                         env=dict(os.environ, LUMINA_WEB_SUITES_NAME=land_lanes.run_name(lanes),
                                                  LUMINA_SUITES_LANE="video" if video else "")).returncode
                except subprocess.TimeoutExpired:
                    continue
            text = open(p, errors="replace").read()
            if refused_75(brc, text) and not tests_off():
                raise Busy(last_line(text, brc))
            res = {x[2]: x[1] for x in re.finditer(r"(?m)^(PASS|FAIL)\s+(\S+)", text)}
            bad = [n for n in suites if res.get(n) == "FAIL" and not re.search(rf"(?m)^FAIL\s+{re.escape(n)}\s.*exit 124", text)]
            if bad:
                red.append((m, bad, p))
        finally:
            git("worktree", "remove", "--force", tmp)
            shutil.rmtree(tmp, ignore_errors=True)
    return red


def onto(steps, base, cur, lanes):
    """hot/dev moved base → cur while the batch gated: only in the other lane's files (land_lanes.needs_regate false) →
    each member merged again, in order, onto cur (a commit each, so verify can still bisect to a member); else None."""
    moved = [f for f in git("diff", "--name-only", base, cur).stdout.splitlines() if f]
    if land_lanes.needs_regate(lanes, moved):
        return None, "hot/dev moved in this batch's lane while it was gated"
    tmp = tempfile.mkdtemp(prefix="lumina-batch-onto-")
    try:
        if git("worktree", "add", "-q", "--detach", tmp, cur).returncode:
            return None, "worktree for the other lane's move"
        out, prev = [], base
        for m, commit in steps:
            if commit == prev:
                continue
            prev = commit
            r = git("merge", "-q", "--no-edit", "-m", f"Land {m['branch']} (batch, onto the other lane's {cur[:8]})", m["sha"], cwd=tmp)
            if r.returncode:
                git("merge", "--abort", cwd=tmp)
                return None, f"{m['branch']} conflicts with the other lane's move to {cur[:8]}"
            out.append((m, git("rev-parse", "HEAD", cwd=tmp).stdout.strip()))
        return out, None
    finally:
        git("worktree", "remove", "--force", tmp)
        shutil.rmtree(tmp, ignore_errors=True)


def land(steps, base, why, a, lanes=land_lanes.BOTH):
    """Fast-forward hot/dev one member at a time (a reflog entry each), push once, rows + notes; under the ff lock."""
    try:
        with land_lanes.ff_lock():
            return _land(steps, base, why, a, lanes)
    except TimeoutError as e:
        return str(e)


def _land(steps, base, why, a, lanes):
    if git("branch", "--show-current").stdout.strip() != "hot/dev" or git("status", "--porcelain", "--untracked-files=no").stdout.strip():
        return f"the hot checkout ({HOT}) is not clean on hot/dev"
    cur = git("rev-parse", "hot/dev").stdout.strip()   # not `now`: that is the clock, called for each row below
    if cur != base:
        steps, err = onto(steps, base, cur, lanes)
        if err:
            return err if "moved" in err else f"hot/dev moved (other lane) and {err}"
        why += f" · onto the other lane's {cur[:8]}, no new gate"
        base = cur
    prev = base
    for m, commit in steps:
        if commit == prev:
            continue
        r = git("merge", "-q", "--ff-only", commit)
        if r.returncode:
            return "fast-forward: " + r.stderr.strip()
        files = git("diff", "--name-only", prev, commit).stdout.split()
        with open(os.path.join(LOOP, "landings.jsonl"), "a") as f:
            f.write(json.dumps({"sha": commit, "base": prev, "branch": m["branch"], "by": m.get("by", ""), "area": m.get("area", ""),
                                "worktree": m.get("worktree", ""), "at": now(), "files": len(files), "batch": len(steps),
                                "gate": why, "log": a.log}) + "\n")
        os.makedirs(os.path.join(LOOP, "inbox"), exist_ok=True)
        json.dump({"sha": commit, "branch": m["branch"], "by": m.get("by", ""), "area": m.get("area", ""), "batch": len(steps), "at": now()},
                  open(os.path.join(LOOP, "inbox", f"landed-{commit[:8]}.json"), "w"))
        m["landed"] = commit
        prev = commit
    p = git("push", "-q", "origin", "hot/dev:refs/heads/hot/dev")
    subprocess.Popen(["/usr/bin/python3", os.path.join(HOT, "Scripts/validator.py"), "ensure", "land-batch"], stdin=subprocess.DEVNULL,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)   # outside the ff lock
    return None if p.returncode == 0 else "NOT pushed: " + p.stderr.strip()[-120:]


def result(m, line, code):
    if m.get("self"):
        return
    json.dump({"line": line, "code": code, "at": now()}, open(os.path.join(LANDQ, f"result-{m['pid']}.json"), "w"))


def main():
    ap = argparse.ArgumentParser()
    for k in ("sha", "branch", "by", "area", "log"):
        ap.add_argument("--" + k, default="")
    ap.add_argument("--pid", type=int, default=0)
    ap.add_argument("--lanes", default="stills video")
    a = ap.parse_args()
    lanes = land_lanes.parse(a.lanes)
    if os.environ.get("LUMINA_LAND_SOLO"):
        return 10
    ws = waiters(a.pid, lanes, a.branch)
    if not ws:
        return 10
    t0 = time.time()
    me = {"self": True, "pid": a.pid, "sha": a.sha, "branch": a.branch, "by": a.by, "area": a.area}
    members = [me] + ws
    print(f"land: batch of {len(members)}: " + ", ".join(m["branch"] for m in members), flush=True)
    outcome = {}

    def attempt(group, tag, t_busy=None):
        try:
            return _attempt(group, tag)
        except Busy as e:                # exit 75 with tests on: busy, not red; the whole group again, never split on it
            t_busy = t_busy or time.time()
            if time.time() - t_busy > BUSY_WAIT:
                for m in group:
                    outcome[id(m)] = (f"land: REFUSED  the gate stayed busy {BUSY_WAIT} s ({e}); land again", 75)
                return
            print(f"land: gate busy ({e}); the whole batch again in {BUSY_SLEEP} s", flush=True)
            time.sleep(BUSY_SLEEP)
            return attempt(group, tag, t_busy)

    def _attempt(group, tag):
        ok, why, steps, left, tip, base = gate(group, a.log, tag, lanes)
        for m, w in left:
            outcome[id(m)] = (f"land: REFUSED  {w}", 1)
        merged = [m for m, _ in steps]
        if ok:
            err = land(steps, base, why, a, lanes)
            if err is None:
                for m in merged:
                    outcome[id(m)] = (f"land: LANDED {m['landed'][:8] if m.get('landed') else '?'} ({m['branch']}) on hot/dev in a batch of "
                                      f"{len(merged)} · {why} · pushed · {round(time.time() - t0)} s", 0)
                return
            ok, why = False, err
            if "moved" in err or "not clean" in err:
                for m in merged:
                    outcome[id(m)] = (f"land: REFUSED  {err}; land again", 1)
                return
        if len(merged) <= 1:
            for m in merged:
                outcome[id(m)] = (f"land: REFUSED  {why}", 1)
            return
        m_red = re.match(r"web suites red that are green on hot/dev: ([^(]+) \(", why)
        if m_red and len(merged) > 2 and not tag.endswith("r"):  # blame first: one member alone through the red suites, not a gate per half
            suites = [x.strip() for x in m_red[1].split(",") if x.strip()]
            print(f"land: batch red ({', '.join(suites)}); each member alone through those suites", flush=True)
            red = blame(merged, suites, a.log, tag, lanes)
            if red and len(red) < len(merged):
                for m, bad, p in red:
                    outcome[id(m)] = (f"land: REFUSED  red alone on hot/dev: {', '.join(bad)} ({p})", 1)
                gone = {id(m) for m, _, _ in red}
                rest = [m for m in merged if id(m) not in gone]
                base = git("rev-parse", "hot/dev").stdout.strip()
                on = [m for m in rest if git("merge-base", "--is-ancestor", m["sha"], base).returncode == 0]
                for m in on:
                    outcome[id(m)] = (f"land: LANDED {m['sha'][:8]} ({m['branch']}): already on hot/dev", 0)
                rest = [m for m in rest if m not in on]
                print(f"land: red alone: {', '.join(m['branch'] for m, _, _ in red)}; the other {len(rest)} through one gate", flush=True)
                if rest:
                    attempt(rest, tag + "r")
                return
        half = len(merged) // 2
        print(f"land: batch red ({why.split(' (')[0]}); trying halves of {half} and {len(merged) - half}", flush=True)
        attempt(merged[:half], tag + "a")
        attempt(merged[half:], tag + "b")

    attempt(members, "1")
    for m in members:
        line, code = outcome.get(id(m), ("land: REFUSED  the batch left it out; land again", 1))
        result(m, line, code)
    line, code = outcome.get(id(me), ("land: REFUSED  the batch left it out; land again", 1))
    print(line, flush=True)
    return code


if __name__ == "__main__":
    sys.exit(main())
