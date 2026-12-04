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
  C (B + the persona's asks, as `page-probe.json` says the ask line reads them), C-trust (accept picks, then asks).
  D, "group → pick → sweep" (owner, 2026-12-03, no stars): each of the core's stacks (a single = a group of 1) seen side by
  side (1.2 s + 0.3 s per extra frame), then one of three one-key moves: keep the pick and sweep, keep several (+1 key per
  extra frame), skip the group. Where `G[gid].good` has 2+ he looks again and judges every frame; elsewhere he glances at the
  non-picks. `-good`: a "keep all good" key. `-1`: the first charter (one pick, a second only where good ≥ 2). `-ask`: one
  ask splits the shoot into sections (row × the ask's side), a section of 3+ groups glanced and swept whole or entered.
  `@65/73/85`: the pick a real keep at that rate. What-ifs: `D-fold` (groups = the Debug fold), `D-scene` (his real tries).
  `-rows`: consecutive singles of a row judged in strips of ≤ 6 (one look, 1.2 s + 0.3 s per frame, a key per keep or one
  "none"; `-rowsg` glances them). `-hint`: "looks soft, skip?" where the group's sharpest patch (spot) is under 1650 (a glance +
  1 key; taken back when the glance shows a keeper). `D-mom<gap>x<fp>`: moments as flat groups, grouping-owner's measured rule
  (one core row, gap ≤ gap s, feature prints across the gap ≤ fp, chained). `D-mr<gap>x<fp>`: the same moments as groups he
  opens: one look at the tiles (stacks folded to pick + "N good"), skip it whole or keep several; a wanted stack with good ≥ 2
  is opened, or with `-good` kept whole by the badge's key. A group bigger than 6 pages: one look per 6. The report names the best combo at ≤ 5 min and the fastest at ≥ 90 %.
  Per 500: minutes, recall, full looks, the time split, D's ceiling. Cost
  model and eye in `COST` / `EYE`; Lumina's waits with `--waits '{"advance":…}'`.
- The numbers come from a model. They rank features; they don't time anyone. Photos, names and results stay in `~/LuminaEvidence/prosim`.
