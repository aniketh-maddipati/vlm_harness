#!/usr/bin/env python3
"""The dev app's "updating" line, checked on the running Lumina Dev without touching the screen or the keyboard.

  python3 Scripts/dev_busy_check.py [--out DIR] [--relaunch]

Posts com.lumina.dev.updateNow (what ⇧⌘R posts), reads the app's own log lines ("dev busy: …", SetsHotReload) from a
`log stream` started before the poke, and times: poke → line on (must be ≤ 100 ms), line off once the page is drawn
again. Window screenshots (screencapture -l: that window only, no focus change, no sound) of the line on and of the
page after, with its notice. --relaunch instead waits for the watcher's next relaunch (a Swift change landing on
hot/dev) and shoots the new window every 150 ms until its line goes.
Debug builds only (the Release app has no hot reload). Exit 0 when the line came on within 100 ms and went off.
"""
import argparse, datetime, json, os, queue, subprocess, sys, threading, time

APP_NAME = "Lumina Dev"


WINID = os.path.expanduser("~/Library/Caches/com.lumina.dev/winid3")


def window_id():
    """The dev app's main window (titled "Lumina Dev"; WebKit keeps an untitled 500 px one too), from the window server:
    a tiny CoreGraphics tool, compiled once (fast enough to catch a window that just appeared). A window on another
    Space or hidden by Stage Manager is not drawn: its shot is blank, so the check says so instead of passing on it."""
    if not os.path.exists(WINID):
        src = WINID + ".swift"
        open(src, "w").write(
            'import CoreGraphics\nlet n = CommandLine.arguments[1]\n'
            'for w in CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as! [[String: Any]] '
            'where (w["kCGWindowOwnerName"] as? String) == n && (w["kCGWindowLayer"] as? Int) == 0 '
            '&& (w["kCGWindowName"] as? String) == n { print(w["kCGWindowNumber"]!, (w["kCGWindowIsOnscreen"] as? Bool) == true ? 1 : 0); break }\n')
        subprocess.run(["swiftc", "-O", "-o", WINID, src], capture_output=True, timeout=300)
    r = subprocess.run([WINID, APP_NAME], capture_output=True, text=True, timeout=10)
    out = r.stdout.strip().split()
    return out[0] if out else None


def drawn():
    """Whether the window is on screen now (not on another Space, not set aside by Stage Manager): only then is its
    page painted, and a shot of it shows what the owner would see."""
    r = subprocess.run([WINID, APP_NAME], capture_output=True, text=True, timeout=10).stdout.split()
    return len(r) > 1 and r[1] == "1"


def shoot(wid, path, top=False):
    """The window; with top, also its top-right corner at full size (`-top.png`), where the line and its words are.
    A window that is not drawn gives `<name>.hidden-window.png` (a stale picture, not for the owner)."""
    if not drawn():
        path = path.replace(".png", ".hidden-window.png")
    subprocess.run(["screencapture", "-x", "-o", "-l", str(wid), path], capture_output=True, timeout=10)
    if top and os.path.exists(path):
        w = int(subprocess.run(["sips", "-g", "pixelWidth", path], capture_output=True, text=True).stdout.split()[-1])
        subprocess.run(["sips", "-c", "160", "1200", "--cropOffset", "0", str(max(0, w - 1200)), path,
                        "--out", path.replace(".png", "-top.png")], capture_output=True)
    return os.path.exists(path)


def stream():
    pred = 'subsystem == "com.aniketh.lumina" AND (eventMessage BEGINSWITH "dev busy" OR eventMessage BEGINSWITH "hot reload")'
    p = subprocess.Popen(["log", "stream", "--style", "ndjson", "--level", "info", "--predicate", pred],
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    p.q = queue.Queue()
    def pump():                                       # a thread: lines are never left in a read buffer
        for l in p.stdout:
            try:
                e = json.loads(l)
            except ValueError:
                continue
            if "eventMessage" in e:
                p.q.put((stamp(e.get("timestamp", "")), e["eventMessage"], e.get("processID")))
    threading.Thread(target=pump, daemon=True).start()
    return p


def stamp(ts):
    """The log's own time of the line (when the app wrote it, not when the stream delivered it), as epoch seconds."""
    try:
        return datetime.datetime.strptime(ts, "%Y-%m-%d %H:%M:%S.%f%z").timestamp()
    except ValueError:
        return time.time()


def lines(p, until, want, pids=()):
    """(log time, message) for each line until `want(message)` or the deadline; with pids, only lines from a process
    not among them (a new app)."""
    got = []
    while time.time() < until:
        try:
            t, msg, pid = p.q.get(timeout=0.05)
        except queue.Empty:
            continue
        if pids and pid in pids:
            continue
        got.append((t, msg))
        if want(msg):
            break
    return got


def app_pids():
    r = subprocess.run(["pgrep", "-f", "Lumina.app/Contents/MacOS/Lumina"], capture_output=True, text=True)
    return {int(x) for x in r.stdout.split()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.expanduser(f"~/LuminaEvidence/dev-busy/{time.strftime('%Y%m%d-%H%M%S')}"))
    ap.add_argument("--relaunch", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    if a.relaunch:
        return relaunch(a.out)
    wid = window_id()
    if not wid:
        print(f"{APP_NAME} has no window: nothing to check"); return 2
    p = stream()
    time.sleep(1.5)                                   # the stream is listening before the poke
    t0 = time.time()
    subprocess.run(["notifyutil", "-p", "com.lumina.dev.updateNow"])
    on = lines(p, t0 + 3, lambda m: m.startswith("dev busy: updating"))
    t_on = next((t for t, m in on if m.startswith("dev busy: updating")), None)
    time.sleep(max(0, (t_on or t0) + 0.6 - time.time()))   # the moving part near the middle of its run
    shoot(wid, os.path.join(a.out, "1-updating.png"), top=True)
    off = lines(p, t0 + 60, lambda m: m == "dev busy: off")
    t_off = next((t for t, m in off if m == "dev busy: off"), None)
    time.sleep(0.5)
    shoot(window_id() or wid, os.path.join(a.out, "2-after.png"), top=True)
    p.terminate()
    res = {"on_ms": round((t_on - t0) * 1000) if t_on else None, "off_s": round(t_off - t0, 2) if t_off else None,
           "log": [m for _, m in on + off], "shots": sorted(f for f in os.listdir(a.out) if f.endswith(".png"))}
    json.dump(res, open(os.path.join(a.out, "result.json"), "w"), indent=1)
    res["hidden"] = [f for f in res["shots"] if "hidden-window" in f]
    ok = res["on_ms"] is not None and res["on_ms"] <= 100 and res["off_s"] is not None
    print(f"{'PASS' if ok else 'FAIL'}  updating line: on {res['on_ms']} ms after the poke · off {res['off_s']} s · {a.out}"
          + (f" · {len(res['hidden'])} shots from a window not on screen (named hidden-window)" if res["hidden"] else ""))
    return 0 if ok else 1


def relaunch(out):
    """The watcher's next relaunch: the new window shot every 150 ms from its first line until the line goes."""
    p = stream()
    print("waiting for the watcher's next relaunch (a Swift change on hot/dev) …", flush=True)
    seen = lines(p, time.time() + 900, lambda m: m.startswith("dev busy: updating"), pids=app_pids() or {-1})
    if not seen or not seen[-1][1].startswith("dev busy: updating"):
        print("FAIL  no relaunch seen in 15 min"); return 1
    t0, n = time.time(), 0
    wid = window_id()
    while wid and time.time() - t0 < 30:
        n += 1
        shoot(wid, os.path.join(out, f"relaunch-{n:02d}.png"))
        if any(m == "dev busy: off" for _, m in lines(p, time.time() + 0.15, lambda m: m == "dev busy: off")):
            time.sleep(0.5); shoot(wid, os.path.join(out, "relaunch-after.png")); break
    p.terminate()
    print(f"relaunch: {n} shots in {round(time.time() - t0, 1)} s · {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
