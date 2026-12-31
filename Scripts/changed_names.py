#!/usr/bin/env python3
"""The page suites that name what a Stills page change touches (web_suites.sh --narrow, land.sh's gate).

    python3 Scripts/changed_names.py BASE FILE... -- SUITE...     BASE...HEAD in FILEs; prints the SUITEs, one per line
    (stderr: which names picked them) · exit 3: only names too common to tell suites apart, so no pick

The Stills page keeps whole methods on one long line, so a line's own words say little about the change. Only the
changed part of each line counts: the data-lumina hooks and camelCase names in it, plus the method (JS) or the
data-lumina hook (markup, CSS) it sits in, and key codes (KeyP, ArrowLeft). Comments are left out. A name found in
more than a quarter of the suites (setState, Enter) says nothing about which one covers the change: it is dropped.
"""
import difflib, os, re, subprocess, sys

HOOK = re.compile(r'data-lumina=\\?["\']([a-z0-9-]+)')
CAMEL = re.compile(r'(?<![\w$])[a-z][a-z0-9]*[A-Z]\w*')
KEY = re.compile(r'\b(?:Key[A-Z]|Digit\d|Arrow(?:Left|Right|Up|Down)|Enter|Escape|Backspace|Backslash|Space|Tab)\b')
WORD = re.compile(r'[\w$-]+|\s+|[^\w\s]')
METHOD = re.compile(r'(?:^\s*|[};]\s+)(?:static\s+|async\s+)*([A-Za-z_$][\w$]*)\s*\([^()]*\)\s*\{')
BUILTINS = set("""preventDefault stopPropagation findIndex indexOf lastIndexOf toUpperCase toLowerCase charAt forEach flatMap
    fromEntries getItem setItem removeItem sessionStorage localStorage innerText textContent innerHTML setTimeout clearTimeout
    setInterval clearInterval requestAnimationFrame querySelector querySelectorAll addEventListener removeEventListener
    activeElement tagName getBoundingClientRect translateX translateY padStart toFixed setState shiftKey metaKey ctrlKey altKey
    isFinite parseInt parseFloat hasOwnProperty createElement appendChild""".split())
NOT_METHODS = {"if", "for", "while", "switch", "catch", "function", "return"}


def blank_comments(line):
    """Comments as spaces, so positions stay. A // inside a URL is not one."""
    line = re.sub(r'/\*.*?\*/', lambda m: ' ' * len(m[0]), line)
    return re.sub(r'(?:^|(?<=[\s;}]))//.*$', lambda m: ' ' * len(m[0]), line)


def names_at(line, a, b):
    """The names in line[a:b] and the one it sits in."""
    # a hook is "@name": it counts in a suite only as a quoted word, since "enter" and "home" are also plain English
    hooks = [m for m in HOOK.finditer(line) if m.start() < b]
    out = {"@" + m[1] for m in hooks if m.end() > a} | set(CAMEL.findall(line[a:b])) | set(KEY.findall(line[a:b]))
    if hooks: out.add("@" + hooks[-1][1])
    methods = [m[1] for m in METHOD.finditer(line) if m.start() < b and m[1] not in NOT_METHODS]
    if methods: out.add(methods[-1])
    return out - BUILTINS


def of_pair(old, new):
    old, new = blank_comments(old), blank_comments(new)
    A, B = WORD.findall(old), WORD.findall(new)
    pa, pb = [0], [0]
    for t in A: pa.append(pa[-1] + len(t))
    for t in B: pb.append(pb[-1] + len(t))
    out = set()
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, A, B, autojunk=False).get_opcodes():
        if op == "equal" or not ("".join(A[i1:i2]) + "".join(B[j1:j2])).strip(): continue
        out |= names_at(old, pa[i1], pa[i2]) if i2 > i1 else set()
        out |= names_at(new, pb[j1], pb[j2]) if j2 > j1 else set()
    return out


def of_diff(text):
    out, old, new = set(), [], []
    def flush():
        # a hunk's lines pair up in order; what is left over is a whole line added or taken out
        n = len(old) if len(old) == len(new) else 0
        for a, b in zip(old[:n], new[:n]): out.update(of_pair(a, b))
        for l in old[n:] + new[n:]: out.update(of_pair("", l))
        old.clear(); new.clear()
    for l in text.split("\n"):
        if l.startswith(("diff ", "--- ", "+++ ", "@@")): flush()
        elif l.startswith("-"): old.append(l[1:])
        elif l.startswith("+"): new.append(l[1:])
    flush()
    return out


def named(name, text):
    if name[0] == "@": return re.search(r"""["'`]%s\\?["'`]""" % re.escape(name[1:]), text) is not None
    return re.search(r"(?<![\w$])%s(?![\w$])" % re.escape(name), text) is not None


def pick(names, suites):
    """{suite: [names]} for suites = {name: text}; None when every name found is too common to choose by."""
    hits = {n: [s for s, text in suites.items() if named(n, text)] for n in names}
    found = {n: s for n, s in hits.items() if s}
    telling = {n: s for n, s in found.items() if len(s) <= max(3, len(suites) // 4)}
    if found and not telling: return None
    out = {}
    for n in sorted(telling):
        for s in telling[n]: out.setdefault(s, []).append(n)
    return out


if __name__ == "__main__":
    args = sys.argv[1:]
    if len(args) < 4 or "--" not in args: sys.exit(__doc__)
    cut = args.index("--")
    d = subprocess.run(["git", "diff", "--no-ext-diff", "--no-color", "-U0", args[0] + "...HEAD", "--", *args[1:cut]],
                       capture_output=True, text=True, errors="replace", check=True).stdout
    got = pick(of_diff(d), {s: open(os.path.join("Tests/web", s + ".mjs"), errors="replace").read() for s in args[cut + 1:]})
    if got is None: sys.exit(3)
    for s, why in sorted(got.items()):
        print(s); print(f"{s} ({', '.join(why[:3])})", file=sys.stderr)
