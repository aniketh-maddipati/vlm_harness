#!/usr/bin/env python3
"""The loop's issue queue: ~/LuminaEvidence/loop/issues.jsonl (one issue per line, rewritten under a lock).

  issue.py add --area AREA --title TEXT [--steps TEXT] [--evidence PATH] [--found-by WHO] [--owner WHO] [--tag T]…
  issue.py list [--area AREA] [--open] [--owner WHO] [--tag T] [--json]     what an idle worker pulls from
  issue.py show ID
  issue.py take ID --by WHO                                                 open → taken (owner = WHO)
  issue.py done ID --sha SHA --test TEST                                    fixed in SHA, covered by TEST (a headless test)
  issue.py drop ID --why TEXT                                               not a bug / won't fix / covered elsewhere
  issue.py counts                                                           open issues per area (the scoreboard's column)

Areas: ask-line canvas dock-dnd bursts-faces pro-basics speed native. Status: open → taken → done (or dropped).
A worker pulls its next item with `issue.py list --area <its area> --open`, takes it, fixes it with a headless
test, lands with Scripts/land.sh, then `issue.py done ID --sha <landed sha> --test <the test>`.
LUMINA_LOOP_DIR moves the folder (dry runs).
"""
import argparse, fcntl, json, os, sys, time
from contextlib import contextmanager

LOOP = os.environ.get("LUMINA_LOOP_DIR") or os.path.expanduser("~/LuminaEvidence/loop")
FILE = os.path.join(LOOP, "issues.jsonl")
AREAS = ["ask-line", "canvas", "dock-dnd", "bursts-faces", "pro-basics", "speed", "native"]
OPEN = ("open", "taken")


@contextmanager
def locked():
    os.makedirs(LOOP, exist_ok=True)
    fd = os.open(os.path.join(LOOP, ".issues.lock"), os.O_RDWR | os.O_CREAT, 0o644)
    fcntl.flock(fd, fcntl.LOCK_EX)
    try:
        yield
    finally:
        os.close(fd)


def load():
    if not os.path.exists(FILE):
        return []
    return [json.loads(l) for l in open(FILE) if l.strip()]


def save(issues):
    tmp = FILE + ".tmp"
    with open(tmp, "w") as f:
        for i in issues:
            f.write(json.dumps(i, ensure_ascii=False) + "\n")
    os.replace(tmp, FILE)


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def new_id(issues):
    n = max([int(i["id"][1:]) for i in issues if i["id"][1:].isdigit()] or [0]) + 1
    return f"I{n:03d}"


def add(area, title, steps="", evidence="", found_by="", owner="", tags=(), status="open", sha=None, test=None, note=""):
    """Adds one issue; returns it. Used by scoreboard.py and validator.py too."""
    if area not in AREAS:
        raise SystemExit(f"issue: area must be one of {', '.join(AREAS)} (got {area!r})")
    with locked():
        issues = load()
        i = {"id": new_id(issues), "area": area, "title": title, "steps": steps, "evidence": evidence,
             "found_by": found_by, "owner": owner, "status": status, "sha": sha, "test": test,
             "tags": list(tags), "created": now(), "updated": now()}
        if note: i["note"] = note
        issues.append(i)
        save(issues)
    return i


def update(iid, **fields):
    with locked():
        issues = load()
        hit = next((i for i in issues if i["id"] == iid), None)
        if not hit:
            raise SystemExit(f"issue: no {iid}")
        hit.update(fields, updated=now())
        save(issues)
    return hit


def counts():
    c = {a: 0 for a in AREAS}
    for i in load():
        if i["status"] in OPEN:
            c[i["area"]] = c.get(i["area"], 0) + 1
    return c


def line(i):
    who = f" · {i['owner']}" if i.get("owner") else ""
    fixed = f" · {i['sha'][:8]} · {i['test']}" if i.get("sha") else ""
    tags = f" [{','.join(i['tags'])}]" if i.get("tags") else ""
    return f"{i['id']}  {i['status']:<7} {i['area']:<12} {i['title']}{tags}{who}{fixed}"


def main(argv):
    p = argparse.ArgumentParser(prog="issue.py", description=__doc__.split("\n")[0])
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("add")
    a.add_argument("--area", required=True, choices=AREAS)
    a.add_argument("--title", required=True)
    a.add_argument("--steps", default="")
    a.add_argument("--evidence", default="")
    a.add_argument("--found-by", default="")
    a.add_argument("--owner", default="")
    a.add_argument("--tag", action="append", default=[])
    l = sub.add_parser("list")
    l.add_argument("--area", choices=AREAS)
    l.add_argument("--open", action="store_true")
    l.add_argument("--owner")
    l.add_argument("--tag")
    l.add_argument("--json", action="store_true")
    s = sub.add_parser("show"); s.add_argument("id")
    t = sub.add_parser("take"); t.add_argument("id"); t.add_argument("--by", required=True)
    d = sub.add_parser("done"); d.add_argument("id"); d.add_argument("--sha", required=True); d.add_argument("--test", required=True)
    x = sub.add_parser("drop"); x.add_argument("id"); x.add_argument("--why", required=True)
    sub.add_parser("counts")
    o = p.parse_args(argv)

    if o.cmd == "add":
        i = add(o.area, o.title, o.steps, o.evidence, o.found_by, o.owner, o.tag)
        print(line(i))
    elif o.cmd == "list":
        rows = [i for i in load()
                if (not o.area or i["area"] == o.area) and (not o.open or i["status"] in OPEN)
                and (not o.owner or i.get("owner") == o.owner) and (not o.tag or o.tag in i.get("tags", []))]
        if o.json:
            for i in rows: print(json.dumps(i, ensure_ascii=False))
        else:
            for i in rows: print(line(i))
            if not rows: print("no issues")
    elif o.cmd == "show":
        hit = next((i for i in load() if i["id"] == o.id), None)
        if not hit: raise SystemExit(f"issue: no {o.id}")
        print(json.dumps(hit, ensure_ascii=False, indent=1))
    elif o.cmd == "take":
        hit = next((i for i in load() if i["id"] == o.id), None)
        if not hit: raise SystemExit(f"issue: no {o.id}")
        if hit["status"] == "taken" and hit.get("owner") not in ("", o.by):
            raise SystemExit(f"issue: {o.id} is already taken by {hit['owner']}")
        if hit["status"] not in OPEN:
            raise SystemExit(f"issue: {o.id} is {hit['status']}")
        print(line(update(o.id, status="taken", owner=o.by)))
    elif o.cmd == "done":
        if not o.test.strip():
            raise SystemExit("issue: --test names the headless test that covers the fix")
        print(line(update(o.id, status="done", sha=o.sha, test=o.test)))
    elif o.cmd == "drop":
        print(line(update(o.id, status="dropped", note=o.why)))
    elif o.cmd == "counts":
        print(" ".join(f"{a}={n}" for a, n in counts().items()))


if __name__ == "__main__":
    main(sys.argv[1:])
