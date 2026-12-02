# vision-router: the cheapest model that can answer an ask

Research + prototype only. No app code. Everything runs on this Mac (M4 Pro 24 GB); the only URL any script
calls is LM Studio on 127.0.0.1. Photo-derived outputs live in `~/LuminaEvidence/vision-router/`; numbers and
the design are in `REPORT.md`.

| File | What it does |
|---|---|
| `previews.swift` | embedded previews (1024 px, upright) of every ARW in the named folders: what all tiers see |
| `tier1.swift` | Apple Vision per preview: scene labels, OCR (en + zh-Hans), faces, people boxes, saliency boxes |
| `tier2.swift` | Apple Foundation Model (macOS 27, image attachment, guided generation): caption, tags, subject, side, sharp/focus/blown words |
| `tier3.py` | the same record from a local VLM in LM Studio (Qwen3-VL 8B / 4B, MLX 4-bit), plus a subject box |
| `expand.swift` | the on-device model turns an ask's noun phrase into labels / caption words / sign strings (text only) |
| `lexicon.json` (in `~/LuminaEvidence/vision-router/`, not committed: it names the trip's places) | the fixed expansion of the 14 test asks (what a grammar entry would hold), same for every tier |
| `queries.json` (in `~/LuminaEvidence/vision-router/`, not committed) | the 14 find-by-meaning asks |
| `match.py` | ask → hits over each tier's index |
| `quality.py` | a tier's quality words vs the owner's 150 labels |
| `score_find.py` | hits vs the hand-checked truth (`~/LuminaEvidence/vision-router/truth.json`) |
| `run3.sh` | the three tier-3 passes for one model: can't-tell frames, labelled photos at 1024 px, the whole index with 2 requests in flight |
| `verify.py` | live escalation: the VLM says yes / no / can't tell on an index's candidates for each ask |
| `cropask.py` | tier 1's subject box cropped from the 1536 px preview, one focused sharpness question (it didn't help) |
| `boxsheet.py` | subject names + boxes drawn on frames, for hand checking |
| `siglip_embed.py` | SigLIP 2 image index: one fp16 embedding per preview + cost (`~/LuminaEvidence/venv-siglip`, MPS) |
| `siglip_find.py` | text → match probability per photo (the model's sigmoid) |
| `siglip_match.py` | lumina.match research form: plan step content (+ look, without) → scores, per-query cut, sure band (format: shared notes ask-plan-format.md) |
| `siglip_score.py`, `siglip_combo.py` | finds vs truth at top N / thresholds; with the 4B tags (∪ / ∩) |
| `actions/free.cjs` | an ask's free text: the words the grammar doesn't read |
| `sheet.py` | contact sheets for hand checking (`~/LuminaEvidence/venv-parity/bin/python3`, needs PIL) |

Run order (evidence dir `E=~/LuminaEvidence/vision-router`):

```bash
swift Tools/vision-router/previews.swift $E/thumbs 1024 nov=<folder of RAWs> card=<folder of RAWs>
swift Tools/vision-router/tier1.swift $E/thumbs $E/tier1.jsonl
swift Tools/vision-router/tier2.swift $E/thumbs $E/tier2.jsonl
lms ps   # never load a second copy; unload after
python3 Tools/vision-router/tier3.py qwen3-vl-8b-instruct-mlx $E/thumbs $E/tier3-8b.jsonl
python3 Tools/vision-router/match.py $E Tools/vision-router/lexicon.json > $E/hits.json
python3 Tools/vision-router/score_find.py $E/hits.json $E/truth.json
python3 Tools/vision-router/quality.py ~/LuminaEvidence/signals/2026-11-30-labels/labels.json $E/tier2-labels.jsonl
# SigLIP 2 (venv: ~/LuminaEvidence/venv-siglip; models from the local HF cache, offline)
V=~/LuminaEvidence/venv-siglip/bin/python; M=google/siglip2-base-patch16-224
$V Tools/vision-router/siglip_embed.py $M $E/thumbs $E/siglip/base
node Tools/vision-router/actions/free.cjs <ask.js> $E/actions/asks.json > $E/siglip/free-q.json
$V Tools/vision-router/siglip_find.py $M $E/siglip/base $E/siglip/free-q.json > $E/siglip/free-base.json
SIG=$E/siglip/free-base.json node Tools/vision-router/actions/router.cjs +sig …   # actions with SigLIP
```
