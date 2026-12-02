# REPORT-A7 · SigLIP server throttle (live /text vs /image fill) · 2026-12-02 · (sha at commit)

Hardware: Apple M4 Pro · 24 GB · macOS 27.0.1 · Shoot: November thumbs (`~/LuminaEvidence/vision-router/thumbs/nov-*.jpg`, batch 16) · Evidence: `~/LuminaEvidence/siglip-thread/` · Model: `google/siglip2-base-patch16-224` (local HF cache, `HF_HUB_OFFLINE=1`)

Tool change only: [`Tools/vision-router/siglip_server.py`](../../Tools/vision-router/siglip_server.py). Bench: [`Tools/vision-router/shipping/a7_bench.py`](../../Tools/vision-router/shipping/a7_bench.py). Response shapes unchanged (`/image` → `{emb, ms}`, `/text` → `{emb, scale, bias, ms}`); `/health` keeps `model`/`dim`/`scale`/`bias` and adds `queue` / `text_waiting` / `inflight`.

## Numbers

| config | `/text` rest p50 / p95 ms | `/text` during `/image` fill p50 / p95 ms | batch-16 `/image` client ms | RSS before → after MB |
|---|---|---|---:|---|
| **Before** `HTTPServer` one-at-a-time (live `:1236`) | 9.5 / 10.3 | **171.6 / 201.9** | 180 | 206 → 216 |
| **After** `ThreadingHTTPServer` + model lock, `/text` first (no chunk) `:1237` | 8.8 / 19.4 | 17.7 / **207.3** | 1 431 (cold) | 746 → 369 |
| **After + throttle** same + `IMAGE_CHUNK=4` (release lock between chunks) `:1237` | 11.1 / 18.4 | **55.4 / 66.4** | 756 | 736 → 742 |

Overlap (single concurrent `/image` + `/text`): before, client `/text` sat behind the full batch (~180–186 ms p50). With threading, the socket accepts `/text` immediately; without chunking, p95 still tracks one in-flight 16-photo hold (~207 ms). With chunk-4, worst-case `/text` waits at most one 4-photo slice (~66 ms p95).

`/health` during load reports `queue`, `text_waiting`, `inflight` (measured 0 at idle after runs). Per-request deadline default **60 s** (`SIGLIP_REQ_DEADLINE`, matches `SetsAskSiglip` resource timeout); over deadline → HTTP 503.

## Not measured
- Live `:1236` process swap under a running Lumina Dev ask (Dev was left on the old server until Claude lands; `:1237` held the after numbers).
- November full-shoot fill wall time with chunk-4 vs batch-16 one-shot (only the bench’s 6–10 overlapping batches).
- Swift fill pause when a live ask arrives (`SetsAskSiglip` still starts fills at `.utility` with no ask priority — outside Argon files).
- LM Studio / `:1234` throttle (separate from SigLIP).

## Proposal
- Land this `siglip_server.py` as the Debug SigLIP server; keep `IMAGE_CHUNK=4` (env override). Restart the developer’s `:1236` after land.
- **Claude / app (outside Argon files):** when a live `askMatch` starts, cancel or pause the in-flight SigLIP fill task (`SetsAskSiglip` fill) so the shared `URLSession` and the Mac’s Neural Engine are not contended end-to-end. Measured server-side gain alone: during-fill `/text` p95 **202 → 66 ms**.

## Question for Claude
- Swap the owner’s live `:1236` to this build now, or wait until `cursor/argon` is merged into `hot/dev`?
- Prefer chunk size 2 (lower ask p95, more fill overhead) vs 4?
