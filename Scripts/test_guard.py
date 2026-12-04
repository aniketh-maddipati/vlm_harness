#!/usr/bin/env python3
"""Runs a test command so that it ends, and stops every test on this Mac.

  test_guard.py run --name NAME --limit SECONDS [--screen] [--suites] [--quiet] [--sweep-under DIR]… [--remove-temp GLOB]… -- COMMAND…
      COMMAND runs in its own process group with a wall-clock limit. At the limit, on Ctrl-C, on
      SIGTERM / SIGHUP and when COMMAND ends, the whole group is stopped (TERM, then KILL), every
      process started from a file under a --sweep-under DIR is stopped, every disk image whose
      file is under one is detached, and the folders in the temp folder that match a
      --remove-temp GLOB (a name, no slashes) are removed. Exit: COMMAND's own, 124 at the
      limit, 75 if refused.
      Refused when a run of the same NAME is alive, and, with --screen, when another run holds
      the screen (the probe's window and XCUITests take the keyboard: one at a time on a Mac).
      LUMINA_LOCK_WAIT=<s> waits that long for the screen instead of refusing at once.

  test_guard.py stop [--dry-run] [--off | --on]       (Scripts/stop_tests.sh)
      Stops everything test-related: guarded runs, probes, UI test runners, the drivers that
      start them (parents first, so nothing respawns), test builds of the app, the probe's disk
      images, listening test servers, and the tests' temp folders. Safe at any time.
      --off is the kill switch: stops everything and leaves ~/LuminaEvidence/.tests-off, and
      while that file exists no guarded run, probe or UI test starts (exit 75) and the Claude
      Code hook (Scripts/hook_tests_off.py) refuses test commands. --on removes it.

  test_guard.py hook
      The Claude Code PreToolUse hook: with the switch off, denies a Bash command that would
      start a test. Reads the hook's JSON on stdin.

  test_guard.py status
      What stop would stop, and who holds the screen.

State: ~/LuminaEvidence/.screen.lock (flock: released by the kernel when its holder dies) and
~/LuminaEvidence/.runs/<pid>.json. LUMINA_GUARD_DIR moves both.
"""
import fcntl, glob, json, os, plistlib, re, shutil, signal, subprocess, sys, tempfile, time

HOME = os.path.expanduser("~")
STATE = os.environ.get("LUMINA_GUARD_DIR") or os.path.join(HOME, "LuminaEvidence")
LOCK, RUNS = os.path.join(STATE, ".screen.lock"), os.path.join(STATE, ".runs")
OFF = os.path.join(STATE, ".tests-off")     # the kill switch: while it exists nothing test-related starts
HELD = "LUMINA_SCREEN_LOCK_HELD"          # set for the command: it and its children already own the screen
REFUSED, TIMED_OUT = 75, 124
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def say(text):
    print(text, file=sys.stderr, flush=True)


def real(path):
    return os.path.realpath(path)


def under(path, roots):
    path = real(path)
    return any(path == r or path.startswith(r.rstrip("/") + "/") for r in roots)


# ——— processes

def processes():
    """pid → (ppid, pgid, started, command) for every process of this user."""
    out = subprocess.run(["ps", "-xo", "pid=,ppid=,pgid=,stat=,lstart=,command="], capture_output=True, text=True).stdout
    table = {}
    for line in out.splitlines():
        m = re.match(r"\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)", line)
        if m and not m[4].startswith("Z"):          # a zombie is over: only its parent's wait is missing
            table[int(m[1])] = (int(m[2]), int(m[3]), m[5], m[6])
    return table


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def members(pgid, table=None):
    return [p for p, v in (table or processes()).items() if v[1] == pgid]


def end(pids, grace=3.0):
    """TERM, then KILL what is left after `grace`. Returns the pids that would not die."""
    pids = [p for p in pids if p != os.getpid()]
    for p in pids:
        try: os.kill(p, signal.SIGTERM)
        except OSError: pass
    t0 = time.time()
    while time.time() - t0 < grace and any(alive(p) for p in pids):
        time.sleep(0.1)
    for p in pids:
        if alive(p):
            try: os.kill(p, signal.SIGKILL)
            except OSError: pass
    time.sleep(0.2)
    table = processes()
    return [p for p in pids if p in table]


def cwd_of(pid):
    out = subprocess.run(["lsof", "-a", "-p", str(pid), "-d", "cwd", "-Fn"], capture_output=True, text=True).stdout
    return next((l[1:] for l in out.splitlines() if l.startswith("n")), "")


# ——— disk images

def attached_images():
    """[(image file, whole-disk device, mount points)] for every attached disk image."""
    try:
        raw = subprocess.run(["hdiutil", "info", "-plist"], capture_output=True, timeout=20).stdout
        images = plistlib.loads(raw).get("images", []) if raw else []
    except Exception:
        return []
    out = []
    for image in images:
        ents = image.get("system-entities", [])
        devs = sorted((e.get("dev-entry", "") for e in ents if e.get("dev-entry")), key=len)
        out.append((image.get("image-path", ""), devs[0] if devs else "", [e["mount-point"] for e in ents if e.get("mount-point")]))
    return out


def detach_under(roots, dry=False):
    """Force-detaches the images whose *file* is under `roots`. A volume is never chosen by its
    mount point or name: a real card or disk has no image file and cannot match."""
    done = []
    for path, dev, mounts in attached_images():
        if not path or not dev or not under(path, roots):
            continue
        if not dry:
            subprocess.run(["hdiutil", "detach", dev, "-force"], capture_output=True, timeout=30)
        done.append(f"{dev} {path}" + (f" (mounted at {', '.join(mounts)})" if mounts else ""))
    return done


def native(command):
    """On Apple silicon a python3 built for Intel runs translated, and so would everything it
    starts: xcodebuild and swift would then run their tests as x86_64 and fail to load them.
    The command is started as arm64 when it can be."""
    try:
        translated = subprocess.run(["sysctl", "-n", "sysctl.proc_translated"], capture_output=True, text=True).stdout.strip() == "1"
        exe = shutil.which(command[0])
        if translated and exe and "arm64" in subprocess.run(["lipo", "-archs", exe], capture_output=True, text=True).stdout:
            return ["/usr/bin/arch", "-arm64"] + command
    except OSError:
        pass
    return command


# ——— runs

def run_files():
    runs = []
    for f in glob.glob(os.path.join(RUNS, "*.json")):
        try:
            runs.append((f, json.load(open(f))))
        except Exception:
            try: os.remove(f)
            except OSError: pass
    return runs


def sweep(run, table=None):
    """What a run may leave behind: its process group, processes started from under its sweep
    folders (the app a UI test launched, a probe's export worker), disk images made there."""
    table = table or processes()
    leader = table.get(run["pgid"])
    reused = leader is not None and run.get("leaderStarted") and leader[2] != run["leaderStarted"]
    group = [] if reused else members(run["pgid"], table)
    roots = [real(r) for r in run.get("sweep", [])]
    strays = [p for p, v in table.items() if roots and p not in group and any(v[3].startswith(r.rstrip("/") + "/") for r in roots)]
    left = end(group + strays) if group or strays else []
    images = detach_under(roots) if roots else []
    for pattern in run.get("temps", []):
        for d in glob.glob(os.path.join(tempfile.gettempdir(), pattern)):
            if not os.path.ismount(d): shutil.rmtree(d, ignore_errors=True)
    return len(group) + len(strays), images, left


def reap():
    """Runs whose guard died (kill -9, a closed terminal): end what they left."""
    for f, run in run_files():
        if alive(run["guard"]) and processes().get(run["guard"], ("",) * 4)[3].find("test_guard") >= 0:
            continue
        n, images, _ = sweep(run)
        if n or images:
            say(f"guard  cleaned up after '{run['name']}' (its guard pid {run['guard']} is gone): {n} processes, {len(images)} disk images")
        try: os.remove(f)
        except OSError: pass


def holder():
    try:
        return json.load(open(LOCK))
    except Exception:
        return {}


def take_screen(name, wait):
    """The screen lock, or None. flock, so a dead holder never leaves it taken."""
    fd = os.open(LOCK, os.O_RDWR | os.O_CREAT, 0o644)
    t0 = time.time()
    while True:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            break
        except OSError:
            if time.time() - t0 >= wait:
                os.close(fd)
                return None
            time.sleep(1)
    os.ftruncate(fd, 0)
    os.write(fd, json.dumps({"pid": os.getpid(), "name": name, "since": time.strftime("%H:%M:%S"), "cwd": os.getcwd()}).encode())
    return fd


def cmd_run(argv):
    if "--" not in argv:
        sys.exit(__doc__)
    opts, command = argv[:argv.index("--")], argv[argv.index("--") + 1:]
    name, limit, screen, roots, quiet, temps, suites = "test", 300.0, False, [], False, [], False
    i = 0
    while i < len(opts):
        o = opts[i]
        if o == "--name": name = opts[i + 1]; i += 1
        elif o == "--limit": limit = float(opts[i + 1]); i += 1
        elif o == "--sweep-under": roots.append(opts[i + 1]); i += 1
        elif o == "--remove-temp" and "/" not in opts[i + 1]: temps.append(opts[i + 1]); i += 1
        elif o == "--screen": screen = True
        elif o == "--suites": suites = True
        elif o == "--quiet": quiet = True
        else: sys.exit(f"test_guard: unknown option {o}")
        i += 1
    if not command or limit <= 0:
        sys.exit(__doc__)
    os.makedirs(RUNS, exist_ok=True)
    if os.path.exists(OFF):
        say(f"REFUSED  tests are switched off on this Mac ({OFF}, {open(OFF).read().strip()}). Only the user turns them back on: bash Scripts/stop_tests.sh --on")
        return REFUSED
    reap()
    # One run per name, atomically: an flock on .name-<name>.lock held by this guard for the run's life (released by
    # the kernel however the guard ends). The record check below only names the holder.
    name_lock = os.open(os.path.join(RUNS, ".name-" + re.sub(r"[^A-Za-z0-9_.-]", "_", name) + ".lock"), os.O_CREAT | os.O_RDWR, 0o644)
    try:
        fcntl.flock(name_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        os.close(name_lock)
        h = next((r for _, r in run_files() if r["name"] == name), {})
        say(f"REFUSED  '{name}' is already running (pid {h.get('guard', '?')}, since {h.get('started', '?')}, in {h.get('cwd', '?')}). "
            f"One at a time; `bash Scripts/stop_tests.sh` stops it.")
        return REFUSED
    for _, run in run_files():
        if run["name"] == name:
            say(f"REFUSED  '{name}' is already running (pid {run['guard']}, since {run['started']}, in {run['cwd']}). "
                f"One at a time; `bash Scripts/stop_tests.sh` stops it.")
            return REFUSED
    lock = None
    if screen and not os.environ.get(HELD):
        lock = take_screen(name, float(os.environ.get("LUMINA_LOCK_WAIT", "0") or 0))
        if lock is None:
            h = holder()
            say(f"REFUSED  the screen is in use by '{h.get('name', '?')}' (pid {h.get('pid', '?')}, since {h.get('since', '?')}, in {h.get('cwd', '?')}). "
                f"Screen-owning tests run one at a time; LUMINA_LOCK_WAIT=<seconds> waits, `bash Scripts/stop_tests.sh` stops it.")
            return REFUSED

    # --suites: one suite set on this Mac at a time (coordinator 2026-12-04: land gates, verify and every worker's
    # web_suites.sh ran side by side at load 20-33 and failed on time, not code). A second set waits for the first
    # (LUMINA_SUITES_WAIT, default 3600 s); its own limit starts when it gets the lock.
    # Two lanes (Scripts/land_lanes.py): LUMINA_SUITES_LANE=video takes a lock of its own, so a Video landing's suites
    # run beside the one Stills set (each -j2 above a load of 8: four browsers, as one -j4 set). Everything else, the
    # Stills gate, verify and every worker's run, shares the first.
    lane = "-video" if os.environ.get("LUMINA_SUITES_LANE") == "video" else ""
    holder_file = os.path.join(RUNS, f".suites{lane}-holder")
    suites_lock = None
    if suites and not os.environ.get("LUMINA_SUITES_HELD"):
        suites_lock = os.open(os.path.join(RUNS, f".suites{lane}.lock"), os.O_CREAT | os.O_RDWR, 0o644)
        wait, w0, said_wait = float(os.environ.get("LUMINA_SUITES_WAIT", "3600") or 0), time.time(), False
        while True:
            try:
                fcntl.flock(suites_lock, fcntl.LOCK_EX | fcntl.LOCK_NB); break
            except OSError:
                if time.time() - w0 > wait:
                    os.close(suites_lock)
                    say(f"REFUSED  another suite set kept the Mac's suite lock past {int(wait)} s ({open(holder_file).read().strip() if os.path.exists(holder_file) else '?'})")
                    return REFUSED
                if not said_wait:
                    h = open(holder_file).read().strip() if os.path.exists(holder_file) else "?"
                    say(f"waiting for the suite set running now ({h}): one at a time on this Mac"); said_wait = True
                time.sleep(3)
        if said_wait: say(f"suite lock taken after {time.time() - w0:.0f} s")
        open(holder_file, "w").write(f"'{name}' pid {os.getpid()} since {time.strftime('%H:%M:%S')} in {os.getcwd()}\n")
    env = dict(os.environ, LUMINA_GUARDED=name, LUMINA_GUARD_LIMIT=str(int(limit)))
    if suites: env["LUMINA_SUITES_HELD"] = str(os.getpid())
    # A suite set runs at normal QoS (coordinator 2026-12-04): under `taskpolicy -b` or a Background launchd job the page
    # got ~50 frames per ask and the timing suites (ask-typed) failed on time, not code. Out of Darwin's background band
    # before the child starts (taskpolicy -B -p on itself leaves the thread in it); the child inherits that.
    if suites and sys.platform == "darwin":
        import ctypes
        libc = ctypes.CDLL(None)
        libc.setpriority(4, 0, 0); libc.setpriority(3, 0, 0)   # PRIO_DARWIN_PROCESS, PRIO_DARWIN_THREAD → 0
    if screen: env[HELD] = os.environ.get(HELD) or str(os.getpid())
    t0 = time.time()
    child = subprocess.Popen(native(command), env=env, start_new_session=True)
    # A guarded run keeps the Mac out of idle sleep while it runs (caffeinate -i, released when this guard exits): from
    # 23:30 on 2026-12-03 the Mac slept between 10 s dark wakes, so a 3-min suite took 15-60 min of wall clock, every
    # limit ran out, verify never finished and the land slot was held for hours. LUMINA_GUARD_AWAKE=0 leaves sleep alone.
    if sys.platform == "darwin" and os.environ.get("LUMINA_GUARD_AWAKE", "1") != "0" and os.path.exists("/usr/bin/caffeinate"):
        try:
            subprocess.Popen(["/usr/bin/caffeinate", "-i", "-w", str(os.getpid())], stdin=subprocess.DEVNULL,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            pass
    run = {"guard": os.getpid(), "pgid": child.pid, "name": name, "started": time.strftime("%H:%M:%S"), "limit": limit,
           "cwd": os.getcwd(), "command": " ".join(command)[:400], "sweep": roots, "temps": temps, "screen": screen,
           "leaderStarted": processes().get(child.pid, ("",) * 4)[2]}
    record = os.path.join(RUNS, f"{os.getpid()}.json")
    json.dump(run, open(record, "w"))

    stopped = []
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, lambda s, _: stopped.append(s))
    code = None
    while code is None and not stopped and time.time() - t0 < limit:
        try:
            code = child.wait(timeout=0.5)
        except subprocess.TimeoutExpired:
            pass
    why = ""
    if code is None:
        if stopped:
            code, why = 128 + stopped[0], f"stopped by signal {stopped[0]}"
        else:
            code, why = TIMED_OUT, f"FAIL  '{name}' reached its limit of {int(limit)} s and was stopped"
    n, images, left = sweep(run)
    try: child.wait(timeout=5)
    except subprocess.TimeoutExpired: pass
    try: os.remove(record)
    except OSError: pass
    if lock is not None:
        os.ftruncate(lock, 0); os.close(lock)
    if why: say(why)
    tail = (f", {len(images)} disk images detached" if images else "") + (f", {len(left)} processes would not die: {left}" if left else "")
    if code or not quiet: say(f"guard  {name}: exit {code} in {time.time() - t0:.0f} s (limit {int(limit)} s){tail}")
    return code


# ——— stop

TESTS = re.compile(r"lumina-probe( |$)|Scripts/(probe|probe_remote|uitest|test)\.sh|Tests/probe/\S+\.(py|sh)|Tests/web/\S+\.(mjs|py)"
                   r"|Tests/linux-swift/run\.sh|LuminaUITests|LuminaLogicTests|LuminaKitPackageTests|LuminaPackageTests"
                   r"|xcodebuild\b.*Lumina|/xctest\b.*(Lumina|vlm_harness)|stitch-labels/label\.py|life_kill|q2drive"
                   r"|(validator|verify)\.py (dispatch|run|once|revert)|Scripts/land\.sh|Scripts/web_suites\.sh")
BUILD = re.compile(r"(^|/)(swift-build|swift-test|swift-frontend|swiftpm-testing-helper|xctest)( |$)")
DRIVER = re.compile(r"^(\S*/)?(bash|sh|zsh|python[\d.]*|Python|node|perl|make|env|caffeinate|timeout|script|xcrun|swift|swift-run)( |$)")
TEMP = ("lumina-store-*", "lumina-fixtures", "lumina-wp2-*", "lumina-wp8-*", "lumina-harness-*", "lumina-webkit*", "lumina-guard-*")


def repo_roots():
    """Every checkout of this repo: the main one and its worktrees."""
    out = subprocess.run(["git", "-C", ROOT, "worktree", "list", "--porcelain"], capture_output=True, text=True).stdout
    return sorted({real(l.split(" ", 1)[1]) for l in out.splitlines() if l.startswith("worktree ")} | {real(ROOT)})


def image_roots():
    evidence = os.path.join(HOME, "LuminaEvidence")
    roots = {real(evidence), real(tempfile.gettempdir()), "/private/tmp", real(STATE)} | set(repo_roots())
    if os.path.isdir(evidence):       # its folders may be links to another disk
        roots |= {real(os.path.join(evidence, n)) for n in os.listdir(evidence)}
    return sorted(roots)


def find():
    table, me = processes(), os.getpid()
    mine = set()
    p = me
    while p in table:
        mine.add(p); p = table[p][0]
    roots = repo_roots()
    targets = {}
    for pid, (ppid, pgid, _, cmd) in table.items():
        if pid in mine: continue
        if "test_guard.py run" in cmd: targets[pid] = "guard"
        elif TESTS.search(cmd): targets[pid] = "test"
        elif re.search(r"/Lumina\.app/Contents/MacOS/Lumina( |$)", cmd) and not cmd.startswith(("/Applications/", HOME + "/Applications/")):
            targets[pid] = "test build of the app"
        elif BUILD.search(cmd) and under(cwd_of(pid) or "/nowhere", roots): targets[pid] = "build in a checkout"
    for _, run in run_files():
        for pid in members(run["pgid"], table):
            if pid not in mine: targets.setdefault(pid, f"in guarded run '{run['name']}'")
    # The scripts that started them: stopped first, so a loop cannot start the next one.
    drivers = {}
    for pid in list(targets):
        p = table[pid][0]
        while p in table and p not in mine and p not in targets and p > 1:
            cmd = table[p][3]
            interactive = cmd.startswith("-") or re.fullmatch(r"(\S*/)?(bash|sh|zsh)( -\w*[il]\w*)*", cmd)
            if not DRIVER.match(cmd) or interactive: break
            drivers[p] = cmd
            p = table[p][0]
    servers = {}
    out = subprocess.run(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"], capture_output=True, text=True).stdout
    pid = None
    for line in out.splitlines():
        if line.startswith("p"): pid = int(line[1:])
        elif line.startswith("n") and pid in table and pid not in mine:
            cmd = table[pid][3]
            if re.search(r"(^|/)(python[\d.]*|Python|node)( |$)", cmd.split(" ")[0] + " ") and \
               (re.search(r"LuminaEvidence|vlm_harness|Tests/web", cmd) or under(cwd_of(pid) or "/nowhere", roots + [real(os.path.join(HOME, "LuminaEvidence"))])):
                servers[pid] = line[1:]
    sessions = [(pid, cwd_of(pid)) for pid, v in table.items() if re.search(r"(^|/)claude( |$)", v[3]) and pid not in mine]
    sessions = [(p, c) for p, c in sessions if c and under(c, roots) and table[p][0] not in dict(sessions)]
    return table, targets, drivers, servers, sessions


def temp_dirs():
    return [d for pat in TEMP for base in {tempfile.gettempdir(), "/private/tmp"} for d in glob.glob(os.path.join(base, pat))]


def cmd_hook():
    """Claude Code PreToolUse hook for Bash: exit 2 (with the reason on stderr) blocks the call."""
    if not os.path.exists(OFF):
        return 0
    try:
        command = json.load(sys.stdin).get("tool_input", {}).get("command", "")
    except Exception:
        return 0
    if "stop_tests.sh" in command or "test_guard.py stop" in command or "test_guard.py status" in command:
        return 0
    starts = re.compile(r"lumina-probe\s+(run|sandbox-launch)|Scripts/(probe|probe_remote|test|uitest)\.sh|Tests/probe/\S+\.(py|sh)|Tests/web/\S+\.(mjs|py)"
                        r"|xcodebuild\b.*\btest|\bswift\s+test\b|test_guard\.py\s+run|life_kill|q2drive|hdiutil\s+(attach|create)|\bmake\s+(parity|culleval)"
                        r"|(validator|verify)\.py\s+(dispatch|run|once|revert)|Scripts/land\.sh|Scripts/web_suites\.sh")
    if starts.search(command):
        say(f"Tests are switched off on this Mac by the user ({OFF}). Do not start this, do not look for another way to run it, "
            f"and do not remove the file: tell the user what you wanted to run and stop.")
        return 2
    return 0


def cmd_stop(argv, status=False):
    if "--on" in argv:
        if os.path.exists(OFF): os.remove(OFF)
        say("tests are on again")
        return 0
    if "--off" in argv:
        os.makedirs(STATE, exist_ok=True)
        open(OFF, "w").write("switched off " + time.strftime("%Y-%m-%d %H:%M:%S"))
        say(f"tests are OFF: nothing starts until `bash Scripts/stop_tests.sh --on` ({OFF})")
    elif os.path.exists(OFF):
        say(f"tests are OFF ({open(OFF).read().strip()}); `bash Scripts/stop_tests.sh --on` turns them back on")
    dry = status or "--dry-run" in argv
    table, targets, drivers, servers, sessions = find()
    short = lambda pid: f"{pid:>6}  {table[pid][3][:150]}"
    if drivers:
        say("drivers (the scripts that start the tests):"); [say("  " + short(p)) for p in sorted(drivers)]
    if targets:
        say("tests:"); [say(f"  {short(p)}   [{targets[p]}]") for p in sorted(targets)]
    if servers:
        say("listening test servers:"); [say(f"  {short(p)}   [{servers[p]}]") for p in sorted(servers)]
    images = detach_under(image_roots(), dry=True)
    if images:
        say("the probe's disk images:"); [say("  " + i) for i in images]
    temps = temp_dirs()
    if temps:
        say("temp folders:"); [say("  " + t) for t in temps]
    h = holder()
    if h and alive(h.get("pid", 0)):
        say(f"screen: held by '{h.get('name')}' (pid {h.get('pid')}, since {h.get('since')})")
    if sessions:
        say("Claude sessions open in a checkout (they can start tests again; close the ones you don't want):")
        for pid, cwd in sessions: say(f"  {pid:>6}  {cwd}")
    nothing = not (drivers or targets or servers or images)
    if dry:
        say("nothing test-related is running" if nothing else "(dry run: nothing stopped)")
        return 0 if nothing else 1
    # Drivers are frozen first: a loop that restarts its probe gets no chance to.
    for p in drivers:
        try: os.kill(p, signal.SIGSTOP)
        except OSError: pass
    guards = [p for p, k in targets.items() if k == "guard"]
    end(guards, grace=8)                       # a guard stops and sweeps its own run
    end([p for p in targets if p not in guards] + list(servers))
    for p in drivers:
        try: os.kill(p, signal.SIGKILL)
        except OSError: pass
    # The loop's validator (Scripts/validator.py): its dispatcher was stopped above; a queued sha would
    # start again on the next kick, so the queue is cleared too. The next hot/dev push queues afresh.
    queued = os.path.join(os.environ.get("LUMINA_LOOP_DIR") or os.path.join(HOME, "LuminaEvidence", "loop"), "queue")
    for q in (queued, os.path.join(os.path.dirname(queued), "verify")):   # validator.py's queue, verify.py's
        for n in ("pending.json", "running.json"):
            try: os.remove(os.path.join(q, n)); say(f"loop: removed {os.path.basename(q)}/{n}")
            except OSError: pass
    for _, run in run_files():
        sweep(run)
    for f, _ in run_files():
        try: os.remove(f)
        except OSError: pass
    detached = detach_under(image_roots())
    for t in temps:
        if not os.path.ismount(t) and not any(os.path.ismount(os.path.join(dp, d)) for dp, dn, _ in os.walk(t) for d in dn):
            shutil.rmtree(t, ignore_errors=True)
    time.sleep(0.5)
    _, targets2, drivers2, servers2, _ = find()
    left_images = detach_under(image_roots(), dry=True)
    say(f"stopped {len(drivers)} drivers, {len(targets)} test processes, {len(servers)} servers; detached {len(detached)} disk images; removed {len(temps)} temp folders")
    if targets2 or drivers2 or servers2 or left_images:
        say(f"STILL THERE: {sorted(list(targets2) + list(drivers2) + list(servers2))} {left_images}")
        return 1
    say("nothing test-related is left")
    return 0


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["run"]: sys.exit(cmd_run(args[1:]))
    if args[:1] == ["stop"]: sys.exit(cmd_stop(args[1:]))
    if args[:1] == ["status"]: sys.exit(cmd_stop(args[1:], status=True))
    if args[:1] == ["hook"]: sys.exit(cmd_hook())
    sys.exit(__doc__)
