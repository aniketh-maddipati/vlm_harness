#!/usr/bin/env python3
"""The loop's validator: every new hot/dev sha gets one bounded run on its own checkout, then a scoreboard
row and an inbox file for the live-loop worker and the coordinator.

  validator.py install [--dry-run]   copy itself to ~/LuminaEvidence/loop/bin and load the launchd agent
                                     com.lumina.loop.validator (WatchPaths on hot/dev's ref and reflog: no polling)
  validator.py uninstall             unload it and remove the plist
  validator.py kick                  what launchd runs on a hot/dev change: queue the newest sha (a newer one
                                     replaces a queued one, never stacks) and start the dispatcher if none runs
  validator.py dispatch              one at a time (flock): for each queued sha, one guarded run
                                     (test_guard --name validator --screen, whole-run limit LIMIT s;
                                     waits up to LOCK_WAIT s for the screen, never retries a refused run)
  validator.py run                   (inside the guard) take the queued sha and validate it
  validator.py status                queue, dispatcher, last result
  validator.py once SHA              queue SHA and dispatch now, in the foreground (dry runs, by hand)
  validator.py ensure [WHO]          the agents as hot/dev has them: loop/bin and the plists, reloading what differs
                                     (land.sh after a push, verify.py after a revert, kick, heartbeat; inbox/agents-reloaded-*)
  validator.py heartbeat             (launchd com.lumina.loop.heartbeat, every 5 min) landings waiting and nothing landed
                                     for 20 min → inbox/stalled-<time>.json with the reason (once per 20 min)
  validator.py devwatch              (launchd com.lumina.dev.watch, at login, KeepAlive) after a reboot inbox/rebooted-<time>.json;
                                     waits while another dev.sh holds its lock, then runs dev.sh --watch on the hot checkout

A run, in ~/Library/Caches/com.lumina.dev/validate (a detached worktree; the hot checkout is never touched):
  probe.sh smoke · probe.sh screens · probe.sh app on ~/LuminaEvidence/fixtures (only FAILs outside APP_KNOWN_RED, main's
  red list, count; each new one is an issue for the lander) · each Tools/loop/metrics/*.sh OUTDIR (writes OUTDIR/<name>.json: prosim,
  speed, …; skipped when none exist) · the planner's newest held-out eval from ~/LuminaEvidence/ask-planner.
  Never LUMINA_LONG. ~/LuminaEvidence/.tests-off stops it all (kick queues nothing, the guard refuses);
  `bash Scripts/stop_tests.sh` stops a run and the dispatcher and clears the queue.
Out: loop/runs/<sha8>/ (logs, result.json) · loop/scoreboard.jsonl (Scripts/scoreboard.py) ·
     loop/inbox/<sha8>.json (verdict, who landed it, what changed, failures) · loop/validator.log.
LUMINA_LOOP_DIR moves the loop folder (dry runs).
"""
import fcntl, glob, json, os, plistlib, re, shutil, signal, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import issue, scoreboard

HOME = os.path.expanduser("~")
LOOP = issue.LOOP
EVIDENCE = os.path.join(HOME, "LuminaEvidence")
OFF = os.path.join(os.environ.get("LUMINA_GUARD_DIR") or EVIDENCE, ".tests-off")
HOT = os.environ.get("LUMINA_HOT_DIR") or os.path.join(HOME, "Library/Caches/com.lumina.dev/hot")
VAL = os.environ.get("LUMINA_VALIDATE_DIR") or os.path.join(HOME, "Library/Caches/com.lumina.dev/validate")
QUEUE = os.path.join(LOOP, "queue")
PENDING, RUNNING, LAST = (os.path.join(QUEUE, n) for n in ("pending.json", "running.json", "last.json"))
INBOX, RUNS = os.path.join(LOOP, "inbox"), os.path.join(LOOP, "runs")
LABEL = "com.lumina.loop.validator"
PLIST = os.path.join(HOME, "Library/LaunchAgents", LABEL + ".plist")
LIMIT = int(os.environ.get("LUMINA_VALIDATOR_LIMIT", "3600"))      # the whole run
MEM_FREE_MIN, MEM_WAIT = 20, 900       # heavy runs wait (bounded) while under 20 % of memory is free
HEART_LABEL, DEV_LABEL = "com.lumina.loop.heartbeat", "com.lumina.dev.watch"
# Automatic Tinker rounds of the ask planner (owner-approved 2026-12-03; dev Mac only, text only, never app users' asks):
# hot/dev's Tools/ask-planner/round_watch.sh, one pass each time ~/LuminaEvidence/asks changes. Its scope lives in
# round.py / round_watch.sh: ≥ 50 rows, ≤ $5 a round, held-out asks refused, a stop for good at $50 (rounds/STOPPED).
ROUNDS_LABEL = "com.lumina.loop.rounds"
ROUNDS_OFF = os.path.join(LOOP, "rounds.off")
ASKS = os.path.join(HOME, "LuminaEvidence/asks")
# SigLIP 2 for Lumina Dev's image asks (Debug only, never the app or the Release Core ML path): hot/dev's
# Tools/vision-router/siglip_server.py on 127.0.0.1:1236 from ~/LuminaEvidence/venv-siglip, the model from the local
# Hugging Face cache only (HF_HUB_OFFLINE). Kept up by launchd; the heartbeat checks it answers.
SIGLIP_LABEL, SIGLIP_PORT = "com.lumina.siglip", 1236
SIGLIP_PY = os.path.join(EVIDENCE, "venv-siglip/bin/python")
SIGLIP_LOG = os.path.join(LOOP, "siglip.log")
DEV_LOG = os.path.join(HOME, "Library/Caches/com.lumina.dev/hot-watch.log")   # one line per hot/dev push
STALL_MIN = 5            # no landing and no word from the slot holder's suites for this long: stalled
STALL_NOTE_MIN = 20      # at most one stalled note this often
LOCK_WAIT = int(os.environ.get("LUMINA_VALIDATOR_LOCK_WAIT", "1800"))  # waiting for the screen, in the queue
STEPS = [("smoke", ["bash", "Scripts/probe.sh", "smoke"], 1200),    # first build of the probe in a fresh checkout
         ("screens", ["bash", "Scripts/probe.sh", "screens"], 900)]
METRIC_LIMIT = 900
# probe.sh app on the fixtures: only FAILs outside main's red list count (coordinator, 2026-12-03).
APP_FIXTURES = os.path.join(EVIDENCE, "fixtures")
APP_KNOWN_RED = {"app-smoke", "app-session", "app-xmp-lightroom", "app-rename-mid-cull"}


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def log(text):
    os.makedirs(LOOP, exist_ok=True)
    with open(os.path.join(LOOP, "validator.log"), "a") as f:
        f.write(f"{now()} {text}\n")


def git(*args, cwd=HOT):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True)


def repo():
    common = git("rev-parse", "--git-common-dir").stdout.strip()
    return os.path.dirname(os.path.abspath(os.path.join(HOT, common)))


def read(path):
    try:
        return json.load(open(path))
    except Exception:
        return None


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    json.dump(data, open(tmp, "w"), indent=1, ensure_ascii=False)
    os.replace(tmp, path)


def try_lock(name):
    os.makedirs(LOOP, exist_ok=True)
    fd = os.open(os.path.join(LOOP, name), os.O_RDWR | os.O_CREAT, 0o644)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return fd
    except OSError:
        os.close(fd)
        return None


def mem_free():
    r = subprocess.run(["memory_pressure", "-Q"], capture_output=True, text=True)
    m = re.search(r"free percentage: (\d+)%", r.stdout)
    return int(m[1]) if m else None


def wait_memory(who):
    """Heavy runs wait while under MEM_FREE_MIN % is free, at most MEM_WAIT s; returns the free % they start at."""
    t0, said = time.time(), False
    while True:
        free = mem_free()
        if free is None or free >= MEM_FREE_MIN or time.time() - t0 > MEM_WAIT:
            if said: log(f"{who}: memory {free}% free after {round(time.time() - t0)} s, starting")
            return free
        if not said: log(f"{who}: memory {free}% free (< {MEM_FREE_MIN}), waiting up to {MEM_WAIT} s"); said = True
        time.sleep(15)


# ——— launchd

BIN_FILES = ("validator.py", "verify.py", "issue.py", "scoreboard.py", "land_lanes.py")


def plists(env):
    os.makedirs(ASKS, exist_ok=True)                 # launchd watches it
    bin_dir = os.path.join(LOOP, "bin")
    r = repo()
    watch = [os.path.join(r, ".git/logs/refs/heads/hot/dev"), os.path.join(r, ".git/refs/heads/hot")]
    log_ = os.path.join(LOOP, "launchd.log")
    return [
        (LABEL, {"Label": LABEL, "ProgramArguments": ["/usr/bin/python3", os.path.join(bin_dir, "validator.py"), "kick"],
                 "WatchPaths": watch, "RunAtLoad": False, "AbandonProcessGroup": True, "ThrottleInterval": 5,
                 # Interactive: everything the kick starts (the validator's probe, verify) inherits it, and nothing it starts
                 # can leave it. Background held the probe page to one frame per ~200 ms (206–211 ms on selftest key / large
                 # view; 15–16 ms from a terminal); Standard still clamps to utility QoS (proc_pid_rusage, 2026-12-14), where
                 # the timing suites fail on time: ten red twice at a commit whose own gate had passed them
                 "ProcessType": "Interactive", "EnvironmentVariables": env, "StandardOutPath": log_, "StandardErrorPath": log_}),
        (HEART_LABEL, {"Label": HEART_LABEL, "ProgramArguments": ["/usr/bin/python3", os.path.join(bin_dir, "validator.py"), "heartbeat"],
                       # Interactive too: it starts verify again after an unfinished try (a few ms of work otherwise)
                       "StartInterval": 300, "RunAtLoad": False, "ProcessType": "Interactive", "EnvironmentVariables": env,
                       "StandardOutPath": log_, "StandardErrorPath": log_}),
        (DEV_LABEL, {"Label": DEV_LABEL, "ProgramArguments": ["/usr/bin/python3", os.path.join(bin_dir, "validator.py"), "devwatch"],
                     "RunAtLoad": True, "KeepAlive": True, "ThrottleInterval": 30, "ProcessType": "Interactive", "EnvironmentVariables": env,
                     "StandardOutPath": DEV_LOG, "StandardErrorPath": DEV_LOG}),
        # Off switches before anything runs: loop/rounds.off, .tests-off (the script checks them again, and STOPPED).
        (ROUNDS_LABEL, {"Label": ROUNDS_LABEL, "ProgramArguments": ["/bin/sh", "-c",
                        f"[ -e '{ROUNDS_OFF}' ] || [ -e '{OFF}' ] || [ ! -f '{os.path.join(HOT, 'Tools/ask-planner/round_watch.sh')}' ] "
                        f"|| exec /bin/bash '{os.path.join(HOT, 'Tools/ask-planner/round_watch.sh')}'"],
                        "WatchPaths": [ASKS], "RunAtLoad": False, "ThrottleInterval": 60, "ProcessType": "Background",
                        "EnvironmentVariables": env, "StandardOutPath": os.path.join(LOOP, "rounds.log"),
                        "StandardErrorPath": os.path.join(LOOP, "rounds.log")}),
        # Loopback only (the server binds 127.0.0.1). No venv or script: exit 0, stays down (SuccessfulExit false).
        # Something already answering on the port (a hand-started server): wait 5 min, then look again.
        (SIGLIP_LABEL, {"Label": SIGLIP_LABEL, "ProgramArguments": ["/bin/sh", "-c",
                        f"S='{os.path.join(HOT, 'Tools/vision-router/siglip_server.py')}'; [ -x '{SIGLIP_PY}' ] && [ -f \"$S\" ] || exit 0; "
                        f"curl -s -m 3 -o /dev/null http://127.0.0.1:{SIGLIP_PORT}/health && {{ sleep 300; exit 1; }}; "
                        f"exec '{SIGLIP_PY}' \"$S\" {SIGLIP_PORT}"],
                        "RunAtLoad": True, "KeepAlive": {"SuccessfulExit": False}, "ThrottleInterval": 30, "Nice": 10,
                        "LowPriorityIO": True, "EnvironmentVariables": dict(env, HF_HUB_OFFLINE="1", PYTHONUNBUFFERED="1"),
                        "StandardOutPath": SIGLIP_LOG, "StandardErrorPath": SIGLIP_LOG}),
    ]


def shell_env():
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin:/usr/sbin:/sbin"), "HOME": HOME, "LANG": "en_US.UTF-8"}
    for k in ("PYENV_ROOT", "NVM_DIR", "DEVELOPER_DIR"):
        if os.environ.get(k): env[k] = os.environ[k]
    if os.environ.get("LUMINA_LOOP_DIR"): env["LUMINA_LOOP_DIR"] = LOOP
    return env


def load(label, pl, detached=False):
    """(Re)loads one agent. detached: from inside that agent's own job, by a process of its own a moment later."""
    uid, path = os.getuid(), os.path.join(HOME, "Library/LaunchAgents", label + ".plist")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    plistlib.dump(pl, open(path, "wb"))
    cmd = f"launchctl bootout gui/{uid}/{label} 2>/dev/null; launchctl bootstrap gui/{uid} '{path}'"
    if detached:
        subprocess.Popen(["/bin/sh", "-c", "sleep 2; " + cmd], start_new_session=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    return subprocess.run(["/bin/sh", "-c", cmd], capture_output=True).returncode == 0


def cmd_install(dry):
    bin_dir = os.path.join(LOOP, "bin")
    env = shell_env()
    pls = plists(env)
    print(f"bin: {bin_dir} ({' '.join(BIN_FILES)})\nagents: {', '.join(l for l, _ in pls)}")
    if dry:
        for _, pl in pls: print(plistlib.dumps(pl).decode())
        return 0
    os.makedirs(bin_dir, exist_ok=True)
    for n in BIN_FILES:
        shutil.copy2(os.path.join(HERE, n), os.path.join(bin_dir, n))
    for label, pl in pls:
        if not load(label, pl):
            print(f"launchctl bootstrap {label} failed")
            return 1
        print(f"loaded {label}" + ("  (tests are OFF: kicks queue nothing until the user turns them on)" if label == LABEL and os.path.exists(OFF) else ""))
    return 0


def cmd_ensure(who):
    """The agents as hot/dev has them: loop/bin equal to the hot checkout's Scripts, each plist as plists() writes it
    (with the environment it was installed with); whatever differs is copied and reloaded, and said once in the inbox
    (agents-reloaded-<time>.json). land.sh runs it after a push, verify.py after a revert, the heartbeat every 5 min,
    the validator's kick on every hot/dev move."""
    bin_dir = os.path.join(LOOP, "bin")
    if not os.path.isdir(bin_dir):
        return 0                                     # never installed here: nothing to keep up to date
    changed = []
    for n in BIN_FILES:
        src, dst = os.path.join(HOT, "Scripts", n), os.path.join(bin_dir, n)
        try:
            if os.path.exists(src) and (not os.path.exists(dst) or open(src, "rb").read() != open(dst, "rb").read()):
                shutil.copy2(src, dst + ".new"); os.replace(dst + ".new", dst)
                changed.append(n)
        except OSError as e:
            log(f"ensure: loop/bin/{n} not updated: {e}")
    try:
        env = plistlib.load(open(PLIST, "rb")).get("EnvironmentVariables") or shell_env()
    except Exception:
        env = shell_env()
    inside = os.environ.get("XPC_SERVICE_NAME", "")
    # The plists come from hot/dev's validator.py, not this (maybe older) copy.
    try:
        r = subprocess.run(["/usr/bin/python3", "-c", "import json,sys,plistlib; sys.path.insert(0, sys.argv[1]); import validator as v; "
                            "print(json.dumps([[l, plistlib.dumps(p).decode()] for l, p in v.plists(json.loads(sys.argv[2]))]))",
                            os.path.join(HOT, "Scripts"), json.dumps(env)], capture_output=True, text=True, timeout=30)
        pls = [(l, plistlib.loads(x.encode())) for l, x in json.loads(r.stdout)]
    except Exception as e:
        log(f"ensure ({who}): hot/dev's plists not read ({type(e).__name__}); agents left as they are")
        pls = []
    for label, pl in pls:
        path = os.path.join(HOME, "Library/LaunchAgents", label + ".plist")
        have = open(path, "rb").read() if os.path.exists(path) else b""
        if have != plistlib.dumps(pl):
            load(label, pl, detached=(inside == label))
            changed.append(label)
    if changed:
        sha = git("rev-parse", "--short=8", "hot/dev").stdout.strip()
        at = time.strftime("%Y%m%d-%H%M%S")
        write(os.path.join(INBOX, f"agents-reloaded-{at}-{who}.json"), {"at": now(), "by": who, "hot": sha, "changed": changed})
        log(f"ensure ({who}): agents reloaded at {sha}: {', '.join(changed)}")
    return 0


def cmd_uninstall():
    for label in (LABEL, HEART_LABEL, DEV_LABEL, ROUNDS_LABEL, SIGLIP_LABEL):   # bootout stops the dev watcher's dev.sh too
        subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{label}"], capture_output=True)
        path = os.path.join(HOME, "Library/LaunchAgents", label + ".plist")
        if os.path.exists(path): os.remove(path)
        print(f"unloaded {label}")
    return 0


# ——— restarts and heartbeat

def boot_time():
    r = subprocess.run(["sysctl", "-n", "kern.boottime"], capture_output=True, text=True).stdout
    m = re.search(r"sec = (\d+)", r)
    return int(m[1]) if m else 0


def cmd_devwatch():
    """launchd, at login and whenever dev.sh ends: note a reboot once, then keep one dev.sh --watch on the hot checkout."""
    bt, seen = boot_time(), read(os.path.join(LOOP, "boot.json")) or {}
    if bt and seen.get("boot") != bt:
        if seen.get("boot"):
            at = time.strftime("%Y%m%d-%H%M%S", time.localtime(bt))
            write(os.path.join(INBOX, f"rebooted-{at}.json"), {"booted": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(bt)),
                  "seen": now(), "hot": git("rev-parse", "--short", "hot/dev").stdout.strip(),
                  "next": "dev watcher restarting from launchd (com.lumina.dev.watch); validator/verify are launchd agents too"})
            log(f"devwatch: rebooted at {time.strftime('%H:%M', time.localtime(bt))}; inbox/rebooted-{at}.json")
        write(os.path.join(LOOP, "boot.json"), {"boot": bt, "at": now()})
    lock = os.path.join(HOME, "Library/Caches/com.lumina.dev/dev.lock")
    while True:                                  # another dev.sh (started by hand) keeps the watch: wait for it to end
        try:
            holder = int(open(lock).read().split()[0])
            os.kill(holder, 0)
        except Exception:
            break
        time.sleep(30)
    script = os.path.join(HOT, "Scripts/dev.sh")
    os.execvp("bash", ["bash", script, "--watch", HOT])


def live_waiters():
    """The branches waiting to land: landq/<pid>.json of a live land.sh (result-<pid>.json files are answers, not waiters)."""
    out = []
    for f in glob.glob(os.path.join(LOOP, "landq", "[0-9]*.json")):
        j = read(f) or {}
        try:
            pid = int(j.get("pid", 0))
            if pid <= 0: continue
            os.kill(pid, 0)
            out.append(j)
        except Exception:
            pass
    return out


def suites_total(d):
    """How many suites a web_suites run has: its `total` file, or counted from its run.sh (runs from before it)."""
    try: return int(open(os.path.join(d, "total")).read())
    except Exception: pass
    try: lines = open(os.path.join(d, "run.sh")).read().splitlines()
    except Exception: return None
    n = sum(1 for l in lines if l.startswith("bash Scripts/web_suites.sh --one"))
    for l in lines:
        if l.startswith("printf '%s\\n' "):
            n += len(re.split(r"(?<!\\) ", l.split(" | xargs")[0][len("printf '%s\\n' "):].strip()))
    return n or None


def suites_run(guard_run):
    """A web_suites run (its guard's .runs record) as {dir, done, total, failed, running, last}: last = newest write in
    its logs, the run's own sign of life."""
    m = re.search(r"(\S*/web-suites/[^/\s]+)/run\.sh", guard_run.get("command", ""))
    if not m: return None
    d = m[1]
    res = [l for l in (open(os.path.join(d, "results.txt")).read().splitlines() if os.path.exists(os.path.join(d, "results.txt")) else [])]
    done = {l.split()[1] for l in res if len(l.split()) > 1}
    total = suites_total(d)
    logs = glob.glob(os.path.join(d, "*.log"))
    running = sorted(os.path.basename(x)[:-4] for x in logs if os.path.basename(x)[:-4] not in done)
    last = max([os.path.getmtime(x) for x in logs + [os.path.join(d, "run.sh")] if os.path.exists(x)] or [0])
    start = os.path.getmtime(os.path.join(d, "run.sh")) if os.path.exists(os.path.join(d, "run.sh")) else time.time()
    eta = (time.time() - start) / len(res) * (total - len(res)) / 60 if res and total and total > len(res) else None
    return {"dir": d, "done": len(res), "total": total, "eta_min": eta, "failed": sum(1 for l in res if l.startswith("FAIL")),
            "running": running, "last": last}


def gate_minutes():
    """How long a land gate's suites took lately (the batch runs: run.sh starts in a lumina-batch- checkout): (median,
    longest) of the last 6 finished, minutes; None if there are none."""
    took = []
    for d in sorted(glob.glob(os.path.join(EVIDENCE, "web-suites", "2*")), reverse=True)[:80]:
        rs, rt = os.path.join(d, "run.sh"), os.path.join(d, "results.txt")
        try:
            n = suites_total(d)
            if "lumina-batch-" not in open(rs).readline() or not n: continue
            if len(open(rt).read().splitlines()) < n: continue
            took.append((os.path.getmtime(rt) - os.path.getmtime(rs)) / 60)
        except Exception:
            continue
        if len(took) >= 6: break
    return (sorted(took)[len(took) // 2], max(took)) if took else None


def slot_report(runs):
    """Who holds the land slot and what it is doing now: (holder record or None, words, last sign of life)."""
    land, suites = None, None
    for f in glob.glob(os.path.join(runs, "*.json")):
        j = read(f) or {}
        try: os.kill(j["guard"], 0)
        except Exception: continue
        if j.get("name") == "land" or (j.get("name", "").startswith("land-") and j.get("name") != "land-verify"): land = j
        elif j.get("name", "").startswith("web-suites-land") or j.get("name") == "web-suites-verify": suites = suites if (suites or {}).get("name", "").startswith("web-suites-land") else j
    if not land and not suites:
        return None, "no landing holds the slot: the waiters may be stuck (python3 Scripts/test_guard.py status)", 0
    h = land or suites
    m = re.search(r"--inner (\S+)", h.get("command", ""))
    who = m[1] if m else ("verify of hot/dev (landings wait for it)" if "verify.py" in h.get("command", "") else h.get("cwd"))
    words = f"the land slot is held by {who} (since {h.get('started')})"
    last = 0
    r = suites_run(suites) if suites else None
    if r:
        words += (f": web suites {r['done']}/{r['total'] or '?'} done, {r['failed']} red"
                  + (f", running {', '.join(r['running'][:4])}" if r["running"] else "")
                  + (f", about {round(r['eta_min'])} min left at its pace" if r.get("eta_min") is not None else ""))
        last = max(last, r["last"])
    else:
        words += ": merging, building or pushing (no suites running)"
        try: last = max(last, time.mktime(time.strptime(time.strftime("%Y-%m-%d ") + h["started"], "%Y-%m-%d %H:%M:%S")))
        except Exception: pass
    return h, words, last


def cmd_verify_watch():
    """Never a silent verify: every heartbeat, an unfinished verify is said in the log, and a hot/dev tip that moved
    45 min ago with no verify running or done for it gets inbox/verify-behind-<sha8>.json (once per tip)."""
    q = os.path.join(LOOP, "verify")
    last, running = read(os.path.join(q, "last.json")) or {}, read(os.path.join(q, "running.json")) or {}
    base = read(os.path.join(LOOP, "baseline.json")) or {}
    vsha = (base.get("verified") or "")[:8] or "none"
    if last.get("verdict") == "unfinished":
        log(f"heartbeat: VERIFY UNFINISHED at {last.get('sha', '?')[:8]} ({last.get('why') or 'exit ' + str(last.get('exit', '?'))}); "
            f"last verified tip {vsha}: landings since are NOT verified")
    try:                                   # an unfinished tip is tried again (verify.RETRY_MAX times), a run that died
        import verify                      # with a restart is cleared, and a tip a restart left unqueued is queued
        verify.kick()
        verify.nightly()                   # once a night: the whole set, no pass carried over
    except Exception as e:
        log(f"heartbeat: verify.kick failed: {e}")
    tip = git("rev-parse", "hot/dev").stdout.strip()
    m = re.search(r"@\{(\d+)\}", git("reflog", "-1", "--date=unix", "--format=%gd", "hot/dev").stdout)
    moved = int(m[1]) if m else time.time()
    if tip and tip not in (last.get("sha"), running.get("sha")) and time.time() - moved > 45 * 60:
        f = os.path.join(INBOX, f"verify-behind-{tip[:8]}.json")
        if not os.path.exists(f):
            write(f, {"at": now(), "tip": tip, "moved_min_ago": round((time.time() - moved) / 60), "last": last,
                      "verified": vsha, "meaning": "hot/dev's tip has no verify running or done after 45 min"})
        log(f"heartbeat: VERIFY BEHIND: hot/dev {tip[:8]} moved {round((time.time() - moved) / 60)} min ago, no verify for it "
            f"(last {last.get('sha', '?')[:8]} {last.get('verdict', '?')}, verified {vsha})")
    return 0


def cmd_heartbeat():
    """Landings waiting and no progress for STALL_MIN minutes (nothing landed, and the slot holder's suites wrote
    nothing): a note in the inbox with what the holder is doing (once per period)."""
    runs = os.path.join(os.environ.get("LUMINA_GUARD_DIR") or EVIDENCE, ".runs")
    waiting = live_waiters()
    if not waiting:
        return 0
    m = re.search(r"@\{(\d+)\}", git("reflog", "-1", "--date=unix", "--format=%gd", "hot/dev").stdout)
    moved = int(m[1]) if m else 0          # when hot/dev last moved (a landing, a revert, a hand ff)
    holder, why, alive = slot_report(runs)
    idle = (time.time() - max(moved, alive)) / 60
    beat = os.path.join(LOOP, "heartbeat.json")
    prev = read(beat) or {}
    if idle < STALL_MIN or time.time() - prev.get("t", 0) < STALL_NOTE_MIN * 60:
        return 0
    sessions = sorted({w.get("by") or w.get("branch") for w in waiting})
    g = gate_minutes()
    drain = (f"all {len(waiting)} go in the next batch: its gate took {g[0]:.0f}–{g[1]:.0f} min lately (median–longest of 6), "
             "after the holder's; a red splits it in halves" if g else "no recent batch timed")
    at = time.strftime("%Y%m%d-%H%M")
    note = {"at": now(), "no_progress_min": round(idle), "landed_min_ago": round((time.time() - moved) / 60),
            "waiting": [{k: w.get(k) for k in ("branch", "by", "since", "worktree")} for w in waiting],
            "counted": "live land.sh waiters (landq/<pid>.json with the pid running)", "sessions": len(sessions),
            "why": why, "drain": drain, "hot": git("rev-parse", "--short", "hot/dev").stdout.strip()}
    write(os.path.join(INBOX, f"stalled-{at}.json"), note)
    write(beat, {"t": time.time(), "at": now()})
    log(f"heartbeat: {len(waiting)} branches waiting ({len(sessions)} sessions), no progress for {round(idle)} min: {why}; {drain}")
    return 0


def cmd_siglip_check():
    """The heartbeat's look at SigLIP: GET /health. Two misses in a row (10 min, past a model load) restart the agent
    (launchctl kickstart -k) and leave inbox/siglip-down-<time>.json, once per 30 min."""
    import urllib.request
    st = os.path.join(LOOP, "siglip-health.json")
    prev = read(st) or {}
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{SIGLIP_PORT}/health", timeout=5).read()
        if prev.get("misses"): log("siglip: answering again")
        write(st, {"t": time.time(), "ok": True, "misses": 0})
        return 0
    except Exception as e:
        why = type(e).__name__
    misses = prev.get("misses", 0) + 1
    state = {"t": time.time(), "ok": False, "misses": misses, "why": why, "restarted": prev.get("restarted", 0)}
    if misses >= 2 and time.time() - prev.get("restarted", 0) > 1800:
        r = subprocess.run(["launchctl", "kickstart", "-k", f"gui/{os.getuid()}/{SIGLIP_LABEL}"], capture_output=True, text=True)
        state["restarted"] = time.time()
        write(os.path.join(INBOX, f"siglip-down-{time.strftime('%Y%m%d-%H%M')}.json"),
              {"at": now(), "misses": misses, "why": why, "restart": r.returncode, "log": SIGLIP_LOG})
        log(f"siglip: no answer on 127.0.0.1:{SIGLIP_PORT} twice ({why}); agent restarted (rc {r.returncode})")
    write(st, state)
    return 0


# ——— queue

def cmd_kick(sha=None, spawn=True):
    if spawn and sha is None:        # launchd: the agents follow hot/dev, then the post-land verify gets the same push
        cmd_ensure("kick")
        try:
            import verify
            verify.kick()
        except Exception as e:
            log(f"kick: verify.py not started: {e}")
    if os.path.exists(OFF):
        log("kick: tests are off; nothing queued")
        return 0
    sha = sha or git("rev-parse", "hot/dev").stdout.strip()
    if not sha:
        return 1
    last, running = read(LAST) or {}, read(RUNNING) or {}
    if sha in (last.get("sha"), running.get("sha")):
        return 0
    old = (read(PENDING) or {}).get("sha")
    write(PENDING, {"sha": sha, "queued": now()})
    log(f"kick: queued {sha[:8]}" + (f" (replaces {old[:8]})" if old and old != sha else ""))
    if spawn:
        fd = try_lock(".dispatch.lock")
        if fd is not None:           # no dispatcher: start one, detached (launchd keeps it: AbandonProcessGroup)
            os.close(fd)
            out = open(os.path.join(LOOP, "validator.log"), "a")
            subprocess.Popen(["/usr/bin/python3", os.path.abspath(__file__), "dispatch"], stdout=out, stderr=out,
                             stdin=subprocess.DEVNULL, start_new_session=True, cwd=LOOP)
    return 0


def guard_script():
    for root in (HOT, os.path.dirname(HERE)):
        p = os.path.join(root, "Scripts/test_guard.py")
        if os.path.exists(p): return p
    raise SystemExit("validator: no Scripts/test_guard.py")


def cmd_dispatch():
    fd = try_lock(".dispatch.lock")
    if fd is None:
        return 0                     # one dispatcher at a time
    open(os.path.join(LOOP, "dispatch.pid"), "w").write(str(os.getpid()))
    try:
        for _ in range(50):          # bounded: each turn takes one queued sha; a newer push replaces the queued one
            if os.path.exists(OFF) or not os.path.exists(PENDING):
                break
            env = {k: v for k, v in os.environ.items() if k != "LUMINA_LONG"}
            env["LUMINA_LOCK_WAIT"] = str(LOCK_WAIT)
            t0 = time.time()
            rc = subprocess.run(["/usr/bin/python3", guard_script(), "run", "--name", "validator", "--limit", str(LIMIT),
                                 "--screen", "--", "/usr/bin/python3", os.path.abspath(__file__), "run"], env=env, cwd=LOOP).returncode
            took = read(RUNNING)
            if rc == 75:
                log(f"dispatch: refused (screen busy over {LOCK_WAIT} s, tests off, or a validator is running); "
                    f"the queued sha waits for the next push")
                break                # never retried in a loop
            if took:                 # the run ended before it finished (limit, signal): say so
                finish_red(took["sha"], f"the validator run ended with exit {rc} before it finished "
                           + ("(its limit)" if rc == 124 else "(stopped)"), time.time() - t0)
    finally:
        try: os.remove(os.path.join(LOOP, "dispatch.pid"))
        except OSError: pass
        os.close(fd)
    return 0


# ——— one run (inside test_guard, the screen held)

def landing(sha):
    rows = [json.loads(l) for l in open(os.path.join(LOOP, "landings.jsonl")) if l.strip()] \
        if os.path.exists(os.path.join(LOOP, "landings.jsonl")) else []
    hit = next((r for r in reversed(rows) if r["sha"] == sha), None)
    if hit:
        return hit
    # Not through land.sh: the reflog names what was merged.
    msg = git("reflog", "show", "--format=%H %gs", "hot/dev").stdout.splitlines()
    for l in msg:
        h, _, s = l.partition(" ")
        if h == sha:
            m = re.search(r"merge (\S+?):", s)
            return {"sha": sha, "branch": m[1] if m else "?", "by": "", "area": "", "via": "not land.sh"}
    return {"sha": sha, "branch": "?", "by": "", "area": "", "via": "not land.sh"}


def checkout(sha, out):
    if not os.path.exists(os.path.join(VAL, ".git")):
        r = subprocess.run(["git", "-C", repo(), "worktree", "add", "-q", "--detach", VAL, sha], capture_output=True, text=True)
    else:
        r = git("checkout", "-q", "--detach", "-f", sha, cwd=VAL)
        if r.returncode == 0:
            git("clean", "-fdq", cwd=VAL)      # untracked leftovers go; ignored build folders stay (incremental)
    open(os.path.join(out, "checkout.log"), "w").write(r.stdout + r.stderr)
    return r.returncode == 0


def step(name, cmd, limit, out, env):
    path = os.path.join(out, f"{name}.log")
    t0 = time.time()
    with open(path, "w") as f:
        p = subprocess.Popen(cmd, cwd=VAL, stdout=f, stderr=subprocess.STDOUT, env=env, start_new_session=True)
        try:
            rc = p.wait(timeout=limit)
        except subprocess.TimeoutExpired:
            os.killpg(p.pid, signal.SIGTERM); time.sleep(3)
            try: os.killpg(p.pid, signal.SIGKILL)
            except OSError: pass
            rc = 124
    tail = [l.rstrip() for l in open(path, errors="replace").readlines()[-200:]]
    fails = [l for l in tail if re.match(r"\s*(FAIL|REFUSED|error:)", l)][:5]
    verdict = "PASS" if rc == 0 else ("BUSY" if rc == 75 else "FAIL")
    return {"verdict": verdict, "exit": rc, "seconds": round(time.time() - t0), "log": path,
            "why": (fails or tail[-3:]) if rc else []}


def planner():
    base = os.path.join(EVIDENCE, "ask-planner")
    for d in ("tinker/eval", "eval"):
        files = [f for f in glob.glob(os.path.join(base, d, "*held*.json"))]
        best = None
        for f in files:
            j = read(f) or {}
            runner, model = j.get("runner") or "", j.get("model") or ""
            if "gold" in runner or "gold" in model or not isinstance(j.get("all"), dict):
                continue
            prog = j["all"].get("program")
            cand = {"runner": f"{runner}{':' + model if model else ''}", "program": prog, "n": j["all"].get("n"), "unsafe": j["all"].get("unsafe"),
                    "at": j.get("at"), "file": f}
            if prog is not None and (best is None or (cand["at"] or "")[:10] > (best["at"] or "")[:10]
                                     or ((cand["at"] or "")[:10] == (best["at"] or "")[:10] and prog > best["program"])):
                best = cand
        if best:
            return best
    return None


def changed_since(prev_sha, sha):
    if not prev_sha:
        return [], ""
    files = [f for f in git("diff", "--name-only", prev_sha, sha).stdout.splitlines() if f]
    areas = ""
    if files:
        r = subprocess.run(["/usr/bin/python3", "Scripts/ci_changes.py", *files], cwd=VAL, capture_output=True, text=True)
        areas = " ".join(l.split("=")[0] for l in r.stdout.splitlines() if l.endswith("=true"))
    return files, areas


def cmd_run():
    if not os.path.exists(PENDING):
        return 0
    os.replace(PENDING, RUNNING)               # take the newest queued sha; a push during the run queues the next
    job = read(RUNNING)
    sha, t0 = job["sha"], time.time()
    out = os.path.join(RUNS, sha[:8])
    shutil.rmtree(out, ignore_errors=True); os.makedirs(out)
    job.update(started=now(), pid=os.getpid()); write(RUNNING, job)
    log(f"run: {sha[:8]} started (queued {job['queued']})")
    if not checkout(sha, out):
        finish_red(sha, f"could not check out {sha[:8]} in {VAL} ({out}/checkout.log)", time.time() - t0)
        return 1
    env = {k: v for k, v in os.environ.items() if k not in ("LUMINA_LONG", "LUMINA_DISK_IMAGES")}
    wait_memory(f"run {sha[:8]}")
    steps = {name: step(name, cmd, limit, out, env) for name, cmd, limit in STEPS}
    if os.path.isdir(APP_FIXTURES):
        s = step("app", ["bash", "Scripts/probe.sh", "app"], 900, out, dict(env, LUMINA_FIXTURE_ROOT=APP_FIXTURES))
        fails = sorted({m[1] for m in re.finditer(r"(?m)^FAIL\s+(\S+)", open(s["log"], errors="replace").read())})
        s["known_red"] = [f for f in fails if f in APP_KNOWN_RED]
        s["new_fails"] = [f for f in fails if f not in APP_KNOWN_RED]
        if s["exit"] in (0, 1) and not s["new_fails"] and re.search(r"(?m)^(PASS|FAIL)\s", open(s["log"], errors="replace").read()):
            s["verdict"], s["why"] = "PASS", []
        elif s["new_fails"]:
            s["why"] = [f"new FAIL (not red on main): {', '.join(s['new_fails'])}"]
        steps["app"] = s
    metrics = {}
    for script in sorted(glob.glob(os.path.join(VAL, "Tools/loop/metrics/*.sh"))):
        name = os.path.basename(script)[:-3]
        mdir = os.path.join(out, "metrics"); os.makedirs(mdir, exist_ok=True)
        steps[name] = step(name, ["bash", script, mdir], METRIC_LIMIT, out, env)
        metrics[name] = read(os.path.join(mdir, f"{name}.json"))
    prev = (scoreboard.rows() or [None])[-1]
    files, areas = changed_since(prev and prev["sha"], sha)
    land = landing(sha)
    row = {"sha": sha, "at": now(), "minutes": round((time.time() - t0) / 60, 1),
           "landed": {k: land.get(k, "") for k in ("branch", "by", "area")},
           "suites": land.get("suites") or {},
           "smoke": steps["smoke"]["verdict"], "screens": steps["screens"]["verdict"],
           "prosim": (metrics.get("prosim") or {}).get("personas"), "planner": planner(),
           "speed": metrics.get("speed"), "phrases": metrics.get("phrases"), "memory": metrics.get("memory"),
           "open": issue.counts(), "metrics_run": sorted(metrics)}
    row["app"] = steps["app"]["verdict"] if "app" in steps else None
    ids = scoreboard.append(row, evidence=out)
    ids += app_issues(sha, steps.get("app"), land, out)
    red = [n for n, s in steps.items() if s["verdict"] != "PASS"] + (["suites"] if (row["suites"].get("fail") or 0) else [])
    finish(sha, row, steps, red, ids, files, areas, land, out)
    return 0


def app_issues(sha, s, land, out):
    """One open issue per scenario that fails here but not on main; none twice while it stays open."""
    if not s or not s.get("new_fails"):
        return []
    have = {i["title"].split(" FAIL")[0] for i in issue.load() if i["status"] in issue.OPEN and "probe-app" in i.get("tags", [])}
    ids = []
    for f in s["new_fails"]:
        if f"probe app {f}" in have:
            continue
        area = land.get("area") if land.get("area") in issue.AREAS else "native"
        i = issue.add(area, f"probe app {f} FAIL at {sha[:8]} (green on main)",
                      steps=f"LUMINA_FIXTURE_ROOT=~/LuminaEvidence/fixtures bash Scripts/probe.sh scenarios {f}",
                      evidence=s["log"], found_by="validator", owner=land.get("by") or land.get("branch", ""), tags=["probe-app"])
        ids.append(i["id"])
    return ids


def finish(sha, row, steps, red, ids, files, areas, land, out):
    note = {
        "sha": sha, "short": sha[:8], "at": now(), "verdict": "red" if red else "green", "red": red,
        "minutes": row.get("minutes"), "landed": land,
        "steps": {n: {k: s[k] for k in ("verdict", "exit", "seconds", "log", "why", "new_fails", "known_red") if k in s} for n, s in steps.items()},
        "scoreboard": {k: row.get(k) for k in ("suites", "smoke", "screens", "app", "prosim", "planner", "speed", "open")},
        "goals": [{"goal": l, "value": v, "target": f"{op} {w}", "met": m} for l, v, w, op, m in scoreboard.targets(row)],
        "regressions": ids, "changed": {"files": files[:200], "count": len(files), "areas": areas},
        "evidence": out,
        "next": ("red: message the lander (landed.by / landed.branch) with the failing step and its log; "
                 "the regression issues are in loop/issues.jsonl" if red else
                 "green: live-loop checks on screen only what headless can't see, for the changed areas"),
    }
    write(os.path.join(out, "result.json"), note)
    write(os.path.join(INBOX, f"{sha[:8]}.json"), note)
    write(LAST, {"sha": sha, "at": now(), "verdict": note["verdict"]})
    try: os.remove(RUNNING)
    except OSError: pass
    log(f"run: {sha[:8]} {note['verdict']}" + (f" ({', '.join(red)})" if red else "") +
        f" in {row.get('minutes')} min · inbox/{sha[:8]}.json" + (f" · regressions {','.join(ids)}" if ids else ""))


def finish_red(sha, why, seconds):
    land = landing(sha)
    out = os.path.join(RUNS, sha[:8]); os.makedirs(out, exist_ok=True)
    row = {"minutes": round(seconds / 60, 1)}
    finish(sha, row, {"validator": {"verdict": "FAIL", "exit": None, "seconds": round(seconds), "log": os.path.join(LOOP, "validator.log"), "why": [why]}},
           ["validator"], [], [], "", land, out)


# ——— status

def cmd_status():
    pid = (open(os.path.join(LOOP, "dispatch.pid")).read().strip() if os.path.exists(os.path.join(LOOP, "dispatch.pid")) else "")
    loaded = subprocess.run(["launchctl", "print", f"gui/{os.getuid()}/{LABEL}"], capture_output=True).returncode == 0
    print(f"launchd {LABEL}: {'loaded' if loaded else 'not loaded'}" + ("  · tests OFF" if os.path.exists(OFF) else ""))
    print(f"dispatcher: {'pid ' + pid if pid else 'none'}")
    for n, p in (("running", RUNNING), ("queued", PENDING), ("last", LAST)):
        j = read(p)
        print(f"{n}: " + (f"{j['sha'][:8]} {json.dumps({k: v for k, v in j.items() if k != 'sha'})}" if j else "–"))
    return 0


if __name__ == "__main__":
    a = sys.argv[1:]
    cmd = a[0] if a else ""
    if cmd == "install": sys.exit(cmd_install("--dry-run" in a))
    if cmd == "uninstall": sys.exit(cmd_uninstall())
    if cmd == "kick": sys.exit(cmd_kick())
    if cmd == "dispatch": sys.exit(cmd_dispatch())
    if cmd == "run": sys.exit(cmd_run())
    if cmd == "status": sys.exit(cmd_status())
    if cmd == "heartbeat": cmd_ensure("heartbeat"); cmd_siglip_check(); cmd_verify_watch(); sys.exit(cmd_heartbeat())
    if cmd == "siglip": sys.exit(cmd_siglip_check())
    if cmd == "ensure": sys.exit(cmd_ensure(a[1] if len(a) > 1 else "hand"))
    if cmd == "devwatch": sys.exit(cmd_devwatch())
    if cmd == "once" and len(a) > 1:
        sha = git("rev-parse", a[1]).stdout.strip()
        cmd_kick(sha, spawn=False)
        sys.exit(cmd_dispatch())
    sys.exit(__doc__)
