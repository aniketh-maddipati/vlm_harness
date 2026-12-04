#!/usr/bin/env python3
"""Verify after landing: every hot/dev tip gets the full headless checks right after land.sh pushed it, and a
landing that turned a suite red is reverted on hot/dev at once (owner, 2026-12-03: land first, verify after).

  verify.py kick [SHA]     queue SHA (default hot/dev; a newer one replaces a queued one) and start the dispatcher
                           (validator.py kick calls this: the same launchd agent, WatchPaths on hot/dev)
  verify.py dispatch       one at a time (flock): each queued sha in one guarded run IN THE LAND SLOT (test_guard --name
                           land, no screen): landings wait while a batch is verified, so one batch's verify ends before
                           the next batch starts; then XCTest outside the slot (test_guard --name verify)
  verify.py run            (inside the land slot) verify the queued sha: web suites, bisect, revert
  verify.py xct            (inside the verify guard) the XCTest classes the range picks; a red one is reverted in the slot
  verify.py status         queue, last result, baseline

A run, in ~/Library/Caches/com.lumina.dev/verify (a detached worktree; the hot checkout is never tested in):
  1. web_suites.sh --all --limit 1200 under its own name (web-suites-verify), holding the land slot (owner, 2026-12-03:
     verify must finish; it ran alongside landings at nice 10 and hit its limit, so nothing was verified from 11:40 on).
     A waiting land.sh lets a queued verify take the slot first (up to 60 s). After the slot: the XCTest classes
     ci_changes.py picks for the files changed since the last verified tip (loop/baseline.json)
  2. a suite red here and not in the baseline is run once more (a flake passes and is only reported); a suite still
     red is bisected over the hot/dev tips since the baseline (hot/dev's reflog: every landing, by land.sh or not) to
     the first landing where it fails; red XCTest goes to the one landing in the range that changed Swift
  3. each culprit landing is reverted on hot/dev, newest first, inside the "land" slot so no landing interleaves: the
     reverse of its diff (its base → its sha) applied to the tip, one commit with trailers Lumina-Reverts /
     Lumina-Revert-Branch, fast-forward, push. land.sh re-applies it on that branch's next landing.
     Each revert files an issue (tag revert) to the lander and drops loop/inbox/reverted-<sha8>.json for live-loop.
  4. baseline.json := what is red now, minus what was reverted (a baseline verify.py did not write, without
     "verified", is only re-measured: the first run seeds it and reverts nothing) (a red nobody could revert is kept, with an issue,
     so the gate does not refuse every landing for it)
Out: loop/verify/runs/<sha8>/ (logs, result.json) · loop/inbox/verify-<sha8>.json · loop/validator.log ("verify: …").
~/LuminaEvidence/.tests-off stops it (kick queues nothing, the guard refuses). LUMINA_LOOP_DIR moves the loop folder.
"""
import json, os, re, signal, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import issue
from validator import (HOME, LOOP, OFF, HOT, INBOX, git, repo, read, write, try_lock, now, log, guard_script, wait_memory,
                       live_waiters)

VER = os.environ.get("LUMINA_VERIFY_DIR") or os.path.join(HOME, "Library/Caches/com.lumina.dev/verify")
Q = os.path.join(LOOP, "verify")
PENDING, RUNNING, LAST = (os.path.join(Q, n) for n in ("pending.json", "running.json", "last.json"))
RUNS = os.path.join(Q, "runs")
BASELINE = os.path.join(LOOP, "baseline.json")
LIMIT = int(os.environ.get("LUMINA_VERIFY_LIMIT", "1680"))      # the land slot held: suites 20 min + reruns, bisect, revert
                                                                 # (under land.sh's 30 min per-holder wait)
XLIMIT = 3600                                                    # XCTest, outside the slot (2700 s ran out at 28b4ed2b)
XPENDING = os.path.join(Q, "xct-pending.json")
SLOT_WAIT = 3600                                                 # a verify waits this long for the land slot
KNOWN_RED = {"ask-speed"}            # timing-sensitive, reported, never reverted
SUITES_LIMIT, ONE_LIMIT, XCT_LIMIT = 1260, 600, 3300            # web_suites.sh itself gets --limit 1200
# Timing suites stay out of the slot (as out of the land gate): speed alone took 537 s of 28b4ed2b's run, which then
# reached its limit at 131 / 132. Their numbers are the validator's (Tools/loop/metrics/speed.sh) on every hot/dev move.
SLOT_SKIP = "speed ask-speed"
YIELDED = 98                                                     # the run gave the land slot to a landing
PUSH = os.environ.get("LUMINA_VERIFY_PUSH", "1") == "1"


def say(text):
    log("verify: " + text)


# ——— queue

def kick(sha=None, spawn=True):
    if os.path.exists(OFF):
        return 0
    sha = sha or git("rev-parse", "hot/dev").stdout.strip()
    if not sha or sha in ((read(LAST) or {}).get("sha"), (read(RUNNING) or {}).get("sha")):
        return 0
    write(PENDING, {"sha": sha, "queued": now()})
    say(f"queued {sha[:8]}")
    if spawn:
        fd = try_lock(".verify.lock")
        if fd is not None:
            os.close(fd)
            out = open(os.path.join(LOOP, "validator.log"), "a")
            subprocess.Popen(["/usr/bin/python3", os.path.abspath(__file__), "dispatch"], stdout=out, stderr=out,
                             stdin=subprocess.DEVNULL, start_new_session=True, cwd=LOOP)
    return 0


def slot_busy():
    """The land slot's holder (a "land" guard running), or None."""
    runs = os.path.join(os.environ.get("LUMINA_GUARD_DIR") or os.path.join(HOME, "LuminaEvidence"), ".runs")
    for f in os.listdir(runs) if os.path.isdir(runs) else []:
        try:
            r = json.load(open(os.path.join(runs, f)))
            os.kill(int(r["guard"]), 0)
            if r.get("name") == "land":
                return r
        except Exception:
            pass
    return None


def guarded(name, limit, *args):
    env = {k: v for k, v in os.environ.items() if k not in ("LUMINA_LONG", "LUMINA_DISK_IMAGES", "LUMINA_VERIFY_IN_SLOT")}
    if name == "land":
        env["LUMINA_VERIFY_IN_SLOT"] = "1"    # the run holds the land slot: its reverts need no other
    return subprocess.run(["/usr/bin/python3", guard_script(), "run", "--quiet", "--name", name, "--limit", str(limit),
                           "--", "/usr/bin/python3", os.path.abspath(__file__), *args], env=env, cwd=LOOP).returncode


def unfinished(sha, why):
    """Loud: a verify that did not finish verified nothing. inbox/verify-unfinished-<sha8>.json, the log, last.json; the
    heartbeat repeats it until a run finishes."""
    write(LAST, {"sha": sha, "at": now(), "verdict": "unfinished", "why": why})
    write(os.path.join(INBOX, f"verify-unfinished-{sha[:8]}.json"),
          {"sha": sha, "at": now(), "verdict": "unfinished", "why": why,
           "meaning": "hot/dev at this tip is NOT verified: no revert can have happened for it"})
    say(f"UNFINISHED {sha[:8]}: {why} · hot/dev not verified")


def dispatch():
    fd = try_lock(".verify.lock")
    if fd is None:
        return 0
    try:
        for _ in range(50):
            if os.path.exists(OFF) or not os.path.exists(PENDING):
                break
            # the land slot: wait for the landing in it to end (landings waiting in line let a queued verify go first)
            t0, rc = time.time(), 75
            while time.time() - t0 < SLOT_WAIT and not os.path.exists(OFF):
                if slot_busy() or live_waiters():   # landings first (coordinator 2026-12-04): verify takes a slot nobody wants
                    time.sleep(2); continue
                rc = guarded("land", LIMIT, "run")
                if rc == YIELDED:
                    say("yielded the land slot to a landing; the sha waits for the slot")
                    continue
                if rc != 75 or not slot_busy():
                    break
            if rc == YIELDED:
                break                               # SLOT_WAIT ran out behind landings: the sha stays queued
            if rc == 75:
                job = read(PENDING) or {}
                unfinished(job.get("sha", "?"), "the land slot stayed busy (or tests are off); the sha waits for the next push")
                break
            job = read(RUNNING)
            if job:
                unfinished(job["sha"], f"exit {rc}" + (f" (its {LIMIT // 60} min limit)" if rc == 124 else ""))
                os.remove(RUNNING)
            if os.path.exists(XPENDING) and not os.path.exists(OFF):
                xrc = guarded("verify", XLIMIT, "xct")
                if os.path.exists(XPENDING):
                    x = read(XPENDING) or {}
                    say(f"XCTest of {x.get('sha', '?')[:8]} did not finish (exit {xrc})")
                    os.remove(XPENDING)
    finally:
        os.close(fd)
    return 0


# ——— checks

def checkout(sha):
    if not os.path.exists(os.path.join(VER, ".git")):
        r = subprocess.run(["git", "-C", repo(), "worktree", "add", "-q", "--detach", VER, sha], capture_output=True, text=True)
    else:
        r = git("checkout", "-q", "--detach", "-f", sha, cwd=VER)
        if r.returncode == 0:
            git("clean", "-fdq", cwd=VER)
    return r.returncode == 0


def sh(cmd, limit, logpath, env=None, yield_slot=False):
    """cmd → (rc, seconds). yield_slot: holding the land slot, stop at once when a landing starts waiting (rc YIELDED)."""
    t0 = time.time()
    with open(logpath, "w") as f:
        p = subprocess.Popen(cmd, cwd=VER, stdout=f, stderr=subprocess.STDOUT, env=env or os.environ.copy(),
                             start_new_session=True)
        rc = None
        while rc is None:
            try:
                rc = p.wait(timeout=2)
            except subprocess.TimeoutExpired:
                over = time.time() - t0 > limit
                if over or (yield_slot and live_waiters()):
                    try:
                        os.killpg(p.pid, signal.SIGTERM)
                        p.wait(timeout=20)
                    except Exception:
                        try: os.killpg(p.pid, signal.SIGKILL)
                        except OSError: pass
                    rc = 124 if over else YIELDED
    return rc, round(time.time() - t0)


def suites(args, logpath):
    """web_suites.sh ARGS → (rc, seconds, {suite: PASS|FAIL})"""
    # Its own guard name (a landing's gate is web-suites-land, someone's --all web-suites); verify holds the land slot, so
    # it runs at full priority and must finish.
    rc, secs = sh(["bash", "Scripts/web_suites.sh", *args], SUITES_LIMIT, logpath, yield_slot=bool(os.environ.get("LUMINA_VERIFY_IN_SLOT")),
                  env=dict(os.environ, LUMINA_WEB_SUITES_NAME="web-suites-verify", LUMINA_WEB_SUITES_SKIP=SLOT_SKIP))
    res = {}
    for l in open(logpath, errors="replace"):
        m = re.match(r"(PASS|FAIL)\s+(\S+)", l)
        if m and m[2] != "web_suites:":
            res[m[2]] = m[1]
    return rc, secs, res


def tips_since(base_sha, sha):
    """hot/dev's tips after base_sha up to sha, oldest first, each {sha, base} (base = the tip before it)."""
    rows = git("reflog", "show", "--format=%H", "hot/dev").stdout.split()
    seq = []
    for h in reversed(rows):                  # oldest first; a tip can appear twice (reset): keep the order of moves
        if not seq or seq[-1] != h:
            seq.append(h)
    try:
        i = len(seq) - 1 - seq[::-1].index(sha)
    except ValueError:
        return []
    j = None
    for k in range(i - 1, -1, -1):
        if seq[k] == base_sha:
            j = k
            break
    if j is None:
        return [{"sha": sha, "base": seq[i - 1] if i else ""}]
    return [{"sha": seq[k], "base": seq[k - 1]} for k in range(j + 1, i + 1)]


def landing_row(sha):
    p = os.path.join(LOOP, "landings.jsonl")
    rows = [json.loads(l) for l in open(p) if l.strip()] if os.path.exists(p) else []
    return next((r for r in reversed(rows) if r.get("sha") == sha), None) or {"sha": sha, "branch": "?", "by": "", "area": ""}


def bisect(suite, tips, out):
    """The first tip where `suite` fails (tips[-1] is known to fail; the baseline before tips[0] passed it)."""
    lo, hi = 0, len(tips) - 1
    while lo < hi:
        mid = (lo + hi) // 2
        checkout(tips[mid]["sha"])
        _, _, res = suites(["--only", suite], os.path.join(out, f"bisect-{suite}-{tips[mid]['sha'][:8]}.log"))
        if res.get(suite) == "FAIL":
            hi = mid
        else:
            lo = mid + 1
    return tips[lo]


# ——— revert

def wait_land_slot(limit=1800, queue=False):
    """True once no "land" guard runs (and, with queue, nobody waits in loop/landq); False after limit seconds."""
    runs = os.path.join(os.environ.get("LUMINA_GUARD_DIR") or os.path.join(HOME, "LuminaEvidence"), ".runs")
    t0 = time.time()
    while time.time() - t0 < limit:
        busy = False
        for f in os.listdir(runs) if os.path.isdir(runs) else []:
            try:
                r = json.load(open(os.path.join(runs, f)))
                os.kill(int(r["guard"]), 0)
                busy = busy or r.get("name") in ("land", "web-suites-land")
            except Exception:
                pass
        if queue and not busy:
            q = os.path.join(LOOP, "landq")
            for f in os.listdir(q) if os.path.isdir(q) else []:
                try:
                    busy = busy or (re.fullmatch(r"\d+\.json", f) is not None and os.kill(int(f[:-5]), 0) is None)
                except OSError:
                    pass
        if not busy:
            return True
        time.sleep(5)
    return False


def revert(tip, why, out):
    """Inside the land slot (test_guard --name land): the reverse of tip's landing on the current hot/dev, ff, push."""
    land = landing_row(tip["sha"])
    branch = land.get("branch") or "?"
    cur = git("rev-parse", "hot/dev").stdout.strip()
    tmp = tempfile.mkdtemp(prefix="lumina-revert-")
    try:
        r = subprocess.run(["git", "-C", repo(), "worktree", "add", "-q", "--detach", tmp, cur], capture_output=True, text=True)
        if r.returncode:
            return None, "worktree: " + r.stderr.strip()
        diff = git("diff", "--binary", tip["base"], tip["sha"], cwd=tmp).stdout
        a = subprocess.run(["git", "apply", "-R", "--3way", "--index"], cwd=tmp, input=diff, capture_output=True, text=True)
        if a.returncode:
            return None, "the reverse diff does not apply on " + cur[:8] + ": " + (a.stderr.strip().splitlines() or ["?"])[-1]
        msg = (f"Loop revert: {branch}'s landing {tip['sha'][:8]} ({why})\n\n"
               f"verify.py found it red on hot/dev; land.sh re-applies it on {branch}'s next landing.\n\n"
               f"Lumina-Reverts: {tip['sha']}\nLumina-Revert-Branch: {branch}\nLumina-Revert-Base: {tip['base']}\n")
        c = subprocess.run(["git", "commit", "-q", "-m", msg], cwd=tmp, capture_output=True, text=True,
                           env=dict(os.environ, GIT_AUTHOR_NAME="Lumina loop", GIT_COMMITTER_NAME="Lumina loop"))
        if c.returncode:
            return None, "commit: " + (c.stderr or c.stdout).strip()
        rev = git("rev-parse", "HEAD", cwd=tmp).stdout.strip()
    finally:
        subprocess.run(["git", "-C", repo(), "worktree", "remove", "--force", tmp], capture_output=True)
    if git("branch", "--show-current").stdout.strip() != "hot/dev" or git("status", "--porcelain", "--untracked-files=no").stdout.strip():
        return None, f"the hot checkout ({HOT}) is not clean on hot/dev"
    if git("rev-parse", "hot/dev").stdout.strip() != cur:
        return None, "hot/dev moved while the revert was made"
    ff = git("merge", "-q", "--ff-only", rev)
    if ff.returncode:
        return None, "fast-forward: " + ff.stderr.strip()
    pushed = "not pushed (LUMINA_VERIFY_PUSH=0)"
    if PUSH:
        p = git("push", "-q", "origin", "hot/dev:refs/heads/hot/dev")
        pushed = "pushed" if p.returncode == 0 else "NOT pushed: " + p.stderr.strip()[-120:]
    subprocess.run(["/usr/bin/python3", os.path.join(HOT, "Scripts/validator.py"), "ensure", "verify-revert"], capture_output=True, timeout=120)
    with open(os.path.join(LOOP, "landings.jsonl"), "a") as f:
        f.write(json.dumps({"sha": rev, "base": cur, "branch": "loop-revert", "by": "verify", "area": land.get("area", ""),
                            "revert_of": tip["sha"], "reverted_branch": branch, "at": now(), "why": why}) + "\n")
    return rev, pushed


def cmd_revert(sha, base, why, out):
    """Entry inside the guard: prints the result as JSON on the last line."""
    rev, info = revert({"sha": sha, "base": base}, why, out)
    print(json.dumps({"rev": rev, "info": info}))
    return 0 if rev else 1


def revert_in_slot(tip, why, out):
    if os.environ.get("LUMINA_VERIFY_IN_SLOT") == "1":
        return revert(tip, why, out)        # verify's run holds the slot itself
    if not wait_land_slot():
        return None, "the land slot stayed busy 30 min"
    p = subprocess.run(["/usr/bin/python3", guard_script(), "run", "--quiet", "--name", "land", "--limit", "600", "--",
                        "/usr/bin/python3", os.path.abspath(__file__), "revert", tip["sha"], tip["base"], why, out],
                       capture_output=True, text=True, cwd=LOOP)
    try:
        j = json.loads(p.stdout.strip().splitlines()[-1])
        return j["rev"], j["info"]
    except Exception:
        return None, f"revert run exit {p.returncode}: {(p.stdout + p.stderr).strip()[-200:]}"


# ——— one run

def cmd_run():
    if not os.path.exists(PENDING):
        return 0
    os.replace(PENDING, RUNNING)
    job = read(RUNNING)
    sha, t0 = job["sha"], time.time()
    out = os.path.join(RUNS, sha[:8])
    os.makedirs(out, exist_ok=True)
    job.update(started=now(), pid=os.getpid()); write(RUNNING, job)
    base = read(BASELINE) or {}
    bsha, bfail = base.get("sha", ""), set(base.get("failed", []))
    if bsha:
        bsha = git("rev-parse", "-q", "--verify", bsha + "^{commit}").stdout.strip() or bsha
    say(f"run {sha[:8]} (baseline {bsha[:8] or 'none'}, {len(bfail)} red there)")
    if not checkout(sha):
        say(f"could not check out {sha[:8]} in {VER}")
        os.remove(RUNNING)
        return 1
    free = wait_memory(f"verify {sha[:8]}")
    rc, secs, res = suites(["--all", "--limit", "1200", "-j2" if free is not None and free < 25 else "-j4"], os.path.join(out, "web_suites.log"))
    if rc == YIELDED:                        # a landing came: back in the queue (a newer pushed sha replaces it there)
        if not os.path.exists(PENDING):
            os.replace(RUNNING, PENDING)
        else:
            os.remove(RUNNING)
        say(f"run {sha[:8]} yielded to a landing after {secs} s")
        return YIELDED
    fails = {n for n, v in res.items() if v == "FAIL" and n not in KNOWN_RED}
    note = {"sha": sha, "short": sha[:8], "at": now(), "baseline": bsha, "suites": {"exit": rc, "seconds": secs,
            "pass": sum(1 for v in res.values() if v == "PASS"), "fail": sorted(fails),
            "log": os.path.join(out, "web_suites.log")}}
    if rc in (75, 124) or not res:
        note["verdict"] = "unfinished"
        note["why"] = f"web_suites.sh exit {rc}" + (" (its 20 min limit)" if rc == 124 else "") + f", {len(res)} suites reported"
        unfinished(sha, note["why"])
        return finish(sha, note, out, None)
    if "verified" not in base:             # a baseline verify.py never wrote (land.sh's, by hand): this run seeds it
        note.update(verdict="seeded", why=f"baseline {bsha[:8] or 'none'} was not verify's; nothing reverted")
        return finish(sha, note, out, {"sha": sha, "at": now(), "failed": sorted(fails), "verified": sha})
    new = sorted(fails - bfail)
    flaky = []
    if new:                                  # once more: a flake passes and is only reported
        _, _, again = suites(["--only", ",".join(new)], os.path.join(out, "again.log"))
        flaky = [n for n in new if again.get(n) == "PASS"]
        new = [n for n in new if n not in flaky]
    note["suites"]["new"], note["suites"]["flaky"] = new, flaky
    # XCTest for the Swift the range changed: after the slot (verify.py xct), so landings do not wait for a build
    files = [f for f in git("diff", "--name-only", bsha, sha).stdout.splitlines() if f] if bsha else []
    if files:
        write(XPENDING, {"sha": sha, "base": bsha, "out": out, "files": files})
    note["xctest"] = "after the slot" if files else None
    xct = None
    # culprits
    tips = tips_since(bsha, sha) if new else []
    culprits = {}                            # tip sha → {"tip", "why": []}
    for s in new:
        t = tips[0] if len(tips) == 1 else (bisect(s, tips, out) if tips else None)
        if t:
            culprits.setdefault(t["sha"], {"tip": t, "why": []})["why"].append(s)
    checkout(sha)
    reverted, kept = [], []
    for c in sorted(culprits.values(), key=lambda c: -[t["sha"] for t in tips].index(c["tip"]["sha"])):
        land = landing_row(c["tip"]["sha"])
        why = ", ".join(c["why"]) + " red"
        rev, info = revert_in_slot(c["tip"], why, out)
        area = land.get("area") if land.get("area") in issue.AREAS else "native"
        owner = land.get("by") or land.get("branch") or ""
        only = ",".join(x for x in c["why"] if x != "XCTest")
        if rev:
            i = issue.add(area, f"auto-reverted {c['tip']['sha'][:8]} ({land.get('branch', '?')}) from hot/dev: {why}",
                          steps=(f"fix on {land.get('branch', '?')}, then bash Scripts/land.sh (it re-applies your change after merging hot/dev)"
                                 + (f"; check: bash Scripts/web_suites.sh --only {only}" if only else "")),
                          evidence=out, found_by="verify", owner=owner, tags=["revert"], sha=rev)
            reverted.append({"landing": c["tip"]["sha"], "branch": land.get("branch"), "by": land.get("by"), "revert": rev,
                             "why": c["why"], "pushed": info, "issue": i["id"]})
            write(os.path.join(INBOX, f"reverted-{c['tip']['sha'][:8]}.json"),
                  {"landing": c["tip"]["sha"], "revert": rev, "branch": land.get("branch"), "by": land.get("by"),
                   "area": land.get("area"), "why": c["why"], "issue": i["id"], "at": now()})
            say(f"reverted {c['tip']['sha'][:8]} ({land.get('branch')}) in {rev[:8]}: {why} · {info} · {i['id']}")
        else:
            i = issue.add(area, f"{why} since {c['tip']['sha'][:8]} ({land.get('branch', '?')}); auto-revert failed: {info}",
                          steps=f"bash Scripts/web_suites.sh --only {only}" if only else "xcodebuild … test",
                          evidence=out, found_by="verify", owner=owner, tags=["regression", "unreverted"])
            kept.append({"landing": c["tip"]["sha"], "why": c["why"], "error": info, "issue": i["id"]})
            say(f"could not revert {c['tip']['sha'][:8]}: {info} · {i['id']}")
    blamed = {s for c in culprits.values() for s in c["why"]}
    orphans = [s for s in new if s not in blamed]
    if orphans:
        i = issue.add("native", f"web suites red at {sha[:8]} with no landing to blame: {', '.join(orphans)}",
                      steps=f"bash Scripts/web_suites.sh --only {','.join(orphans)}", evidence=out, found_by="verify",
                      owner="coordinator", tags=["regression", "unreverted"])
        kept.append({"landing": None, "why": orphans, "error": "no landing found in hot/dev's reflog", "issue": i["id"]})
    note.update(reverted=reverted, unreverted=kept)
    note["verdict"] = "reverted" if reverted else ("red" if kept else "green")
    # the baseline: what is red now, minus what a revert took away
    gone = {s for r in reverted for s in r["why"]}
    tip_now = git("rev-parse", "hot/dev").stdout.strip() if reverted else sha
    newbase = {"sha": tip_now, "at": now(), "failed": sorted(fails - gone), "verified": sha}
    return finish(sha, note, out, newbase)


def finish(sha, note, out, newbase):
    note["minutes"] = round((time.time() - time.mktime(time.strptime((read(RUNNING) or {}).get("started", now()), "%Y-%m-%dT%H:%M:%S"))) / 60, 1)
    if newbase:
        # known reds put in by hand (an owner is fixing them): kept, and red to every gate, until taken out by hand
        known = (read(BASELINE) or {}).get("known") or {}
        if known:
            newbase["known"] = known
            newbase["failed"] = sorted(set(newbase.get("failed", [])) | set(known))
        write(BASELINE, newbase)
    write(os.path.join(out, "result.json"), note)
    write(os.path.join(INBOX, f"verify-{sha[:8]}.json"), note)
    write(LAST, {"sha": sha, "at": now(), "verdict": note["verdict"]})
    try: os.remove(RUNNING)
    except OSError: pass
    s = note.get("suites", {})
    say(f"{sha[:8]} {note['verdict']} in {note['minutes']} min · suites {s.get('pass', 0)} pass, {len(s.get('fail', []))} red"
        + (f", new {','.join(s['new'])}" if s.get("new") else "") + (f", flaky {','.join(s['flaky'])}" if s.get("flaky") else "")
        + "".join(f" · reverted {r['landing'][:8]} in {r['revert'][:8]}" for r in note.get("reverted", [])))
    return 0


def cmd_xct():
    """After the slot: the XCTest classes ci_changes.py picks for the files the verified range changed. Red: the one
    landing in the range that changed Swift is reverted (in the slot); otherwise an issue."""
    x = read(XPENDING)
    if not x:
        return 0
    sha, bsha, out = x["sha"], x.get("base", ""), x["out"]
    if not checkout(sha):
        os.remove(XPENDING); return 1
    flags = subprocess.run(["python3", "Scripts/ci_changes.py", *x["files"]], cwd=VER, capture_output=True, text=True).stdout
    if not re.search(r"(?m)^swift=true", flags):
        os.remove(XPENDING); return 0
    sel = (re.search(r"(?m)^xctest=(.*)$", flags) or [None, ""])[1].split() or ["-only-testing:LuminaLogicTests"]
    xrc, xsecs = sh(["xcodebuild", "-project", "Lumina.xcodeproj", "-scheme", "Lumina", "-configuration", "Debug",
                     "-derivedDataPath", "DD", "-destination", "platform=macOS,arch=arm64", *sel,
                     "COMPILER_INDEX_STORE_ENABLE=NO", "test"], XCT_LIMIT, os.path.join(out, "xctest.log"))
    note = {"sha": sha, "at": now(), "xctest": {"exit": xrc, "seconds": xsecs, "classes": len(sel), "log": os.path.join(out, "xctest.log")}}
    if xrc not in (0, 75, 124):
        tips = tips_since(bsha, sha) if bsha else []
        swifty = [t for t in tips if re.search(r"(?m)^swift=true", subprocess.run(
            ["python3", "Scripts/ci_changes.py", *git("diff", "--name-only", t["base"], t["sha"]).stdout.split()],
            cwd=VER, capture_output=True, text=True).stdout)]
        land = landing_row(swifty[0]["sha"]) if len(swifty) == 1 else {}
        area = land.get("area") if land.get("area") in issue.AREAS else "native"
        if len(swifty) == 1:
            rev, info = revert_in_slot(swifty[0], "XCTest red", out)
            if rev:
                i = issue.add(area, f"auto-reverted {swifty[0]['sha'][:8]} ({land.get('branch', '?')}) from hot/dev: XCTest red",
                              steps=f"fix on {land.get('branch', '?')}, then bash Scripts/land.sh", evidence=out, found_by="verify",
                              owner=land.get("by") or land.get("branch") or "", tags=["revert"], sha=rev)
                write(os.path.join(INBOX, f"reverted-{swifty[0]['sha'][:8]}.json"),
                      {"landing": swifty[0]["sha"], "revert": rev, "branch": land.get("branch"), "by": land.get("by"),
                       "why": ["XCTest"], "issue": i["id"], "at": now()})
                note["reverted"] = {"landing": swifty[0]["sha"], "revert": rev, "issue": i["id"]}
                say(f"reverted {swifty[0]['sha'][:8]} ({land.get('branch')}) in {rev[:8]}: XCTest red · {info}")
            else:
                note["unreverted"] = info
        if "reverted" not in note:
            i = issue.add(area, f"XCTest red at {sha[:8]} ({len(swifty)} Swift landings in the range)", steps="xcodebuild … test",
                          evidence=out, found_by="verify", owner="coordinator", tags=["regression", "unreverted"])
            note["issue"] = i["id"]
            say(f"XCTest red at {sha[:8]}, not reverted · {i['id']}")
    else:
        say(f"XCTest {sha[:8]}: exit {xrc} in {xsecs} s")
    write(os.path.join(out, "xctest.json"), note)
    os.remove(XPENDING)
    return 0


def cmd_status():
    for n, p in (("running", RUNNING), ("queued", PENDING), ("last", LAST), ("baseline", BASELINE)):
        j = read(p)
        print(f"{n}: " + (f"{j['sha'][:8]} {json.dumps({k: v for k, v in j.items() if k != 'sha'})}" if j else "–"))
    return 0


if __name__ == "__main__":
    a = sys.argv[1:]
    cmd = a[0] if a else ""
    if cmd == "kick": sys.exit(kick(a[1] if len(a) > 1 else None))
    if cmd == "dispatch": sys.exit(dispatch())
    if cmd == "run": sys.exit(cmd_run())
    if cmd == "xct": sys.exit(cmd_xct())
    if cmd == "status": sys.exit(cmd_status())
    if cmd == "revert" and len(a) == 5: sys.exit(cmd_revert(*a[1:]))
    if cmd == "once" and len(a) > 1:
        kick(git("rev-parse", a[1]).stdout.strip(), spawn=False)
        sys.exit(dispatch())
    sys.exit(__doc__)
