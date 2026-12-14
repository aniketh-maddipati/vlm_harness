#!/usr/bin/env python3
"""Landing lanes on the one hot/dev (owner 2026-12-04: "land changes for stills here and video there and keep it moving
just as fast"). A Stills landing and a Video landing gate side by side; only the last step (merge, fast-forward, push)
is under one short lock.

  land_lanes.py lanes FILE…        the lanes these files take: "stills", "video", "stills video" (shared) or "" (none)
  land_lanes.py slots [LANE…]      the guard names a landing in these lanes holds while it gates, in lock order
  land_lanes.py slot-limit LOAD N   a lane slot's limit (s): 1800 + 600 per other waiter, × load/8 past load 8, ≤ 2700
  land_lanes.py run-name [LANE…]   the gate's web_suites run name: web-suites-land-stills / -video / -both / -none
  land_lanes.py ff --sha S --base B --lanes "L…" --worktree DIR [--branch B] [--push]
                                   the last step, under loop/.land-ff.lock: hot/dev unmoved → fast-forward to S; moved
                                   only in the other lane's areas (or areas of no lane) → merge it into DIR's branch
                                   and fast-forward to that merge, no new gate; moved in this landing's lane or in
                                   shared files → refused (exit 3), land again. Prints one JSON line {sha, merged, pushed}.

Lanes, by file (the same in land.sh, land_batch.py and verify.py; Tests/loop/land_lanes_test.py holds them):
  video   design/handoff/lumina-skim, Lumina/Sets/Video, Skim*.swift, Skim's page copies in Lumina/Sets/Web,
          Tests/web/skim-* (with its helpers skim-export / skim-layout), Skim's scripts and xcconfig, LuminaLogicTests/Skim*
  stills  design/handoff/lumina-cull and lumina-ingest, their copies in Lumina/Sets/Web, every other Tests/web suite,
          Tests/core, the Swift a web suite reads (SetsTourRunner, SetsAskRunner, SetsRootView)
  none    docs (but TRUST.md, which every gate's trust_check reads), Tools (but the probe), Markdown, native Swift
          (Lumina/**/*.swift), its XCTests and Tests/linux-swift: no web suite reads them; verify.py's XCTest checks them
  both    everything else: plumbing.js, support.js, vendor, Scripts, SetsOffline, TRUST.md, entitlements, the probe,
          the shared test helpers (lib.mjs, mini-xml.mjs, webkit-server, fixtures)
Suites: skim-* are video; every other suite (and every design fixture) is stills.
"""
import fcntl, fnmatch, json, os, subprocess, sys, time
from contextlib import contextmanager

STILLS, VIDEO = "stills", "video"
BOTH = frozenset((STILLS, VIDEO))
ORDER = (STILLS, VIDEO)                  # lock order: a landing in both lanes takes stills, then video

# fnmatch's `*` crosses `/`. Checked in this order: shared, video, stills, no lane; anything else is shared.
SHARED_FILES = ["Tests/web/lib.mjs", "Tests/web/mini-xml.mjs", "Tests/web/webkit*", "Tests/web/fixtures/*",
                "Lumina/Sets/Web/plumbing.js", "Lumina/Sets/Web/support.js", "Lumina/Sets/Web/react*",
                "design/handoff/vendor/*", "Tools/LuminaProbe/*", "docs/release/TRUST.md",
                "Lumina/Sets/Core/SetsOffline.swift"]          # the page's offline layers: webkit.py reads them
VIDEO_FILES = ["design/handoff/lumina-skim/*", "Lumina/Sets/Video/*", "Lumina/*Skim*.swift", "Lumina/Sets/Web/Lumina Skim *",
               "Lumina/Sets/Web/lumina-video-*", "Lumina/Sets/Web/skim*", "Tests/web/skim-*", "Config/Skim.xcconfig",
               "Scripts/dev-skim.sh", "Scripts/build-skim-preview.py", "Scripts/skim-*", "Tests/probe/scenarios/skim-*",
               "Tests/probe/scenarios/video-*", "LuminaLogicTests/Skim*"]
STILLS_FILES = ["design/handoff/lumina-cull/*", "design/handoff/lumina-ingest/*", "Lumina/Sets/Web/Lumina Sets *",
                "Lumina/Sets/Web/Lumina Edit *", "Lumina/Sets/Web/Lumina Ingest *", "Lumina/Sets/Web/lumina-*",
                "Tests/web/*", "Tests/core/*",
                "Lumina/Sets/SetsTourRunner.swift", "Lumina/Sets/SetsAskRunner.swift",   # select stills-tour / ask-runner
                "Lumina/Sets/SetsRootView.swift"]                                         # stills-tour reads it
# Native Swift and its XCTests (but Skim's) select no web suite: no lane for the web gate; verify.py's XCTest classes
# after the landing are their check (coordinator 2026-12-04).
NO_LANE = ["docs/*", "Tools/*", "*.md", "Lumina/*.swift", "LuminaLogicTests/*", "Tests/linux-swift/*"]


HANDOFF = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "design/handoff")


def web_source_lane(f, files=()):
    """A page copy in Lumina/Sets/Web takes its source's lane: in design/handoff/lumina-skim only → video (lumina-cut.js
    matched the stills pattern lumina-*), in lumina-cull or lumina-ingest only → stills; else None (the patterns decide).
    The source is looked for in this checkout and among `files` (a new page file lands with its source)."""
    if not f.startswith("Lumina/Sets/Web/") or "/" in f[len("Lumina/Sets/Web/"):]:
        return None
    b = f[len("Lumina/Sets/Web/"):]
    has = lambda d: f"design/handoff/{d}/{b}" in files or os.path.exists(os.path.join(HANDOFF, d, b))
    skim = has("lumina-skim")
    stills = has("lumina-cull") or has("lumina-ingest")
    if skim != stills:
        return frozenset((VIDEO,)) if skim else frozenset((STILLS,))
    return None


def lanes_of_file(f, files=()):
    """→ frozenset of the lanes one path takes (files: the change's other paths, for a Web copy's new source)."""
    if any(fnmatch.fnmatch(f, p) for p in SHARED_FILES):
        return BOTH
    src = web_source_lane(f, files)
    if src is not None:
        return src
    if any(fnmatch.fnmatch(f, p) for p in VIDEO_FILES):
        return frozenset((VIDEO,))
    if any(fnmatch.fnmatch(f, p) for p in STILLS_FILES):
        return frozenset((STILLS,))
    if any(fnmatch.fnmatch(f, p) for p in NO_LANE):
        return frozenset()
    return BOTH


def lanes_of(files):
    out, files = set(), list(files)
    every = frozenset(files)
    for f in files:
        out |= lanes_of_file(f, every)
    return frozenset(out)


def branch_lane(branch):
    """The batch lane by branch name (the video lander, 3d10b993): video landings batch only with each other (the video
    lander lands from land/<name>; a branch naming video), so a Stills or Scripts batch that selects a hundred suites
    never holds a page-only video slice, and the reverse. land_batch's waiters() needs this AND file lanes ⊆ the holder's."""
    return "video" if branch.startswith("land/") or "video" in branch else "other"


def suite_lane(name):
    return VIDEO if name.startswith("skim-") else STILLS


def needs_regate(lanes, moved_files):
    """hot/dev moved by moved_files while a landing in `lanes` gated: True when that move is in one of its lanes (or
    shared), so the gate it ran no longer says what lands."""
    return bool(lanes_of(moved_files) & frozenset(lanes))


def slots(lanes):
    """The guard names held while gating, in lock order; a landing of no lane gates under land-none."""
    return [f"land-{l}" for l in ORDER if l in lanes] or ["land-none"]


SLOT_BASE, SLOT_PER_WAITER, SLOT_MAX = 1800, 600, 2700   # s; a landing holds a slot at most 45 min (AGENTS.md)
SLOT_LOAD = 8                                             # 1-min load the base was measured at


def slot_limit(load, waiters):
    """A lane slot's guard limit: 30 min for one landing (a whole selection takes 21 to 22 on a quiet Mac: at 20 a big branch
    could never land, 2026-12-14), 10 more per other waiter a batch may take, scaled by the 1-min
    load past 8, at most 45 min. The slot's clock covers the gate and the wait for the suite lock, which grow with load:
    at load 20-49 (2026-12-04) gates took 1,200-1,400 s and motion-fix's land-stills was stopped at 1,204 s."""
    t = SLOT_BASE + SLOT_PER_WAITER * max(0, waiters - 1)
    if load > SLOT_LOAD:
        t = t * load / SLOT_LOAD
    return int(min(SLOT_MAX, t))


def run_name(lanes):
    """The gate's web_suites run (test_guard name, unique per running copy) for a landing in these lanes:
    web-suites-land-stills / -video / -both / -none. Never the bare web-suites-land: that is the pre-lanes land.sh's
    (a branch not yet merged with hot/dev), which runs beside the lanes, so the two must not share a name (15:08:20,
    a lane gate and ask-185's pre-lanes gate both named web-suites-land: the second got exit 75)."""
    if not lanes:
        return "web-suites-land-none"
    return "web-suites-land-" + ("both" if frozenset(lanes) >= BOTH else next(iter(lanes)))


def fmt(lanes):
    return " ".join(l for l in ORDER if l in lanes)


def parse(text):
    return frozenset(x for x in (text or "").replace(",", " ").split() if x in BOTH)


# ——— the last step

def loop_dir():
    return os.environ.get("LUMINA_LOOP_DIR") or os.path.expanduser("~/LuminaEvidence/loop")


@contextmanager
def ff_lock(wait=900):
    """loop/.land-ff.lock (flock: a dead holder never keeps it). Held for a merge, a fast-forward and a push."""
    os.makedirs(loop_dir(), exist_ok=True)
    fd = os.open(os.path.join(loop_dir(), ".land-ff.lock"), os.O_CREAT | os.O_RDWR, 0o644)
    t0 = time.time()
    try:
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.time() - t0 > wait:
                    raise TimeoutError(f"the ff lock stayed busy {wait} s")
                time.sleep(0.5)
        yield
    finally:
        os.close(fd)


def _git(*a, cwd):
    return subprocess.run(["git", *a], cwd=cwd, capture_output=True, text=True)


def ff(hot, sha, base, lanes, worktree, branch="", push=False):
    """→ (code, {sha, merged, pushed} | {why}). 0 landed · 3 hot/dev moved in this landing's lane (land again) · 1 refused."""
    with ff_lock():
        if _git("branch", "--show-current", cwd=hot).stdout.strip() != "hot/dev":
            return 1, {"why": f"the hot checkout ({hot}) is not on hot/dev"}
        if _git("status", "--porcelain", "--untracked-files=no", cwd=hot).stdout.strip():
            return 1, {"why": "the hot checkout has uncommitted changes; not touching it"}
        now = _git("rev-parse", "hot/dev", cwd=hot).stdout.strip()
        target, merged = sha, None
        if now != base and _git("merge-base", "--is-ancestor", now, sha, cwd=hot).returncode != 0:
            moved = [f for f in _git("diff", "--name-only", base, now, cwd=hot).stdout.splitlines() if f]
            if needs_regate(lanes, moved):
                return 3, {"why": f"hot/dev moved to {now[:8]} in this landing's lane "
                                  f"({fmt(lanes_of(moved) & frozenset(lanes))}) while the gates ran; land again (it merges the new hot/dev)"}
            m = _git("merge", "-q", "--no-edit", "-m",
                     f"Merge hot/dev {now[:8]} into {branch or 'the branch'} (the other lane moved while this one gated)",
                     now, cwd=worktree)
            if m.returncode:
                _git("merge", "--abort", cwd=worktree)
                return 1, {"why": f"merging hot/dev {now[:8]} (the other lane) conflicts; land again"}
            target = _git("rev-parse", "HEAD", cwd=worktree).stdout.strip()
            merged = {"hot": now, "files": len(moved), "lanes": fmt(lanes_of(moved)) or "none"}
        r = _git("merge", "-q", "--ff-only", target, cwd=hot)
        if r.returncode:
            return 1, {"why": "fast-forward failed: " + (r.stderr.strip().splitlines() or ["?"])[-1]}
        pushed = "not pushed (--no-push)"
        if push:
            p = _git("push", "-q", "origin", "hot/dev:refs/heads/hot/dev", cwd=hot)
            pushed = "pushed" if p.returncode == 0 else "NOT pushed (" + (p.stderr.strip().splitlines() or ["?"])[-1] + ")"
        return 0, {"sha": target, "merged": merged, "pushed": pushed}


def main(a):
    cmd = a[0] if a else ""
    if cmd == "lanes":
        print(fmt(lanes_of(a[1:]))); return 0
    if cmd == "slot-limit":              # 1-min load, waiters in landq → the slot's guard limit in seconds
        print(slot_limit(float(a[1]), int(a[2]))); return 0
    if cmd == "run-name":                # lane names → the gate's web_suites run name
        print(run_name(parse(" ".join(a[1:])))); return 0
    if cmd == "slots":                   # lane names ("stills video", "video", nothing) → guard names
        print(" ".join(slots(parse(" ".join(a[1:]))))); return 0
    if cmd == "ff":
        opts, i = {"--push": False}, 1
        while i < len(a):
            if a[i] == "--push":
                opts["--push"] = True; i += 1
            else:
                opts[a[i]] = a[i + 1]; i += 2
        hot = os.environ.get("LUMINA_HOT_DIR") or os.path.expanduser("~/Library/Caches/com.lumina.dev/hot")
        try:
            code, out = ff(hot, opts["--sha"], opts["--base"], parse(opts.get("--lanes", "")), opts["--worktree"],
                           opts.get("--branch", ""), opts["--push"])
        except TimeoutError as e:
            code, out = 1, {"why": str(e)}
        print(json.dumps(out)); return code
    print(__doc__); return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
