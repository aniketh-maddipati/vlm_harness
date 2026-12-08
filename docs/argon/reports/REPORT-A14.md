# REPORT-A14 · Two live planner misses (boats question, tower widen) · 2026-12-02 · e01ef62c

Hardware: Apple M4 Pro · 24 GB · LMS `qwen3-4b-instruct-2507-mlx` on `:1234` · Evidence: `~/LuminaEvidence/vision-router/shipping/a14-*`, `~/LuminaEvidence/ask-line/live-2026-12-02/NOTES.md`

Prompt text only in [`Tools/loose-phrasing/plan.mjs`](../../Tools/loose-phrasing/plan.mjs). Rewrite `prompt.mjs` left unchanged (edits there cost 58→54 / 57 action exact).

## Reproduce

| ask | path | before | after |
|---|---|---|---|
| `which of these have boats` (cold) | plan | `request: do`, `without: "boats"` | **`request: question`**, steps [] |
| same, rewrite with Showing now: `night sky, then not tower, then not soft` | rewrite follow-up | **`steps: [night sky, not tower, not soft]`** (live miss) | same if preface unchanged — plan path now declines |
| `not the tower` | plan | `without: "the tower"` (already exact) | same; prompt forbids synonym expansion |
| `not the tower` via page grammar | `WORDS.scene.tower` | displays **not tower, or not clock tower, or not skyscraper** | **page fix needed** (below) |

Lines responsible (plan system prompt): the old `"which ones are…?"` → find clause swallowed HAVE-questions; `without` said "in the request's words" but never forbade synonym expansion. Live boats miss was the rewrite follow-up continuing `ctx.showing`; with matcher up, `withPlan` should take the plan's `request: question` and decline (as `Tests/web/ask-plan.mjs` already stubs).

## Numbers (96 + held-out 48)

| candidate | half | plan right | declined clean | wrong shown | rewrite action exact |
|---|---|---:|---:|---:|---:|
| plan-qwen (before) | all | 35 | 11 | 45 | — |
| **plan-a14-after** | all | **38** | 11 | 40 | — |
| plan-qwen | held | 16 | 6 | 23 | — |
| **plan-a14-after** | held | **16** | 7 | 21 | — |
| rewrite v3 (unchanged) | all | — | — | — | **58 / 79** (73 meaning) |
| rewrite v3 | held | — | — | — | **27 / 39** |

No rewrite loss. Plan all-half **+3** right; held-out flat.

## Smallest change
In `plan.mjs` `system()` + two examples:
1. Split quality-find (`which ones are soft?`) from HAVE-question (`which of these have…?` → `request: question`, even as a follow-up).
2. `without`: never translate / expand (tower stays tower, never skyscraper / clock tower / an `or` list).

## Not measured / Claude
- **Mirror the same `psys` / `PEX` lines in `Lumina/Sets/Web/plumbing.js`** (byte copy of the plan prompt; outside Argon files). Without that, live Debug still serves the old prompt.
- **Page scene map** (`design/handoff/lumina-cull/lumina-ask.js` / `WORDS.scene.tower: ['tower','clock tower','skyscraper']`): under `not`, expand only to labels the index actually names as tower — owner ruling 2026-12-02. That OR-list is what the live footer showed; the cold 4B plan was already exact.
- Optional rewrite follow-up preface: if follow-up is a HAVE-question, empty steps + `cant: ["a question"]` (tried; alone still continued the shown plan until the plan path declines).

## Proposal
- Land `plan.mjs`. Claude mirrors plumbing `psys`/`PEX`, then trims `WORDS.scene.tower` (and `towers`) under negation to `['tower']` only (or filter to tags that are the word tower / clock tower when said).
