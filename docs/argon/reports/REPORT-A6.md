# REPORT-A6 · Model stall, before number · 2026-12-02 · aea42c69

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

### Stand-in that accepts and never answers

| target | measured? | note |
|---|---|---|
| `:1234` (LM Studio) | **not started** | port in use — brief: start stand-in only when free |
| `:1236` (SigLIP) | **not started** | port in use (owner’s server) |
| `:1240` free-port stand-in + curl | **yes** | `a6-never-answer-curl.json` |

`:1240` curl against a never-answer acceptor (Swift-like timeouts):

| client timeout s | client_ms | error |
|---:|---:|---|
| 5 | 5 020 | `TimeoutError` |
| 8 | 8 002 | `TimeoutError` |
| 10 | 10 001 | `TimeoutError` |
| 30 | 30 001 | `TimeoutError` |
| 60 | 37 130 | `RemoteDisconnected` (stand-in ended mid-wait) |

### Case (e) · SigLIP busy with a 16-image batch

Same as A7 **before** (live `:1236`, single-threaded): `/text` during fill **p50 172 / p95 202 ms** (at rest **9.5 / 10.3**). Batch-16 `/image` alone **180 ms**. See `REPORT-A7.md`.

### Repeat suite (Node-side poll, 2026-12-02T23:41Z)

A second full headless pass (`a6-headless.json`) gave the same shape with tighter clocks: footer **3.2–6.5 ms**, result = stall ±25 ms, key **2.8–3.6 ms**. Conclusions unchanged.

## Not measured
- Stand-in never-answer on **`:1234` / `:1236` against the Mac app** (Swift timeouts) — ports occupied; free-port curl + headless Bridge only.
- Ask-driven `slow` / `fallback` lines in **Lumina Dev** reports (Dev Application Support empty this session; Argon did not type into a window).
- M1 / 8 GB (`LUMINA_REMOTE` unset).
- Forcing a never-resolving `askModel` promise (explicitly invalid: `lib.mjs` swallows it).

## Proposal
- Page/bridge: keep showing `reading…` / `looking for…` immediately (already ≤21 ms); add an Esc/cancel that aborts the in-flight native op (today Esc only clears page state; the delayed `handle()` still completes).
- Claude / Swift (outside Argon files): surface `URLSession` timeout as a footer (“model didn’t answer”) instead of waiting the full resource timeout with no new UI; cancel the task on Esc.
- Treat `lms unload` as a weak fault case unless every instance is gone and auto-reload is disabled.

## Question for Claude
- Should the next stall measure drive Debug Lumina through the page harness (still no manual typing) so `slow` / `fallback` lines appear in `reports/report-*.txt`?
- OK to briefly stop LM Studio / SigLIP on `:1234` / `:1236` for a true never-answer stand-in against Swift timeouts?
