# REPORT-A6 · Model stall, before number · 2026-12-02 · (sha at commit)

Hardware: Apple M4 Pro · 24 GB · macOS 27.0.1 · Mode: headless Chromium + `Tests/web/lib.mjs` `Bridge.slowOps` (page alone; Swift `URLSession` timeouts not in play) · Evidence: `~/LuminaEvidence/model-stall/` (`a6-headless.json`, `a6-lms-unload*.json`, `app-reports/`)

Harness delays `handle()` for `askModel` / `askMatch` by 5 / 30 / 120 s (not a never-resolving promise — `lib.mjs` swallows those). Result run and key run are separate (a letter/Esc during the stall changes `ask.q`).

## Numbers

### Headless: ⏎ → first footer, ⏎ → result, key during stall

| case | first footer ms | footer text | result ms | key latency ms (letter / Esc) |
|---|---:|---|---:|---:|
| askModel 5 s | 21 | `reading…` | **5 009** | 19 (letter) |
| askModel 30 s | 10 | `reading…` | **30 018** | 11 (letter) |
| askModel 120 s | 18 | `reading…` | **120 022** | 10 (Esc) |
| askMatch 5 s | 10 | `looking for “buildings lit up at night”…` | **5 021** | 7 (letter) |
| askMatch 30 s | 11 | `looking for …` | **30 024** | 10 (letter) |
| askMatch 120 s | 16 | `looking for …` | **120 029** | 12 (Esc) |
| both 30 s | 10 | `looking for “night”…` | **30 009** | 7 (Esc) |

Footer appears in **≤ 21 ms** after ⏎ on every stall. Result waits the full `slowOps` delay (±25 ms). Keys stay responsive (**7–19 ms**) while the bridge op is held; Esc closes / clears the ask without waiting for the stall to finish.

### `lms unload` (loopback `:1234`)

| step | ms | note |
|---|---:|---|
| warm chat (model loaded) | 507 | ok |
| `lms unload qwen3-4b-instruct-2507-mlx` | 785 | instance gone; **`:2` duplicate still served** chat in 120–443 ms (HTTP 200) |
| `lms load` again | 5 477 | ok |
| `lms unload` all (4B + VL) | 2 978 | both unloaded |
| chat after unload-all | **4 788** then ~110 | HTTP **200** — LM Studio auto-served / reloaded; not a hard fail |

Unload is **not** a clean “never answers” stall when another instance or auto-reload is present.

### Debug app `reports/report-*.txt` (read only; no ask sent)

Copied under `~/LuminaEvidence/model-stall/app-reports/`. Six lines matched `slow|fallback|hang` across four files today: all **`hang` 3.8–5.6 s · main thread · no bridge op in flight**. **No `slow` / `fallback` ask-stall lines** in those reports (no ask was driven through the app window).

## Not measured
- Stand-in TCP acceptor that never responds on `:1234` / `:1236` against the **Mac app** (Swift timeouts 8/10 and 30/60 s) — headless Bridge only.
- M1 / 8 GB (`LUMINA_REMOTE` unset).
- Forcing a never-resolving `askModel` promise (explicitly invalid: `lib.mjs` swallows it).

## Proposal
- Page/bridge: keep showing `reading…` / `looking for…` immediately (already ≤21 ms); add an Esc/cancel that aborts the in-flight native op (today Esc only clears page state; the delayed `handle()` still completes).
- Claude / Swift (outside Argon files): surface `URLSession` timeout as a footer (“model didn’t answer”) instead of waiting the full resource timeout with no new UI; cancel the task on Esc.
- Treat `lms unload` as a weak fault case unless every instance is gone and auto-reload is disabled.

## Question for Claude
- Should the next stall measure drive Debug Lumina through the page harness (still no manual typing) so `slow` / `fallback` lines appear in `reports/report-*.txt`?
