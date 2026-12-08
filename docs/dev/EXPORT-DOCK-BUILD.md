# Export's ask on the dock: how it was built

Stills, the Export step (`⌘4`). Built 2026-12-07 and 2026-12-08 on `claude/skim-stills-export-ideas-046628`
(session `4c1518f6`, area `dock-dnd`). This note is for whoever changes it next, or has to rebuild it from git.

## What it is

- The ask on Export rests as a **circle** above the key bar. It opens to a **line** when the pointer rests near it or
  on `/`. After ⏎ it grows into the **plan**: each step, what it does, why. ⏎ again exports. Esc or ⌘Z puts Export
  back as it was.
- The **tiles** are placed and sized by the page, so a plan can reshape them: the tethered place goes wide and shows
  what lands there, Phone stands tall, the places the plan leaves out fold to pebbles. By hand they are squares.
- **At rest** a tile is its title and Export is one line. What is under a title, Finder and the chips show only with
  the pointer or the focus on that tile.
- It replaced the four-question export conversation of 2026-12-07 (`31d39abd`).

The owner's words that shaped it, in order:

1. "it should be either manually clicked or prompt driven agent … primitives here that can be dynamically put together
   and justified for the reasoning path the agent decides is best for that action or just stay out of the way"
2. "need the prompt to be on the dock and then it be bigger and the control for the system if you want, otherwise folds
   into a circle and intelligent folds in and out when your cursor is in the proximity. the import and export elements
   need to be infused with the magic dust of fluid canvas so that they can be resized and reshaped by the prompt"
3. "less buttons, use ephemerals instead and dont crowd the titles", then "even less crowded. buttons can be somewhere
   else"

## Where it lives

Everything is in the page, `design/handoff/lumina-cull/Lumina Sets v12.dc.html` (copied byte for byte to
`Lumina/Sets/Web/`). No native code, no bridge op, no new storage key. Find things by name; line numbers drift.

Template (by `data-lumina`):

| Element | What |
|---|---|
| `ask-orb-dock` › `ask-orb` | the ask. Root level, **outside** the Sort-only `ask.any` block. `data-state`: `circle`, `line`, `plan`, `busy` |
| `orb-plan` › `orb-note`, `orb-steps` › `orb-step` (`data-v`, `orb-what`, `orb-why`), `orb-left`, `orb-keys` › `save-ask-back` | the plan. The grid row animates `0fr → 1fr` |
| `orb-line` › `save-ask-q` (the input), `pattern-chip` (recent asks), `save-ask-say` (what ⏎ would set) | the line |
| `save-dock` › `[data-fl=plus\|dest\|phone\|act]` wrappers | the fluid tiles. Each wrapper is `position:absolute` with `width`, `height`, `transform:translate()`; the old tile sits inside at 100 % |
| `dest-tree`, `dest-why`, `phone-row`, `phone-why` | what a reshaped tile shows while a plan is up |
| `export-how` › `export-sum`, `export-kinds`, `export-shape` (`shape-fold`, `shape-name`) | Export's quiet line and the chips that take its place |
| `[data-eph="1"]`, `[data-eph="sum"]` | ephemerals: shown (or hidden) by `:hover` / `:focus-within` on their tile. The rules are in the Handoff `<style>` block |

Logic (methods on the page's component):

| Method | What |
|---|---|
| `orbProx(e)` | window `mousemove`. Opens within 120 px after 70 ms at rest, folds beyond 90 px after 380 ms. Ignores a pointer with a button down (a drag) |
| `XA_WORDS`, `XA_FILL`, `xaWords(q)` | the line's own words: phone, Lightroom, archive, by day, one folder, renamed, names kept. What is left over goes to the ask engine. "to archive" is a place, not the archive preset |
| `xaGo()` | ⏎ on words. Own words first (`hoKindsSet`, `hoPref`), the rest through `LuminaAsk.surface('export')` and `xaApply`. Sets `state.xa = {q, plan:{ask, why, left, b4, asIs, note}}`. Words it cannot read: `asIs`, nothing changes |
| `xaRun()`, `xaDone()`, `xaRemember()` | ⏎ on a plan: Export's own guards, then the export; the plan is cleared; the ask is remembered |
| `xaBack()`, `xaLive()`, `xaSnap()` | Put back. Engine undo ops first, then only what the ask's own words moved (from `b4`), and Export's history is trimmed to its length before the ask |
| `xaKey(e)` | ⏎, esc (plan → put back and keep the line; empty → leave), ⌘Z on an untouched plan → put back, Tab does nothing |
| `xaSteps(xp, X)` | the plan, read off Export as it stands: take, copy, render, write, arrange, send, check. A step the ask set carries its reason; one it left says "As it was."; one changed by hand since says "Set by hand." |
| `xaView(busy, X)` | every value the orb's template reads (`orb.*`) and `ho.orbPad` |
| `hoTree(plan, kd, ph, to)` | the first keep's files as they will land (was `talkTree`) |
| `patList`, `patPut`, `patSave`, `patUse` | remembered asks in `localStorage['lumina-v4-patterns']` (at most 12 kept, 3 shown) |
| in `handoffView()` | the tile layout (`SH`, `MIN`, `pebW`, `put`), `o.sum`, `o.shapes`, `o.dkRef` |
| in `renderVals()` | `out.orb`, with `bot` above the key bar |
| in `luminaCommand` | Undo with the caret in the ask: the ask put back, else Export's last step |

State: `state.xa`, `state.orbNear`, `state.orbFoc`, `this._xaUndo`. Refs: `xaRef` (the input), `dkRef` (the tiles' box).

### Numbers worth knowing

- Tile shapes: pebble `[name width, 56]` (the `+` is a 56 px circle), square `[B, B]`, tall `[min(220, W), 340]`,
  wide `[min(430, W), max(B, 250)]`. `B` is what the old grid gave (`repeat(auto-fill, minmax(210px, 250px))`, gap 14).
- With a plan, tiles narrow toward floors (`MIN`) before a row breaks. By hand nothing narrows: same columns as before.
- The orb is 64 px as a circle, `min(760, vw − 32)` open. Steps are one row each (step, what, why) from 700 px up,
  stacked below.
- `ho.orbPad` is a spacer under the content so it can scroll clear of the orb.

## How it was built, in order

1. **Mock first.** A standalone `.dc.html` mock, published as a private artifact and iterated with the owner
   (three rounds) before the page was touched. The mock is now behind the page; the page is the truth.
2. **Merge hot/dev in**, then map the Export code by name: template elements, `handoffView`, the old `xa*` line,
   the `talk*` conversation, `pat*`.
3. **Write the new pieces as files** outside the repo: two template fragments (the dock, the orb) and three JS
   fragments (words and patterns, tile layout, the ask).
4. **Patch the page bottom to top** with a small script that asserts each target line's prefix before replacing it
   (the page has 800 KB of very long lines; an editor diff is unreadable). Bottom to top keeps earlier line numbers
   valid.
5. **Sync and load it headless**: `bash Scripts/sets_sync_ui.sh`, then a throwaway driver on `Tests/web/lib.mjs`
   that walks every state and saves a screenshot of each. Read the states as text first, then the pictures.
6. **Rewrite the two tests** that held the old behaviour (`Tests/web/tethers.mjs`, `Tests/web/ask-export.mjs`).
7. **Run what the change selects** (`bash Scripts/web_suites.sh`), then the owner's notes (ephemerals, title-only
   tiles), each followed by the two tests and a new recording.
8. **Commit, land** (`bash Scripts/land.sh --by <session> --area dock-dnd`).

## Traps (each cost time)

- **The orb's markup must sit outside `<sc-if value="{{ ask.any }}">`.** That block is Sort's; inside it the orb
  never rendered on Export although its values were right.
- **A headless page restyles when asked.** A `:hover` / `:focus-within` fade read once with `getComputedStyle`
  returns the start value and only then starts the transition. In a test: read, wait, read again.
- **Playwright checks the hit target before it moves the pointer.** `pointer-events:none` on a hover-revealed button
  makes its click time out. The buttons take clicks whenever the pointer is on their tile; opacity alone hides them.
- **Focus in the ask swallows the menu's Undo.** `luminaCommand('undo')` is a synthetic key and the page ignores
  keys while a field has the focus. Hence the explicit branch in `luminaCommand` and ⌘Z in `xaKey`.
- **Put back restores only what moved.** Writing every pref back made Save's prefs differ from the same change made
  by hand (a test compares them).
- **`go` / `free` asks ("now", "free") run at once.** They get no plan; the report goes to Export's own say line.
- **The test stand-in for the Mac writes sidecars for real** (`Bridge` `writeSidecars` with `dir`). A script that
  tethers `/Volumes/T7` writes `.xmp` files onto the real drive when it is mounted. Use a temp folder named T7.
  (This happened once here: three test sidecars at the T7's root, found and removed the same hour.)
- **`ask-speed` is red under load on hot/dev's own page.** Measured the same hour: hot/dev 27 to 28 ms, this branch
  25 to 26 ms, bar 16.7 ms, 1-min load 13 to 21. Compare on hot/dev before blaming a change.
- **Only one suite set runs on the Mac at a time.** A rerun can wait 20 minutes for the slot; a single
  `node Tests/web/<name>.mjs` under `test_guard.py run --name … --limit …` does not.
- zsh aborts a `&&` chain on `rm dir/*` with no match.

## Checks

```bash
node Tests/web/tethers.mjs        # the dock: tiles, tethers, Phone, the orb, the plan, ephemerals, remembered asks
node Tests/web/ask-export.mjs     # the ask on Export with and without the ask engine; what it may never do
bash Scripts/web_suites.sh        # everything the change selects
python3 Scripts/page_bytes.py     # 19 / 19
python3 Scripts/trust_check.py
```

Last full pass of the 65 selected suites (before the ephemerals pass): 63 passed; `canvas-ops` is a known red in
`~/LuminaEvidence/loop/baseline.json`, `ask-speed` as above. After the ephemerals pass the 14 closest suites: 13 passed,
`ask-speed` as above.

Evidence (recordings and stills of every state): `~/LuminaEvidence/export-orb/2026-12-08/`.

## Git history

One branch, `claude/skim-stills-export-ideas-046628`, landed through `Scripts/land.sh`. A side branch,
`claude/export-talk-046628`, held the conversation and was merged back (`bb713101`).

| Commit | When | What |
|---|---|---|
| `5f431ebe` | 12-07 11:08 | Export's places as tiles, Open's tiles in reverse: places first, the Export tile last |
| `a302c76d` | 12-07 11:31 | The Phone place (a 2048 px sRGB set in a Phone folder) and the proof line |
| `35467901` | 12-07 12:21 | hot/dev: the landing of the two above (batch) |
| `31d39abd` | 12-07 11:55 | The four-question export conversation, the folder and name pattern (`hoPat`, `hoPatFiles`), saved patterns. Never landed by itself |
| `3a42c722` | 12-07 14:06 | Edit: a carried look waits for both photos to be measured (found while testing; on hot/dev as `3c78ea11`) |
| `99c6d3db` | 12-08 13:14 | **This build**: the orb, the plan, fluid tiles, ephemerals; the conversation removed; both tests rewritten |
| `621ce99c` | 12-08 13:40 | hot/dev: the landing of `31d39abd` and `99c6d3db` together (gate: page bytes ok, trust ok, suites 77 passed, 3 red that are red on hot/dev too) |

To rebuild or review:

```bash
git show 99c6d3db --stat                       # 4 files: the page, its byte copy, two tests
git show 99c6d3db -- Tests/web                 # the behaviour, as checks (readable; the page diff is not)
git diff 31d39abd 99c6d3db -- "design/handoff/lumina-cull/Lumina Sets v12.dc.html" | grep '^[-+]' | cut -c1-200
git log --first-parent --no-merges claude/skim-stills-export-ideas-046628 -- "design/handoff/lumina-cull/Lumina Sets v12.dc.html"
```

What survives from `31d39abd` in the page: `hoPat`, `hoDay`, `hoPatFiles` (the folder and name pattern), `patList` /
`patPut` and the storage key. What `99c6d3db` removed: `TALK`, `TALK_HOW`, `TK0`, `talk*`, `tkRef`, `patName`,
`patIs`, `patForget`, the `export-talk` and `save-ask` markup.

The fragments and patch scripts lived in a session scratch folder and are gone; the commit is the record.

## Not done

- **Open (import)**: the same orb and fluid tiles on Open. Real import ops are few (no partial-day read; copy-first is
  Debug Ingest), so Open's asks must map to real things only. Open's tiles still carry their labels.
- **Skim**: the same on the video side. Other sessions own Skim's ask (`Tests/web/skim-ask-*`).
- **Sort's ask line** is unchanged: it does not rest as the circle.
- **The result card** still has Show in Finder and Open in Lightroom as buttons.
- **A planner model for Export / Open asks** (Tinker was offered): needs a step language and a checker first
  (`Tools/ask-planner`, `Tools/askplan/lang.mjs`). Nothing was trained or spent.
- Owner decisions still open: an AirDrop sheet from Lumina (a trust ruling), a Lightroom preset against "looks are
  never written to XMP".
