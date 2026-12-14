#!/usr/bin/env python3
"""Verify after landing: every hot/dev tip gets the full headless checks right after land.sh pushed it, and a
landing that turned a suite red is reverted on hot/dev at once (owner, 2026-12-03: land first, verify after).

  verify.py kick [SHA]     queue SHA (default hot/dev; a newer one replaces a queued one) and start the dispatcher
                           (validator.py kick calls this: the same launchd agent, WatchPaths on hot/dev)
  verify.py dispatch       one at a time (flock): each queued sha in one guarded run (test_guard --name land-verify, no
                           screen) when no lane slot is held and nobody waits to land; then XCTest (test_guard --name verify)
  verify.py run            (inside the land slot) verify the queued sha: web suites, bisect, revert
  verify.py xct            (inside the verify guard) the XCTest classes the range picks; a red one is reverted in the slot
  verify.py status         queue, last result, baseline, fresh passes, the last whole set
  verify.py seed SHA LOG   by hand: keep the passes a web_suites.sh log (an older run's) proved at SHA
  verify.py nightly        (the heartbeat) queue hot/dev for the whole set, once a night (NIGHT hours)

A run, in ~/Library/Caches/com.lumina.dev/verify (a detached worktree; the hot checkout is never tested in):
  1. web_suites.sh --only <the stale suites> (2026-12-08; --all for the nightly whole set) under its own name (web-suites-verify), holding the land slot (owner, 2026-12-03:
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
Rules against flip-flopping (2026-12-04: the wrap 22c94d98 was reverted at 12:34, the revert reverted at 12:57 and that
reverted again at 13:12, because ask-typed was red under load with or without it; decide() holds them, Tests/loop):
  - a revert is checked once, on the next finished run: if every suite it was for is still red, the revert fixed nothing,
    so it is undone (one "Loop undo" commit, Lumina-Undoes / Lumina-Restores) with an issue (tag revert-undone), and the
    landing is never reverted for those suites again (baseline "pardoned"); some still red: the revert stands, an issue
  - the loop's own commits (loop-revert, loop-undo) are never a culprit
  - blame by area: a suite red is a landing's fault only if its files reach that suite (ci_changes.py says web, and
    web_suites.sh's map selects the suite for them); otherwise an issue, no revert
  - suites run at normal QoS (taskpolicy -B on this process); above a 1-min load of 8: -j2 and a 45 min limit
  - a red is rerun once (alone, -j2); only a FAIL in the rerun counts: a PASS is flaky, no result is unconfirmed (both
    reported, never reverted), a rerun that yielded to a landing re-queues the whole run
  - a suite red only by its own time limit (exit 124) is rerun alone (-j1): red again by assertion, or out of time again
    at a 1-min load under LOAD_QUIET (4), it counts; out of time again under load: "out of time under load", kept red
    in the baseline, reported, never reverted (load was 29-39 all of 2026-12-04's runs)
  - a run cut short by its limit is unfinished: nothing is blamed on part of the suites
  - per lane (land_lanes.py): a red video suite (skim-*) never reverts a landing with no video files, a red stills suite
    never one with no stills files; a revert (and an undo) fast-forwards under the landings' short ff lock
Verify gets its turn and survives the Mac (2026-12-08: no tip was verified from 12-06 22:26 on; landings kept the slot,
a night asleep was read as "13 red", a restart left a dead running.json that kept its tip out of the queue):
  - its turn: at TURN_LANDINGS (5) moves of hot/dev, or TURN_AGE (2 h), since the verified tip, the next free slot is
    verify's and it keeps it to the end (TURN_MAX, 50 min at most); landings wait (verify/turn.json, read by land.sh's
    wait_slot). At most one turn in TURN_GAP (1 h), so a red that stays red does not stop landings
  - a run that took SLEEP_SLACK (5 min) more than its own limit slept with the Mac: void, unfinished, no suite counts
  - a running.json whose run is dead is cleared by the next kick or dispatch and said unfinished
  - an unfinished tip is queued again by the heartbeat (validator.py's verify watch calls kick), RETRY_MAX (2) times
Fresh results (2026-12-08: the whole set never finished under load; one landing reaches ~110 of 213 suites):
  - a suite that passed at an earlier tip is not run again while no file changed since reaches it (reach(): the same
    map blame uses, so a red the map cannot reach was never revertable anyway); a red, a new suite, a pass older than
    FRESH_MAX (36 h) run. loop/verify/fresh.json; the run's note says ran / reused
  - a run cut short keeps its passes: the next try runs the rest, and a tip that keeps proving suites is tried up to
    RETRY_PROGRESS times. web_suites.sh's limit fits inside the guard's (LUMINA_VERIFY_BUDGET), so the record is kept
  - once a night (NIGHT, 01:00 to 06:00, the heartbeat) the whole set runs with nothing carried over (whole.json)
Out: loop/verify/runs/<sha8>/ (logs, result.json) · loop/inbox/verify-<sha8>.json · loop/validator.log ("verify: …").
~/LuminaEvidence/.tests-off stops it (kick queues nothing, the guard refuses). LUMINA_LOOP_DIR moves the loop folder.
"""
import json, os, re, signal, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import issue
from validator import (HOME, LOOP, OFF, HOT, INBOX, git, repo, read, write, try_lock, now, log, guard_script, wait_memory,
                       live_waiters)
try:
    import land_lanes
except ImportError:                          # loop/bin before ensure copied it: hot/dev's own
    sys.path.append(os.path.join(HOT, "Scripts"))
    import land_lanes

VER = os.environ.get("LUMINA_VERIFY_DIR") or os.path.join(HOME, "Library/Caches/com.lumina.dev/verify")
Q = os.path.join(LOOP, "verify")
PENDING, RUNNING, LAST = (os.path.join(Q, n) for n in ("pending.json", "running.json", "last.json"))
RUNS = os.path.join(Q, "runs")
BASELINE = os.path.join(LOOP, "baseline.json")
LIMIT = int(os.environ.get("LUMINA_VERIFY_LIMIT", "2700"))      # the land slot held: suites 30 min + reruns, bisect, revert
                                                                 # (a landing that starts waiting gets the slot at once: YIELDED)
XLIMIT = 3600                                                    # XCTest, outside the slot (2700 s ran out at 28b4ed2b)
XPENDING = os.path.join(Q, "xct-pending.json")
SLOT_WAIT = 3600                                                 # a verify waits this long for the land slot
KNOWN_RED = {"ask-speed"}            # timing-sensitive, reported, never reverted
SUITES_LIMIT, ONE_LIMIT, XCT_LIMIT = 1260, 600, 3300            # web_suites.sh itself gets --limit WEB_LIMIT
# Timing suites stay out of the slot (as out of the land gate): speed alone took 537 s of 28b4ed2b's run, which then
# reached its limit at 131 / 132. Their numbers are the validator's (Tools/loop/metrics/speed.sh) on every hot/dev move.
SLOT_SKIP = "speed ask-speed"
YIELDED = 98                                                     # the run gave the land slot to a landing
PUSH = os.environ.get("LUMINA_VERIFY_PUSH", "1") == "1"
LOOP_BRANCHES = ("loop-revert", "loop-undo")                     # the loop's own commits: never a culprit
LOAD_HIGH = 8                                                    # 1-min load above this: -j2, longer limits
# The suite set is about 4,700 suite-seconds (2026-12-07, 203 suites without speed and ask-speed): 1,180 s at -j4 on a quiet
# Mac, 2,350 s at -j2. At 1200 / 1800 no tip finished from 2026-12-06 22:26 on (197 of 203 reported at the cut), so
# nothing was verified and the baseline stood still. Raised with room for the set to grow by half.
WEB_LIMIT, WEB_LIMIT_LOADED = 1800, 2700                         # web_suites.sh --limit
LIMIT_LOADED = int(os.environ.get("LUMINA_VERIFY_LIMIT", "4200"))  # the land slot held, loaded Mac
PARDON_KEEP = 200                                                # pardoned landings remembered
LOAD_QUIET = float(os.environ.get("LUMINA_VERIFY_LOAD_QUIET", "4"))  # a time-out again at a 1-min load under this is a real red
# 2026-12-08: no tip had been verified since 2026-12-06 22:26. Verify gave way to every landing and there was always one;
# a run that spanned the Mac's sleep (23:19 → 10:09) said "13 red"; a restart left running.json behind, which kept that
# tip from ever being queued again; and an unfinished tip waited for the next push.
SLEEP_SLACK = 300                                                # a run this far past its own limit slept with the Mac: void
RETRY_MAX = 2                                                    # an unfinished tip is tried again this many times (the heartbeat)
TURN_LANDINGS, TURN_AGE = 5, 7200                                # verify's turn: this many landings, or this long, unverified
TURN_GAP, TURN_MAX = 3600, 3000                                  # a turn at most once in TURN_GAP; landings wait TURN_MAX at most
TURN = os.path.join(Q, "turn.json")                              # the turn in progress (land.sh's wait reads it), then when it ended
# Fresh results (2026-12-08): the whole set is ~5,150 suite-seconds and one landing's files reach ~110 suites (1,800 s),
# five landings' 157 to 202 (3,700 to 4,800 s), so --all at -j2 under a load of 12 never finished (161 suites in 46 min).
# A pass now carries to later tips while no changed file reaches its suite (stale()), and a run cut short keeps what it
# proved, so the next try runs only the rest. Every suite runs again at least once a night (nightly()) and FRESH_MAX.
FRESH = os.path.join(Q, "fresh.json")                            # {suite: {"sha": tip it passed at, "at": unix}}
WHOLE = os.path.join(Q, "whole.json")                            # the nightly whole set: queued / done (at, sha, verdict)
FRESH_MAX = 36 * 3600                                            # a pass older than this runs again (a Mac asleep all night)
NIGHT, WHOLE_GAP = (1, 6), 20 * 3600                             # local hours the heartbeat queues the whole set; once a day
RETRY_PROGRESS = 6                                               # an unfinished tip that keeps proving suites: this many tries
# Waiting for another suite set is not the run's time (2026-12-14: 1,297 s of a 2,700 s limit went on it, and the run was cut
# in its reruns). sh() leaves it out, cmd_run keeps to LUMINA_VERIFY_BUDGET by what it spent (Budget), and the guard, which
# cannot tell, gets this much more: an hour, 10 min on verify's turn, when landings wait for it.
WAIT_ROOM, TURN_ROOM = 3600, 600
BUDGET_SLACK = 420                                               # the guard's limit minus this is web_suites.sh's (reruns after)


def say(text):
    log("verify: " + text)


def load1():
    try:
        return os.getloadavg()[0]
    except OSError:
        return 0.0


def normal_qos():
    """Out of Darwin's background band: a run started from a Background launchd job (the heartbeat) or under
    `taskpolicy -b` gets ~50 frames per ask and loses every timing race (ask-typed, 2026-12-04). setpriority with
    PRIO_DARWIN_PROCESS and PRIO_DARWIN_THREAD to 0 (taskpolicy -B -p on itself leaves the thread in the band);
    what it starts afterwards inherits it. → True when it was in the band."""
    if sys.platform != "darwin":
        return False
    import ctypes
    libc = ctypes.CDLL(None, use_errno=True)
    PRIO_DARWIN_THREAD, PRIO_DARWIN_PROCESS = 3, 4
    was = libc.getpriority(PRIO_DARWIN_PROCESS, 0) > 0 or libc.getpriority(PRIO_DARWIN_THREAD, 0) > 0
    libc.setpriority(PRIO_DARWIN_PROCESS, 0, 0)
    libc.setpriority(PRIO_DARWIN_THREAD, 0, 0)
    return was


def low_qos(burn=0.15):
    """The reduced QoS this process is held at ("utility", "background", "maintenance"), or "". normal_qos() cannot see or
    undo it: a launchd job's ProcessType (all but Interactive) clamps everything it starts, with the Darwin priority at 0
    all the while. Read from the CPU time just spent, which the kernel books by QoS (proc_pid_rusage, rusage_info_v4)."""
    if sys.platform != "darwin":
        return ""
    import ctypes
    libc = ctypes.CDLL(None)
    bands = ("default", "maintenance", "background", "utility", "legacy", "user_initiated", "user_interactive")

    def spent():
        b = (ctypes.c_uint64 * 64)()
        return list(b[20:27]) if libc.proc_pid_rusage(os.getpid(), 4, ctypes.byref(b)) == 0 else None
    a, t = spent(), time.process_time()
    while time.process_time() - t < burn:
        pass
    z = spent()
    if not a or not z:
        return ""
    top = max(range(len(bands)), key=lambda i: z[i] - a[i])
    return bands[top] if z[top] > a[top] and bands[top] in ("maintenance", "background", "utility") else ""


def parse_results(text):
    """web_suites.sh output → ({suite: PASS|FAIL}, cut_short). A guard line ("FAIL  'web-suites-verify' reached its
    limit …") is not a suite: it says the run was cut short."""
    res, cut = {}, False
    for l in text.splitlines():
        if "reached its limit" in l:
            cut = True
        m = re.match(r"(PASS|FAIL)\s+([A-Za-z0-9][\w.-]*)(\s|$)", l)
        if m and m[2] != "web_suites:":
            res[m[2]] = m[1]
    return res, cut


def timed_out(text):
    """The suites web_suites.sh reported as stopped by their own time limit (exit 124)."""
    return {m[1] for m in re.finditer(r"(?m)^FAIL\s+([A-Za-z0-9][\w.-]*)\s.*\bexit 124\b", text)}


def classify_reruns(new, tout, again, alone, tout2, load):
    """The reruns' verdicts (pure; Tests/loop/verify_rules_test.py). new: red here, not in the baseline; tout: those red
    only by their time limit; again: the rerun of the rest (-j2); alone: tout's rerun (-j1); tout2: out of time in it;
    load: the higher 1-min load around it. → (new, flaky, unconfirmed, under_load)"""
    flaky, unconfirmed, under, still = [], [], [], []
    for n in new:
        r = (alone if n in tout else again).get(n)
        if r == "PASS":
            flaky.append(n)
        elif r is None:
            unconfirmed.append(n)
        elif n in tout and n in tout2 and load >= LOAD_QUIET:
            under.append(n)
        else:
            still.append(n)
    return still, flaky, unconfirmed, under


def decide(base, new, first_red, selects, lanes=None):
    """The rules, pure (Tests/loop/verify_rules_test.py; the replay is Tests/loop/verify_replay.py).
    base: baseline.json; new: suites red at this tip, not in the baseline, red again in the rerun.
    first_red(suite) → the first hot/dev tip where it is red ({sha, base, branch}) or None.
    selects(tip) → the suites that tip's files reach (None: unknown, every suite).
    lanes(tip) → the lanes its files take (land_lanes.lanes_of); a suite outside them is not its fault.
    → {"undo": [watch rows the run takes back], "stands": [watch rows partly fixed, with "still"],
       "culprits": {tip sha: {"tip", "why"}}, "unblamed": {suite: why}, "pardoned": {landing sha: [suites]}}"""
    pardoned = {k: sorted(v) for k, v in (base.get("pardoned") or {}).items()}
    new = list(new)
    undo, stands = [], []
    for w in base.get("watch") or []:
        still = [s for s in w.get("why", []) if s in new]
        if not still:
            continue                         # the revert turned them green: it stands
        new = [s for s in new if s not in still]
        pardoned[w["landing"]] = sorted(set(pardoned.get(w["landing"], [])) | set(still))
        (undo if set(still) >= set(w["why"]) else stands).append(dict(w, still=still))
    culprits, unblamed, sel_cache, lane_cache = {}, {}, {}, {}
    for s in new:
        t = first_red(s)
        if not t:
            unblamed[s] = "no landing in hot/dev's reflog"
            continue
        if t.get("branch") in LOOP_BRANCHES:
            unblamed[s] = f"first red at the loop's own {t['branch']} {t['sha'][:8]}, never reverted"
            continue
        if s in pardoned.get(t["sha"], []):
            unblamed[s] = f"{t['sha'][:8]} was reverted for it once and it stayed red"
            continue
        if lanes is not None:
            if t["sha"] not in lane_cache:
                lane_cache[t["sha"]] = lanes(t)
            ln = land_lanes.suite_lane(s)
            if lane_cache[t["sha"]] is not None and ln not in lane_cache[t["sha"]]:
                unblamed[s] = f"a {ln} suite; {t['sha'][:8]} ({t.get('branch', '?')}) is in lane {land_lanes.fmt(lane_cache[t['sha']]) or 'none'}"
                continue
        if t["sha"] not in sel_cache:
            sel_cache[t["sha"]] = selects(t)
        sel = sel_cache[t["sha"]]
        if sel is not None and s not in sel:
            unblamed[s] = f"outside {t['sha'][:8]}'s areas ({t.get('branch', '?')})"
            continue
        culprits.setdefault(t["sha"], {"tip": t, "why": []})["why"].append(s)
    if len(pardoned) > PARDON_KEEP:
        pardoned = dict(list(pardoned.items())[-PARDON_KEEP:])
    return {"undo": undo, "stands": stands, "culprits": culprits, "unblamed": unblamed, "pardoned": pardoned}


# ——— queue

def slept(secs, limit):
    """A run that took far longer than its own limit was asleep with the Mac: nothing it reported counts."""
    return secs > limit + SLEEP_SLACK


def may_retry(last, sha):
    """An unfinished tip is tried again, RETRY_MAX times, or up to RETRY_PROGRESS while each try keeps new passes (the
    next try runs only the rest); any other verdict for the tip stands."""
    if last.get("sha") != sha or last.get("verdict") != "unfinished":
        return False
    tries = int(last.get("tries", 1))
    return tries <= RETRY_MAX or (int(last.get("proved") or 0) > 0 and tries < RETRY_PROGRESS)


def turn_due(n, age, gap):
    """Verify's turn (pure; Tests/loop/verify_rules_test.py). n: landings on hot/dev since the last verified tip; age:
    seconds since the oldest of them; gap: seconds since verify's last turn ended. → why, in a few words, or ""."""
    if gap < TURN_GAP or n <= 0:
        return ""
    if n >= TURN_LANDINGS:
        return f"{n} landings unverified"
    if age >= TURN_AGE:
        return f"unverified for {age / 3600:.1f} h"
    return ""


def unverified(vsha):
    """(hot/dev's moves since it was last at the verified tip, the unix time of the oldest of them), from its reflog."""
    seq = []                                  # newest first
    for l in git("reflog", "show", "--date=unix", "--format=%H %gd", "hot/dev").stdout.splitlines():
        h, _, gd = l.partition(" ")
        if vsha and h == vsha:
            break
        m = re.search(r"@\{(\d+)\}", gd)
        if not seq or seq[-1][0] != h:
            seq.append((h, int(m[1]) if m else 0))
    return len(seq), (seq[-1][1] if seq else 0)


def turn_why():
    base, t = read(BASELINE) or {}, read(TURN) or {}
    n, oldest = unverified(base.get("verified") or "")
    return turn_due(n, time.time() - oldest if oldest else 0, time.time() - float(t.get("ended") or 0))


def turn_note(why, state, secs):
    """verify/turn.json: land.sh's wait_slot takes it for a slot holder while it has no `ended`, `until` is ahead and
    its pid lives. waiting: the slot's landing finishes first; running: the run, `secs` at most."""
    write(TURN, {"sha": (read(PENDING) or read(RUNNING) or {}).get("sha", ""), "pid": os.getpid(), "since": now(),
                 "until": time.time() + secs, "why": why, "state": state})


def reap_dead():
    """With .verify.lock held there is no dispatcher, so a running.json is a dead run's (the Mac restarted, a kill):
    it is said unfinished, which lets the tip be queued again, instead of keeping it out of the queue for good."""
    job = read(RUNNING)
    if not job:
        return
    try:
        pid = int(job.get("pid") or 0)
        if pid > 0:
            os.kill(pid, 0)
            return                            # the run itself outlived its dispatcher: it finishes and says so
    except (OSError, ValueError, OverflowError):
        pass
    try: os.remove(RUNNING)
    except OSError: pass
    for f in (XPENDING,):
        if os.path.exists(f) and (read(f) or {}).get("sha") == job.get("sha"):
            os.remove(f)
    unfinished(job.get("sha", "?"), "the run died with its dispatcher (the Mac restarted, or it was killed)")


def kick(sha=None, spawn=True):
    if os.path.exists(OFF):
        return 0
    fd = try_lock(".verify.lock")
    if fd is not None:
        try: reap_dead()
        finally: os.close(fd)
    sha = sha or git("rev-parse", "hot/dev").stdout.strip()
    last = read(LAST) or {}
    if not sha or sha == (read(RUNNING) or {}).get("sha") or (sha == last.get("sha") and not may_retry(last, sha)):
        return 0
    if (read(PENDING) or {}).get("sha") != sha:
        whole = (read(PENDING) or {}).get("all")     # a newer tip takes over the nightly whole set
        write(PENDING, {"sha": sha, "queued": now(), **({"all": True} if whole else {})})
        say(f"queued {sha[:8]}" + (f" again (try {int(last.get('tries', 1)) + 1})" if sha == last.get("sha") else ""))
    if spawn:
        spawn_dispatch()
    return 0


def spawn_dispatch():
    """Start the dispatcher unless one runs (it holds .verify.lock)."""
    fd = try_lock(".verify.lock")
    if fd is not None:
        os.close(fd)
        out = open(os.path.join(LOOP, "validator.log"), "a")
        subprocess.Popen(["/usr/bin/python3", os.path.abspath(__file__), "dispatch"], stdout=out, stderr=out,
                         stdin=subprocess.DEVNULL, start_new_session=True, cwd=LOOP)


LAND_SLOTS = ("land", "land-stills", "land-video", "land-none")   # "land": a landing by a land.sh from before the lanes


def slot_busy():
    """A lane slot's holder (a landing gating), or None."""
    runs = os.path.join(os.environ.get("LUMINA_GUARD_DIR") or os.path.join(HOME, "LuminaEvidence"), ".runs")
    for f in os.listdir(runs) if os.path.isdir(runs) else []:
        try:
            r = json.load(open(os.path.join(runs, f)))
            os.kill(int(r["guard"]), 0)
            if r.get("name") in LAND_SLOTS:
                return r
        except Exception:
            pass
    return None


def guarded(name, limit, *args, hold=False):
    env = {k: v for k, v in os.environ.items() if k not in ("LUMINA_LONG", "LUMINA_DISK_IMAGES", "LUMINA_VERIFY_IN_SLOT")}
    if name == "land-verify" and not hold:  # hold: verify's turn, landings wait (turn.json)
        env["LUMINA_VERIFY_IN_SLOT"] = "1"    # the run yields to a landing that starts waiting
    env["LUMINA_VERIFY_BUDGET"] = str(limit)   # cmd_run fits the suites inside it, so the guard never cuts their record
    room = 0 if name != "land-verify" else TURN_ROOM if hold else WAIT_ROOM
    return subprocess.run(["/usr/bin/python3", guard_script(), "run", "--quiet", "--name", name, "--limit", str(limit + room),
                           "--", "/usr/bin/python3", os.path.abspath(__file__), *args], env=env, cwd=LOOP).returncode


def unfinished(sha, why, proved=0):
    """Loud: a verify that did not finish verified nothing. inbox/verify-unfinished-<sha8>.json, the log, last.json; the
    heartbeat repeats it until a run finishes. proved: passes the run kept (fresh.json), so a retry runs fewer."""
    prev = read(LAST) or {}
    tries = int(prev.get("tries", 1)) + 1 if prev.get("sha") == sha and prev.get("verdict") == "unfinished" else 1
    row = {"sha": sha, "at": now(), "verdict": "unfinished", "why": why, "tries": tries, "proved": proved}
    write(LAST, row)
    write(os.path.join(INBOX, f"verify-unfinished-{sha[:8]}.json"),
          {"sha": sha, "at": now(), "verdict": "unfinished", "why": why, "tries": tries, "proved": proved,
           "next": "tried again by the heartbeat" if may_retry(row, sha) else "not tried again: the next push",
           "meaning": "hot/dev at this tip is NOT verified: no revert can have happened for it"})
    say(f"UNFINISHED {sha[:8]}: {why} · hot/dev not verified")


def dispatch():
    fd = try_lock(".verify.lock")
    if fd is None:
        return 0
    normal_qos()
    try:
        reap_dead()
        for _ in range(50):
            if os.path.exists(OFF) or not os.path.exists(PENDING):
                break
            # the land slot: wait for the landing in it to end (landings waiting in line let a queued verify go first)
            t0, rc, g0, turn, asked = time.time(), 75, time.time(), "", 0
            while time.time() - t0 < SLOT_WAIT and not os.path.exists(OFF):
                # Landings first (coordinator 2026-12-04): verify takes a slot nobody wants and gives it up to a landing
                # that starts waiting. Except on its turn (turn_due, 2026-12-08: no tip had been verified for two days of
                # landings): the next free slot is verify's, it keeps it to the end, and landings wait (turn.json).
                if not turn and time.time() - asked > 30:
                    turn, asked = turn_why(), time.time()
                    if turn:
                        turn_note(turn, "waiting", SLOT_WAIT + TURN_MAX)
                        say(f"verify's turn ({turn}): the next free slot is its own, landings wait for it")
                if slot_busy():
                    time.sleep(2); continue
                if not turn and live_waiters():
                    time.sleep(2); continue
                limit = LIMIT_LOADED if load1() > LOAD_HIGH else LIMIT
                if turn:
                    limit = min(limit, TURN_MAX)
                    turn_note(turn, "running", limit + TURN_ROOM)
                g0 = time.time()
                rc = guarded("land-verify", limit, "run", hold=bool(turn))
                if turn and rc == 75:               # refused, nothing ran: still its turn
                    turn_note(turn, "waiting", SLOT_WAIT + TURN_MAX)
                elif turn:
                    write(TURN, dict(read(TURN) or {}, ended=time.time())); turn = ""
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
                unfinished(job["sha"], "the Mac slept during the run: void, no suite result counts" if slept(time.time() - g0, limit + WAIT_ROOM)
                           else f"exit {rc}" + (f" (its {limit // 60} min limit)" if rc == 124 else ""))
                os.remove(RUNNING)
            if os.path.exists(XPENDING) and not os.path.exists(OFF):
                xrc = guarded("verify", XLIMIT, "xct")
                if os.path.exists(XPENDING):
                    x = read(XPENDING) or {}
                    say(f"XCTest of {x.get('sha', '?')[:8]} did not finish (exit {xrc})")
                    os.remove(XPENDING)
    finally:
        t = read(TURN) or {}
        if t and not t.get("ended") and t.get("pid") == os.getpid():
            os.remove(TURN)                         # a turn that never ran (the wait ran out, tests off) holds nobody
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


class OutOfTime(Exception):
    """The run spent its budget before every red had its answer: unfinished, nobody blamed."""


class Budget:
    """What this run may spend, waits left out (LUMINA_VERIFY_BUDGET; none: no limit)."""
    limit, spent = 0, 0

    @classmethod
    def left(cls, want):
        """Seconds a step may take, at most `want`; OutOfTime when there is no room for one."""
        if not cls.limit:
            return want
        n = cls.limit - cls.spent
        if n < 60:
            raise OutOfTime()
        return min(want, n)


def queued_behind(logpath):
    """True while a web_suites.sh run only waits for another run or for the Mac's suite lock: its log ends in that line."""
    try:
        lines = open(logpath, errors="replace").read().splitlines()
    except OSError:
        return False
    return bool(lines) and lines[-1].startswith(("waiting for the suite set", "web_suites: waiting in line"))


def sh(cmd, limit, logpath, env=None, yield_slot=False):
    """cmd → (rc, seconds). yield_slot: holding the land slot, stop at once when a landing starts waiting (rc YIELDED).
    Time spent waiting for another suite set counts for neither the limit nor the seconds (a sleep inside a wait does)."""
    t0, waited, seen = time.time(), 0.0, time.time()
    with open(logpath, "w") as f:
        p = subprocess.Popen(cmd, cwd=VER, stdout=f, stderr=subprocess.STDOUT, env=env or os.environ.copy(),
                             start_new_session=True)
        rc = None
        while rc is None:
            try:
                rc = p.wait(timeout=2)
            except subprocess.TimeoutExpired:
                t = time.time()
                if queued_behind(logpath):
                    waited += min(t - seen, 10)
                seen = t
                over = t - t0 - waited > limit
                if over or (yield_slot and live_waiters()):
                    try:
                        os.killpg(p.pid, signal.SIGTERM)
                        p.wait(timeout=20)
                    except Exception:
                        try: os.killpg(p.pid, signal.SIGKILL)
                        except OSError: pass
                    rc = 124 if over else YIELDED
    secs = round(time.time() - t0 - waited)
    Budget.spent += secs
    return rc, secs


def suites(args, logpath, limit=SUITES_LIMIT):
    """web_suites.sh ARGS → (rc, seconds, {suite: PASS|FAIL}, cut short by its limit)"""
    # Its own guard name (a landing's gate is web-suites-land, someone's --all web-suites); verify holds the land slot, so
    # it runs at full priority and must finish.
    rc, secs = sh(["bash", "Scripts/web_suites.sh", *args], limit, logpath, yield_slot=bool(os.environ.get("LUMINA_VERIFY_IN_SLOT")),
                  env=dict(os.environ, LUMINA_WEB_SUITES_NAME="web-suites-verify", LUMINA_WEB_SUITES_SKIP=SLOT_SKIP))
    res, cut = parse_results(open(logpath, errors="replace").read())
    return rc, secs, res, cut or rc == 124


def lanes_of_tip(tip):
    """The lanes a hot/dev tip's own files take (land_lanes.py)."""
    if not tip.get("base"):
        return None
    r = git("diff", "--name-only", tip["base"], tip["sha"], cwd=VER)
    return land_lanes.lanes_of([f for f in r.stdout.splitlines() if f]) if r.returncode == 0 else None


def selected_by(tip):
    """The suites a tip's files reach (reach()). An empty set: the landing cannot have turned a web suite red."""
    if not tip.get("base"):
        return set()
    if not checkout(tip["sha"]):             # the map as that tip has it (its suites exist there)
        return None
    return reach(tip["base"], tip["sha"])


def reach(a, b, cwd=None):
    """The suites the files that differ between commits a and b reach, in the checkout cwd (VER, at b): ci_changes.py's
    web area, then web_suites.sh's own map (--dry-run FILES), plus Tests/web/<suite>.json data files. None: unknown
    (a commit git cannot find, a map that cannot say), every suite counts."""
    cwd = cwd or VER
    d = git("diff", "--name-only", a, b, cwd=cwd)
    if d.returncode:
        return None
    files = [f for f in d.stdout.splitlines() if f]
    if not files:
        return set()
    flags = subprocess.run(["python3", "Scripts/ci_changes.py", *files], cwd=cwd, capture_output=True, text=True).stdout
    if not re.search(r"(?m)^web=true", flags):
        return set()
    env = {k: v for k, v in os.environ.items() if k != "LUMINA_WEB_SUITES_SKIP"}
    r = subprocess.run(["bash", "Scripts/web_suites.sh", "--dry-run", *files], cwd=cwd, capture_output=True, text=True, env=env)
    if r.returncode:
        return None                          # the map could not say: every suite counts
    sel = set()
    for l in r.stdout.splitlines():
        m = re.match(r"(?:parallel \(-j\d+\)|alone, after):\s*(.*)$", l)
        if m:
            sel.update(m[1].split())
    for f in files:
        m = re.fullmatch(r"Tests/web/([\w.-]+)\.json", f)
        if m and os.path.exists(os.path.join(cwd, "Tests/web", m[1] + ".mjs")):
            sel.add(m[1])
    return sel


# ——— fresh results (2026-12-08: the whole set, ~5,150 suite-seconds, never finished in its limit under load)

def suite_names(cwd=None):
    """Every suite web_suites.sh knows at the checkout, minus the timing ones (SLOT_SKIP); None if it cannot say."""
    r = subprocess.run(["bash", "Scripts/web_suites.sh", "--list"], cwd=cwd or VER, capture_output=True, text=True)
    if r.returncode:
        return None
    skip = set(SLOT_SKIP.split())
    return {l.split()[0] for l in r.stdout.splitlines() if l.strip() and l.split()[0] not in skip}


def stale(names, fresh, reach_from, t):
    """Which suites a tip must run (pure; Tests/loop/verify_rules_test.py). names: the tip's suites; fresh: {suite:
    {sha, at}}, where each last passed; reach_from(sha) → the suites the files changed from sha to the tip reach (None:
    every one); t: now. A pass carries to this tip when nothing changed since reaches its suite and it is under FRESH_MAX
    old; a red, a new suite and an expired pass run. → (run: sorted names, reused: {suite: sha it passed at})"""
    run, reused, cache = [], {}, {}
    for n in sorted(names):
        f = fresh.get(n) or {}
        if not f.get("sha") or t - float(f.get("at") or 0) > FRESH_MAX:
            run.append(n)
            continue
        if f["sha"] not in cache:
            cache[f["sha"]] = reach_from(f["sha"])
        r = cache[f["sha"]]
        if r is None or n in r:
            run.append(n)
        else:
            reused[n] = f["sha"]
    return run, reused


def fresh_after(fresh, res, sha, t):
    """fresh.json after a run (pure): a PASS is fresh at sha, a FAIL forgets the suite, the rest stay as they were."""
    out = dict(fresh)
    for n, v in res.items():
        if v == "PASS":
            out[n] = {"sha": sha, "at": t}
        elif v == "FAIL":
            out.pop(n, None)
    return out


def record_fresh(res, sha):
    """Keep what a run (finished or not) proved: the next try or tip runs only the rest. → passes newly recorded."""
    if not res:
        return 0
    fresh = read(FRESH) or {}
    new = sum(1 for n, v in res.items() if v == "PASS" and (fresh.get(n) or {}).get("sha") != sha)
    write(FRESH, fresh_after(fresh, res, sha, time.time()))
    return new


def cmd_seed(sha, logpath):
    """By hand: keep the passes a finished or cut-short web_suites.sh log proved at sha (a run from before fresh.json)."""
    full = git("rev-parse", "-q", "--verify", sha + "^{commit}", cwd=repo()).stdout.strip()
    if not full:
        print(f"seed: no commit {sha}"); return 2
    res, _ = parse_results(open(logpath, errors="replace").read())
    t = os.path.getmtime(logpath)
    fresh = read(FRESH) or {}
    write(FRESH, fresh_after(fresh, {n: v for n, v in res.items() if v == "PASS"}, full, t))
    print(f"seed: {sum(1 for v in res.values() if v == 'PASS')} passes at {full[:8]} from {logpath}")
    return 0


def nightly_due(hour, last, t):
    """The whole set at night (pure): an hour in NIGHT and no whole run queued or done for WHOLE_GAP."""
    return NIGHT[0] <= hour < NIGHT[1] and t - float(last or 0) > WHOLE_GAP


def nightly(spawn=True):
    """(the heartbeat) Queue hot/dev for the whole set once a night: every suite, no pass carried over."""
    if os.path.exists(OFF):
        return 0
    w, t = read(WHOLE) or {}, time.time()
    if not nightly_due(time.localtime(t).tm_hour, max(float(w.get("at") or 0), float(w.get("queued") or 0)), t):
        return 0
    sha = git("rev-parse", "hot/dev").stdout.strip()
    if not sha:
        return 0
    write(WHOLE, dict(w, queued=t))
    write(PENDING, {"sha": sha, "queued": now(), "all": True})
    say(f"queued {sha[:8]} for the nightly whole set")
    if spawn:
        spawn_dispatch()
    return 0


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


class Yielded(Exception):
    """A landing started waiting while the run held the land slot."""


def bisect(suite, tips, out):
    """The first tip where `suite` fails (tips[-1] is known to fail; the baseline before tips[0] passed it); None when
    a step gave no result for it (cut short): no blame on a guess."""
    lo, hi = 0, len(tips) - 1
    while lo < hi:
        mid = (lo + hi) // 2
        checkout(tips[mid]["sha"])
        rc, _, res, _ = suites(["--only", suite, "-j2"], os.path.join(out, f"bisect-{suite}-{tips[mid]['sha'][:8]}.log"),
                               Budget.left(SUITES_LIMIT))
        if rc == YIELDED:
            raise Yielded()
        if suite not in res:
            return None
        if res[suite] == "FAIL":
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
                busy = busy or r.get("name") in LAND_SLOTS or r.get("name", "").startswith("web-suites-land")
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


def revert(tip, why, out, undo=None):
    """Under the landings' short ff lock (land_lanes.ff_lock): see _revert."""
    try:
        with land_lanes.ff_lock():
            return _revert(tip, why, out, undo)
    except TimeoutError as e:
        return None, str(e)


def _revert(tip, why, out, undo=None):
    """Inside the land slot (test_guard --name land): the reverse of tip's landing on the current hot/dev, ff, push.
    undo: a watch row (decide()): tip is the loop's revert of that landing, and taking it back restores the landing."""
    land = landing_row(tip["sha"]) if not undo else {"branch": undo.get("branch") or "?", "by": undo.get("by", ""),
                                                      "area": undo.get("area", "")}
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
        if undo:
            msg = (f"Loop undo: restore {branch}'s landing {undo['landing'][:8]} (its revert {tip['sha'][:8]} left {why})\n\n"
                   f"verify.py: every suite the revert was for stayed red without the landing, so the landing was not their\n"
                   f"cause. It is never reverted for them again; an issue tracks the red.\n\n"
                   f"Lumina-Undoes: {tip['sha']}\nLumina-Restores: {undo['landing']}\n")
        else:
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
        row = {"sha": rev, "base": cur, "branch": "loop-undo" if undo else "loop-revert", "by": "verify",
               "area": land.get("area", ""), "at": now(), "why": why}
        row.update({"undo_of": tip["sha"], "restores": undo["landing"]} if undo else
                   {"revert_of": tip["sha"], "reverted_branch": branch})
        f.write(json.dumps(row) + "\n")
    return rev, pushed


def cmd_revert(sha, base, why, out, undo=None):
    """Entry inside the guard: prints the result as JSON on the last line."""
    rev, info = revert({"sha": sha, "base": base}, why, out, json.loads(undo) if undo else None)
    print(json.dumps({"rev": rev, "info": info}))
    return 0 if rev else 1


def revert_in_slot(tip, why, out, undo=None):
    return revert(tip, why, out, undo)      # the ff lock is all a revert needs (lanes, 2026-12-04)


def _revert_guarded(tip, why, out, undo=None):
    """(before the lanes) the revert in its own "land" guard; kept for `verify.py revert` by hand."""
    if not wait_land_slot():
        return None, "the land slot stayed busy 30 min"
    p = subprocess.run(["/usr/bin/python3", guard_script(), "run", "--quiet", "--name", "land", "--limit", "600", "--",
                        "/usr/bin/python3", os.path.abspath(__file__), "revert", tip["sha"], tip["base"], why, out,
                        *([json.dumps(undo)] if undo else [])],
                       capture_output=True, text=True, cwd=LOOP)
    try:
        j = json.loads(p.stdout.strip().splitlines()[-1])
        return j["rev"], j["info"]
    except Exception:
        return None, f"revert run exit {p.returncode}: {(p.stdout + p.stderr).strip()[-200:]}"


# ——— one run

def requeue(sha, secs, where=""):
    """A landing came: back in the queue (a newer pushed sha replaces it there)."""
    if not os.path.exists(PENDING):
        os.replace(RUNNING, PENDING)
    else:
        os.remove(RUNNING)
    say(f"run {sha[:8]} yielded to a landing{where} after {secs} s")
    return YIELDED


def out_of_time(sha, note, out, new, proved, where):
    """No time left to find who turned `new` red: unfinished, nobody blamed, the passes kept for the next try."""
    note["verdict"] = "unfinished"
    note["why"] = f"out of time {where}: {', '.join(new)[:300]} red, nobody blamed, {proved} new passes kept"
    unfinished(sha, note["why"], proved)
    return finish(sha, note, out, None)


def cmd_run():
    if not os.path.exists(PENDING):
        return 0
    os.replace(PENDING, RUNNING)
    job = read(RUNNING)
    sha, t0 = job["sha"], time.time()
    out = os.path.join(RUNS, sha[:8])
    os.makedirs(out, exist_ok=True)
    job.update(started=now(), pid=os.getpid()); write(RUNNING, job)
    was_bg, band = normal_qos(), low_qos()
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
    load = load1()
    hot = load > LOAD_HIGH
    jobs = "-j2" if hot or (free is not None and free < 25) else "-j4"
    wlimit = WEB_LIMIT_LOADED if hot else WEB_LIMIT
    budget = int(os.environ.get("LUMINA_VERIFY_BUDGET") or 0)   # the guard's limit: leave room for the reruns
    Budget.limit, Budget.spent = budget, 0
    if budget:
        wlimit = max(600, min(wlimit, budget - BUDGET_SLACK))
    whole = bool(job.get("all"))
    names = suite_names()
    if names is None:
        run, reused = None, {}
    else:
        run, reused = stale(names, {} if whole else (read(FRESH) or {}), lambda a: reach(a, sha), time.time())
    say(f"run {sha[:8]}: " + ("every suite (web_suites.sh --list failed)" if run is None else
                              f"{len(run)} of {len(names)} suites to run, {len(reused)} passed at earlier tips"
                              + (" (the nightly whole set)" if whole else "")))
    log_ = os.path.join(out, "web_suites.log")
    if run == []:
        rc, secs, res, cut = 0, 0, {}, False
        open(log_, "w").write(f"verify: every suite passed at an earlier tip and nothing since reaches it ({len(reused)})\n")
    else:
        sel = ["--all"] if run is None else ["--only", ",".join(run)]
        rc, secs, res, cut = suites([*sel, "--limit", str(wlimit), jobs], log_, wlimit + 60)
    if not slept(secs, wlimit + 60):
        proved = record_fresh(res, sha)      # what this run proved stays proved, finished or not
    else:
        proved = 0
    if rc == YIELDED:
        return requeue(sha, secs)
    res_all = {**{n: "PASS" for n in reused}, **res}
    fails = {n for n, v in res.items() if v == "FAIL" and n not in KNOWN_RED}
    note = {"sha": sha, "short": sha[:8], "at": now(), "baseline": bsha, "load": round(load, 1), "jobs": jobs, "qos": (band or "normal") + (" (was background)" if was_bg else ""),
            "suites": {"exit": rc, "seconds": secs, "pass": sum(1 for v in res_all.values() if v == "PASS"), "fail": sorted(fails),
                       "ran": len(res), "to_run": None if run is None else len(run), "reused": len(reused), "whole": whole,
                       "log": log_}}
    if slept(secs, wlimit + 60):           # the Mac slept under it (2026-12-07: 669 min for a 30 min limit, "13 red")
        note["suites"].update(fail=[], void=True)
        note.update(verdict="unfinished", why=f"the Mac slept during the run ({secs // 60} min for a {wlimit // 60} min limit): "
                                               "void, no suite result counts")
        unfinished(sha, note["why"])
        return finish(sha, note, out, None)
    if rc in (75, 124) or (run != [] and not res) or cut:
        note["verdict"] = "unfinished"
        note["why"] = (f"web_suites.sh exit {rc}" + (f" (cut short by its {wlimit // 60} min limit)" if cut or rc == 124 else "")
                       + f", {len(res)} of {len(run) if run is not None else 'every'} suites reported, {proved} new passes kept")
        unfinished(sha, note["why"], proved)
        return finish(sha, note, out, None)
    if band and fails - bfail:             # a red here is the Mac's doing as likely as the code's: nobody is blamed for it
        note["verdict"] = "unfinished"
        note["why"] = (f"macOS held the run at {band} priority, where timing suites fail by themselves: {len(fails - bfail)} new red "
                       f"count for nothing ({', '.join(sorted(fails - bfail))[:300]}), {proved} new passes kept")
        unfinished(sha, note["why"], proved)
        return finish(sha, note, out, None)
    if whole:
        write(WHOLE, dict(read(WHOLE) or {}, at=time.time(), sha=sha, suites=len(res)))
    if "verified" not in base:             # a baseline verify.py never wrote (land.sh's, by hand): this run seeds it
        note.update(verdict="seeded", why=f"baseline {bsha[:8] or 'none'} was not verify's; nothing reverted")
        return finish(sha, note, out, {"sha": sha, "at": now(), "failed": sorted(fails), "verified": sha,
                                       "pardoned": base.get("pardoned") or {}})
    new = sorted(fails - bfail)
    flaky, unconfirmed, under = [], [], []
    if new:                                  # once more: only a second FAIL counts
        try:
            Budget.left(0)
        except OutOfTime:
            return out_of_time(sha, note, out, new, proved, "before the rerun")
        tout = timed_out(open(os.path.join(out, "web_suites.log"), errors="replace").read()) & set(new)
        rest = [n for n in new if n not in tout]
        again, alone, tout2, rload, asecs = {}, {}, set(), load1(), 0
        if rest:
            arc, s1, again, _ = suites(["--only", ",".join(rest), "-j2"], os.path.join(out, "again.log"), Budget.left(WEB_LIMIT + 60))
            asecs += s1
            if arc == YIELDED:
                return requeue(sha, secs + asecs, " in the rerun")
        if tout:                             # out of time: once more, alone, one at a time
            try:
                arc, s2, alone, _ = suites(["--only", ",".join(sorted(tout)), "-j1"], os.path.join(out, "again-alone.log"),
                                           Budget.left(WEB_LIMIT + 60))
            except OutOfTime:
                return out_of_time(sha, note, out, new, proved, "in the rerun")
            asecs += s2
            if arc == YIELDED:
                return requeue(sha, secs + asecs, " in the rerun")
            rload = max(rload, load1())
            tout2 = timed_out(open(os.path.join(out, "again-alone.log"), errors="replace").read())
        new, flaky, unconfirmed, under = classify_reruns(new, tout, again, alone, tout2, rload)
        note["suites"]["rerun_load"] = round(rload, 1)
    note["suites"].update(new=new, flaky=flaky, unconfirmed=unconfirmed, timed_out_under_load=under)
    # XCTest for the Swift the range changed: after the slot (verify.py xct), so landings do not wait for a build
    files = [f for f in git("diff", "--name-only", bsha, sha).stdout.splitlines() if f] if bsha else []
    if files:
        write(XPENDING, {"sha": sha, "base": bsha, "out": out, "files": files})
    note["xctest"] = "after the slot" if files else None
    # who is to blame (decide(): the loop's own commits never, a landing only for suites its files reach, a revert that
    # fixed nothing is undone)
    tips = [dict(t, branch=landing_row(t["sha"]).get("branch") or "?") for t in tips_since(bsha, sha)] if new else []

    def first_red(s):
        return tips[0] if len(tips) == 1 else (bisect(s, tips, out) if tips else None)

    try:
        dec = decide(base, new, first_red, selected_by, lanes=lanes_of_tip)
    except Yielded:
        checkout(sha)
        if os.path.exists(XPENDING):
            os.remove(XPENDING)              # the re-queued run writes it again
        return requeue(sha, round(time.time() - t0), " in the bisect")
    except OutOfTime:
        checkout(sha)
        return out_of_time(sha, note, out, new, proved, "in the bisect")
    checkout(sha)
    reverted, kept, undone = [], [], []
    for w in dec["undo"]:                    # newest revert first
        why = ", ".join(w["still"]) + " still red without it"
        rev, info = revert_in_slot({"sha": w["revert"], "base": w["revert_base"]}, why, out, undo=w)
        area = w.get("area") if w.get("area") in issue.AREAS else "native"
        i = issue.add(area, f"{', '.join(w['still'])} red with and without {w['landing'][:8]} ({w.get('branch', '?')}): "
                      + (f"its revert undone in {rev[:8]}" if rev else f"undoing its revert failed: {info}"),
                      steps=f"bash Scripts/web_suites.sh --only {','.join(w['still'])}", evidence=out, found_by="verify",
                      owner="coordinator", tags=["revert-undone", "regression"], sha=rev or "")
        undone.append({"landing": w["landing"], "revert": w["revert"], "undo": rev, "why": w["still"], "info": info,
                       "issue": i["id"]})
        say(f"undid revert {w['revert'][:8]} of {w['landing'][:8]} ({w.get('branch')}): {why} · "
            + (f"{rev[:8]} · {info}" if rev else f"FAILED: {info}") + f" · {i['id']}")
    for w in dec["stands"]:
        i = issue.add(w.get("area") if w.get("area") in issue.AREAS else "native",
                      f"{', '.join(w['still'])} still red after reverting {w['landing'][:8]} ({w.get('branch', '?')})",
                      steps=f"bash Scripts/web_suites.sh --only {','.join(w['still'])}", evidence=out, found_by="verify",
                      owner="coordinator", tags=["regression", "unreverted"])
        kept.append({"landing": w["landing"], "why": w["still"], "error": "red with and without it; its revert stands", "issue": i["id"]})
    order = [t["sha"] for t in tips]
    for c in sorted(dec["culprits"].values(), key=lambda c: -order.index(c["tip"]["sha"])):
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
                             "revert_base": git("rev-parse", rev + "^").stdout.strip(), "area": land.get("area", ""),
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
    if dec["unblamed"]:
        names = sorted(dec["unblamed"])
        i = issue.add("native", f"web suites red at {sha[:8]}, no landing reverted: {', '.join(names)}",
                      steps=f"bash Scripts/web_suites.sh --only {','.join(names)}" + "\n" +
                            "\n".join(f"{s}: {dec['unblamed'][s]}" for s in names),
                      evidence=out, found_by="verify", owner="coordinator", tags=["regression", "unreverted"])
        kept.append({"landing": None, "why": names, "error": dec["unblamed"], "issue": i["id"]})
    note.update(reverted=reverted, undone=undone, unreverted=kept)
    note["verdict"] = "reverted" if reverted else ("undone" if undone else ("red" if kept else "green"))
    # the baseline: what is red now, minus what a revert took away; the new reverts are checked on the next run
    gone = {s for r in reverted for s in r["why"]}
    moved = reverted or any(u["undo"] for u in undone)
    tip_now = git("rev-parse", "hot/dev").stdout.strip() if moved else sha
    watch = [{k: r[k] for k in ("landing", "revert", "revert_base", "branch", "by", "area", "why")} for r in reverted]
    newbase = {"sha": tip_now, "at": now(), "failed": sorted(fails - gone), "verified": sha, "watch": watch,
               "pardoned": dec["pardoned"]}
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
    if note["verdict"] != "unfinished":      # unfinished() wrote it, with the tries
        write(LAST, {"sha": sha, "at": now(), "verdict": note["verdict"]})
    try: os.remove(RUNNING)
    except OSError: pass
    s = note.get("suites", {})
    say(f"{sha[:8]} {note['verdict']} in {note['minutes']} min · suites {s.get('pass', 0)} pass, {len(s.get('fail', []))} red"
        + (f", new {','.join(s['new'])}" if s.get("new") else "") + (f", flaky {','.join(s['flaky'])}" if s.get("flaky") else "")
        + (f", unconfirmed {','.join(s['unconfirmed'])}" if s.get("unconfirmed") else "")
        + (f", out of time under load (not reverted) {','.join(s['timed_out_under_load'])}" if s.get("timed_out_under_load") else "")
        + "".join(f" · undid revert {u['revert'][:8]} of {u['landing'][:8]}" for u in note.get("undone", []) if u.get("undo"))
        + "".join(f" · reverted {r['landing'][:8]} in {r['revert'][:8]}" for r in note.get("reverted", []))
        + (f" · not blamed: {', '.join(k['why'] if isinstance(k['why'], str) else ','.join(k['why']) for k in note.get('unreverted', []) if k.get('landing') is None)}"
           if any(k.get("landing") is None for k in note.get("unreverted", [])) else ""))
    return 0


def cmd_xct():
    """After the slot: the XCTest classes ci_changes.py picks for the files the verified range changed. Red: the one
    landing in the range that changed Swift is reverted (in the slot); otherwise an issue."""
    x = read(XPENDING)
    if not x:
        return 0
    sha, bsha, out = x["sha"], x.get("base", ""), x["out"]
    normal_qos()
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
        tips = [t for t in tips if landing_row(t["sha"]).get("branch") not in LOOP_BRANCHES]   # never the loop's own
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
    fresh, w = read(FRESH) or {}, read(WHOLE) or {}
    young = sum(1 for f in fresh.values() if time.time() - float(f.get("at") or 0) <= FRESH_MAX)
    print(f"fresh: {young} suites passed within {FRESH_MAX // 3600} h ({len({f.get('sha') for f in fresh.values()})} tips)")
    print("whole: " + (f"{str(w.get('sha', ''))[:8]} at {time.strftime('%Y-%m-%d %H:%M', time.localtime(w['at']))}" if w.get("at") else "never")
          + (f", queued {time.strftime('%Y-%m-%d %H:%M', time.localtime(w['queued']))}" if w.get("queued") else ""))
    return 0


if __name__ == "__main__":
    a = sys.argv[1:]
    cmd = a[0] if a else ""
    if cmd == "kick": sys.exit(kick(a[1] if len(a) > 1 else None))
    if cmd == "dispatch": sys.exit(dispatch())
    if cmd == "run": sys.exit(cmd_run())
    if cmd == "xct": sys.exit(cmd_xct())
    if cmd == "status": sys.exit(cmd_status())
    if cmd == "nightly": sys.exit(nightly())
    if cmd == "seed" and len(a) == 3: sys.exit(cmd_seed(a[1], a[2]))
    if cmd == "revert" and len(a) in (5, 6): sys.exit(cmd_revert(*a[1:]))
    if cmd == "once" and len(a) > 1:
        kick(git("rev-parse", a[1]).stdout.strip(), spawn=False)
        sys.exit(dispatch())
    sys.exit(__doc__)
