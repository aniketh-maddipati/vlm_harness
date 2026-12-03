# prosim

Simulated pro culling passes (a wedding pro, a travel pro) over the owner's real shoots, scored against the real
keeps. Measures only; changes nothing in the page or the core.

```bash
node Tools/prosim/page-probe.mjs   # the real page in Chromium: what K / R / ⏎ / 1–5 do, what each persona phrase parses to
node Tools/prosim/sim.mjs          # personas × conditions → ~/LuminaEvidence/prosim/<date>/sim.md, sim.json
```

- `load.mjs`: a shoot from `~/LuminaEvidence/culleval/shoots.json` → the page's own core (`Tools/culleval/lib/core.mjs`),
  real keeps through culleval's `matchExports`. Imports Tools/culleval; never edits it. Caches in `~/LuminaEvidence/prosim/cache`.
- `sim.mjs`: conditions A (keys only), B (core: stacks, picks, flags), B-scene (stacks of the same framing within 10 s),
  C (B + the persona's asks, as `page-probe.json` says the ask line reads them), C-trust (accept picks, then asks). Cost
  model and eye in `COST` / `EYE`; Lumina's waits with `--waits '{"advance":…}'`.
- The numbers come from a model. They rank features; they don't time anyone. Photos, names and results stay in `~/LuminaEvidence/prosim`.
