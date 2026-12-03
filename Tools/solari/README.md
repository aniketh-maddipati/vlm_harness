# Tools/solari: the Linux-capable suites in Solari cloud sandboxes

Dev tooling, not the app (the app's "nothing leaves the Mac" is untouched: it never links this).
Takes the headless page suites off the owner's Mac, where several workers share one CPU.

```bash
bash Tools/solari/run.sh --list                     # the suites (Tools/solari/suites.sh)
bash Tools/solari/run.sh --all                      # every suite in Solari, one sandbox
bash Tools/solari/run.sh --n 4 --jobs 2 grid-zoom inputs ask-line   # some suites, 4 sandboxes × 2 at a time
bash Tools/solari/run.sh --local --all              # the same commands here, one after another (the baseline)
bash Tools/solari/run.sh --archive-only             # build and scan what would be uploaded, upload nothing
bash Tools/solari/run.sh --setup-only [--rebuild]   # (re)build the setup snapshot
```

One line per suite as it ends (`PASS / FAIL / TIME name secs [sandbox]`, the last lines of a failing log),
then one line: result, N, wall time, cost of the run and of all runs. Logs and `results.json`:
`~/LuminaEvidence/solari/<stamp>-remote/`. Exit 0 all pass, 1 a failure, 75 tests off, 2 setup / budget.

## What it does

1. **Archive:** `git archive HEAD` (committed files only: never untracked files, `~/LuminaEvidence`, `/Volumes`),
   minus `docs/` (but `docs/release/TRUST.md`), `.claude/`, `design/handoff/wireframes`, `Tools/parity/report`,
   the ask data (`Tools/ask-words`, `Tools/askplan/examples.json`, `Tools/askplan/fm`, `Tools/loose-phrasing`,
   `Tools/ask-log`), `design/handoff/lumina-skim/screenshots` and any image or video over 64 KB.
   `check_archive` then refuses any RAW / HEIC and any media over 64 KB, and prints the emails and home paths
   left. 2026-12-03: 4.6 MB, 769 files, media = 10 app icons + the 4 synthetic 15 KB clips in
   `Tests/web/fixtures/skim-clips`; one personal string, the owner's bug-report address (32×: the app's
   Report a Bug, the page, its tests; it ships in the app and the public web preview anyway); no home paths.
2. **Setup snapshot:** `setup.sh` in a fresh `base` sandbox (Debian 12, root, egress on): WebKitGTK + xvfb
   (apt), Node v24.18.0 (nodejs.org, checksum checked; the Mac's version), Playwright 1.56.1 Chromium, a venv
   with `Tools/parity/requirements.txt`. Saved as snapshot `lumina-tests-<sha of setup.sh + requirements>`
   (234 s, ≈ $0.01, once); runs boot from it. Change either file and the next run builds a new one.
3. **Run:** N sandboxes from the snapshot (as many as the plan lets: Free stops at 1, 429
   `ConcurrencyLimitExceeded`), the archive uploaded and unpacked in `/work`, suites from one queue,
   longest first (last durations in `~/LuminaEvidence/solari/durations.json`), each under `timeout`.
4. **Teardown:** every sandbox carries `metadata.tool=lumina-solari` and is deleted at the end, on error,
   Ctrl-C / SIGTERM / SIGHUP, at the guard's limit (`test_guard.py run --name solari`, `SOLARI_LIMIT`, default
   3600 s; a second copy is refused) and when `~/LuminaEvidence/.tests-off` appears (checked every 2 s; exit 75).
   Each sandbox also kills itself after 20 min idle, and a run first deletes any a killed -9 run left behind.

## Key, money

- Key: Keychain `solari-api-key`, read by `run.sh` into the runner's environment only (`security … -w`),
  removed from `process.env` before anything starts. Never printed, written, logged or on a command line.
- Cost: per second, Free rates (vCPU-h $0.0525, GB-h $0.0165; 2 vCPU / 4 GB = $0.171/h), estimated from each
  sandbox's lifetime into `~/LuminaEvidence/solari/spend.json`. A run is refused once all runs reach
  `SOLARI_BUDGET` (default $10, the owner's cap). Solari has no usage API: the console's Usage page is the truth.
- Sizes: `SOLARI_CPU` (2), `SOLARI_MEM_MB` (4096), `SOLARI_DISK_GB` (16); Free allows at most 2 vCPU / 4 GB.

## Suites

`suites.sh`, the Linux-capable rows of `Scripts/ci_local.sh` / `lumina.yml`: the lumina-core and ask grammar
fixtures, `ask-ops`, `trust_check`, `make culleval-test / parity-test / masklab-test`, Skim's node tests, the 16
Chromium suites in `Tests/web`, and `webkit.py` under xvfb (Linux only; `--local` skips it on a Mac).
Not here: `Tests/linux-swift` (no Docker in the sandbox), and everything Mac-only (probe, XCTest, WKWebView,
Safari). When `Scripts/web_suites.sh` lands, its map replaces `suites.sh` and this becomes its `--remote solari`.

## Measured (2026-12-03, HEAD bba5057e, Free plan)

| run | wall | pass | cost |
|---|---|---|---|
| Mac, `--local --all`, one after another, 5–6 workers busy | 754 s | 22/24 | — |
| Solari N=1 × 1 job (2 vCPU / 4 GB) | 750 s (boot 62 s) | 20/24 + stills-preview after the `LUMINA_BUILD` fix | $0.033 |
| Solari N=1 × 2 jobs | 412 s (boot 53 s) | 20/24 | $0.017 |
| Solari N=4 / N=8 | not possible: Free allows 1 sandbox at a time (429 `ConcurrencyLimitExceeded`) | | |
| setup snapshot, once | 234 s | | $0.011 (8.4 GB, under the 10 GB free) |

Per-suite times are the Mac's within a few seconds (plumbing-harness 91 vs 106 s, canvas-ops 92 vs 93 s):
the suites mostly wait on the page, so two at a time in one sandbox nearly halves the wall time. Estimate for
N=4 × 2 (Pro plan, 10 at a time): longest suite + boot, about 2.5 min, about the same cost.

Differences from the Mac (findings in the tests, not the runner; Linux = what CI's Ubuntu job sees):
- `ask-words`, `ask-line` fail on Linux Chromium: they clear the line with `Meta+A` (11× in ask-line), which selects
  nothing off a Mac (`ControlOrMeta+A` would). Pass on the Mac.
- `stills-preview` "a new day forgets every shoot" is load-sensitive (a 10 s `waitForFunction` whose timeout is
  swallowed): fails on the busy Mac and at 2 jobs, passes on an idle sandbox.
- `ask-ops` fails everywhere at bba5057e (`ask-ops.json` out of step with `lang.mjs`).
- `webkit` (left out of `--all`): Debian 12's WebKitGTK 2.50 fails the selftest read ("Unsupported result type");
  CI's is Ubuntu 24.04, and a custom Ubuntu image is a paid-plan template.

## SDK

`@solarisdk/sandbox` 0.4.15 (npm, MIT; deps `@solarisdk/core`, `undici`, `ws`), pinned in `package.json` /
`package-lock.json`, installed with `--ignore-scripts` into `Tools/solari/node_modules` (git-ignored).
Docs: https://docs.getsolari.com (sandboxes, api-reference, pricing).
