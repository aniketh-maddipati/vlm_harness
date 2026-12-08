#!/usr/bin/env python3
"""Files the owner's beat corrections (Skim's answer key, docs/video/TRACKS.md) into the beat test set.

Skim's Save answer key writes one `<sha>.json` per song: {v:1, sha, name, dur, beats, downbeats, d0, by, at}, the sha
being SHA-256 of the song file's bytes. In the app the save panel can put it straight into the truth folder; in a
browser it lands in Downloads. This copies every such file it finds (in Downloads by default, or the files and folders
named) to ~/LuminaEvidence/videoeval/beats/truth/<sha>.json, and also takes a dump of `luminaSkimTruth.all()` (a
JSON object of sha → entry). A newer entry (`at`) replaces an older one; nothing else is touched. Never into the repo.

  python3 Scripts/beats_truth_pull.py [--dry-run] [PATH ...]
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path

TRUTH = Path.home() / "LuminaEvidence" / "videoeval" / "beats" / "truth"
SHA = re.compile(r"^[0-9a-f]{64}$")


def entry_ok(e):
    """An answer key entry: its sha, beats ascending in seconds, downbeats among them."""
    if not isinstance(e, dict) or e.get("v") != 1 or not SHA.match(str(e.get("sha", ""))):
        return False
    b = e.get("beats")
    if not isinstance(b, list) or len(b) < 2 or not all(isinstance(x, (int, float)) for x in b):
        return False
    return all(b[i] < b[i + 1] for i in range(len(b) - 1))


def entries(path):
    """The answer key entries in one JSON file: a single entry, or a luminaSkimTruth.all() dump."""
    try:
        if path.stat().st_size > 8 << 20:
            return []
        o = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError, UnicodeDecodeError):
        return []
    if entry_ok(o):
        return [o]
    if isinstance(o, dict):
        return [v for v in o.values() if entry_ok(v)]
    return []


def files(paths):
    for p in paths:
        p = Path(p).expanduser()
        if p.is_dir():
            yield from sorted(x for x in p.iterdir() if x.suffix == ".json" and x.is_file())
        elif p.is_file():
            yield p


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("paths", nargs="*", default=[str(Path.home() / "Downloads")])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--to", default=str(TRUTH), help=argparse.SUPPRESS)   # tests
    a = ap.parse_args(argv)
    to = Path(a.to)
    if not a.dry_run:
        to.mkdir(parents=True, exist_ok=True)
    n = 0
    for f in files(a.paths):
        for e in entries(f):
            out = to / (e["sha"] + ".json")
            if out.exists():
                try:
                    old = json.loads(out.read_text(encoding="utf-8"))
                    if str(old.get("at", "")) >= str(e.get("at", "")):
                        continue
                except (OSError, ValueError):
                    pass
            print(("would copy " if a.dry_run else "copied ") + f"{e.get('name', '?')} ({len(e['beats'])} beats) → {out}")
            if not a.dry_run:
                tmp = out.with_suffix(".json.tmp")
                tmp.write_text(json.dumps(e, indent=1), encoding="utf-8")
                os.replace(tmp, out)
            n += 1
    print(f"{n} answer key {'entry' if n == 1 else 'entries'} {'to copy' if a.dry_run else 'copied'} · {to}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
