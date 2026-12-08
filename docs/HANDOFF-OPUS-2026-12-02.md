# Continuation prompt for a fresh Opus session · Lumina · 2026-12-02 evening

You are taking over as the **coordinator** of Lumina (native macOS photo-culling app for Sony ARW
shooters, repo `/Users/aniketh/vlm_harness`). The previous coordinator (Fable) ran out of budget;
every worker was told to finish its step, land or commit, and stop. Read this file, then `AGENTS.md`,
then act. The owner wants **very short replies, numbers over prose, a screenshot whenever something is
visible**. Do not recap this file back to them.

## 1. Owner rules (binding, in force today)

- **Work only toward the dev build.** Everything lands in `hot/dev`, the branch checked out at
  `~/Library/Caches/com.lumina.dev/hot` (the "Lumina Dev" app, `bash Scripts/dev.sh --watch`, is built from it).
  Land **fast-forward only**: `git -C <hot> merge --ff-only <branch>`; if refused, merge `hot/dev` into the
  branch first, then ff. After each landing: `python3 Scripts/trust_check.py` must say `all ok`, then
  `git -C <hot> push origin hot/dev:refs/heads/hot/dev` (pushing `hot/dev` as its own GitHub branch is approved).
- **No PRs, nothing to `main`** unless the owner asks. Do not archive sessions unless asked (a batch archive
  was declined today).
- The ask line: any ask becomes a **visible, undoable action or a one-line decline**; "0" rather than nearest
  junk; AI unseen. Nothing leaves the Mac: LM Studio `127.0.0.1:1234`, SigLIP `127.0.0.1:1236`, both Debug-only
  today. New reach (op, URL, entitlement) needs a row in `docs/release/TRUST.md`.
- Never write to the card or change originals; copy never move; `.lumina-bak`; personal data and evidence only
  in `~/LuminaEvidence`.
- Page edits: `design/handoff/lumina-cull/` then `bash Scripts/sets_sync_ui.sh`; `python3 Scripts/page_bytes.py`
  must print `13 / 13`. **No Claude Design zip syncs.**
- Tests: `~/LuminaEvidence/.tests-off` is the owner's kill switch, never remove it. Ask before a screen-owning
  run (`probe.sh`) unless already allowed in the conversation; one at a time. Ask before any model download
  (name, source, size); `lms ps` before `lms load`.
- Computer use: the owner authorised **full computer use on Lumina Dev today** for testing. Background
  `app_*` typing into the WKWebView drops keys and leaks the rest as page shortcuts (it made a keeper once,
  undone); only full-screen `computer_batch` typing is reliable. Wait for the shoot to show before typing:
  Lumina Dev relaunches whenever a Swift change lands in hot/dev.
- **Workers stick strictly to their charter**; scope creep only in service of the charter. Keep them moving
  with `SendMessage`; use computer use to unblock a worker waiting on an app check.
- **At ~80 % of your context, pause every worker and write a new handoff like this one**
  (`docs/HANDOFF-OPUS-<date>.md`), then tell the owner its path.

## 2. Map

| What | Where |
|---|---|
| hot/dev worktree (the dev build) | `~/Library/Caches/com.lumina.dev/hot`, branch `hot/dev`, tip **4988b1fd**, 670 ahead of main, pushed to `origin/hot/dev` at the same sha |
| Coordinator's own worktree | `~/vlm_harness/.claude/worktrees/ask-count-typing`, branch `claude/ask-count-typing` (docs only now) |
| Gemini "Argon" agent (Cursor) | worktree `~/lumina-cursor/argon`, branch `cursor/argon`; task queue `docs/argon/QUEUE.md`, reports `docs/argon/reports/REPORT-A<n>.md`, one line per task in `docs/argon/reports/STATUS.md`; landing protocol is the last section of QUEUE.md (Argon may touch only `docs/argon/**`, `Tools/vision-router/shipping/**`, `siglip_server.py`, `Tools/loose-phrasing/**`, `Tools/culleval/**`, `Tools/masklab/**`; never page, plumbing, Lumina/, rules, CI). Claude lands cursor/argon into hot/dev. After landing, `git -C ~/lumina-cursor/argon merge hot/dev` keeps Argon current |
| Numbers so far | `docs/argon/EVALS.md`; model-process audit `docs/argon/MODEL-PROCESSES-2026-12-02.md` |
| Installed Release app | `/Applications/Lumina.app`, build **1849** from hot/dev 9ade008a (`com.aniketh.lumina`), DMG copies in `~/LuminaEvidence/releases/`. Built with `bash Scripts/release.sh dmg`; Developer ID signed, **not notarised** (no `NOTARY_PROFILE`, the owner has not named a notarytool keychain profile) |
| Live-test evidence | `~/LuminaEvidence/ask-line/live-2026-12-02/` (5 PNGs + NOTES.md), `~/LuminaEvidence/export-dock/open-screen-export-panel-2026-12-02.webp` |
| SigLIP server | `~/LuminaEvidence/venv-siglip/bin/python Tools/vision-router/siglip_server.py 1236` (log `~/LuminaEvidence/vision-router/siglip_server.log`). Without it the ask line says "image match not answering · ⏎ tries again" |

## 3. Landed in hot/dev today (newest first)

| sha | what |
|---|---|
| 4988b1fd | Argon A12 (prompt v3 + validator on llama.cpp), A14 (plan prompt: HAVE-questions decline, `without` exact), A13 (40 Kyoto technical asks + scorer), A9 (culleval join rule) |
| 9ade008a / 91e9224a | **Edit as zoom**: one grid, E / Esc, no Edit step; `Tests/web/edit-zoom.mjs` |
| 7bbafda9 | Fluid canvas drag-and-drop (M / ⇧M), Debug-only |
| 924c8afe | Export dock on Save ⌘4 (`ho*` methods, bridge ops `workingFilesScan/Free`, `filesSaveToChoose/Ask/Set`) |
| f8c762c6 | Lazy 4B indexing |
| 0cbf6aac | Footer: "image match not answering · ⏎ tries again" when SigLIP is down |
| 39eb5f34 | Argon A1 (memory budget), A6 (stall before-number), A7 (SigLIP ThreadingHTTPServer, chunk 4) |
| 389261ee / 2b697645 | Ask-line fixes A/B with tests (`Tests/web/ask-plan.mjs`, `ask-chips.mjs`), EVALS.md, process audit, Argon landing protocol |

Checks at 9ade008a: all 14 `Tests/web/ask-*.mjs` ok, plumbing harness ok, 13 / 13 page copies, probe smoke all
PASS except **selftest 1 / 25** (the export-dock check: 0 tiles shown, no clean-up line in WKWebView) → with export-dock.

## 4. Workers (all told to wrap up at 00:40; **owner ruled: archive each one once it is done and landed**; check with `list_sessions {"linked": true}` and `list_events`)

Update 01:00: **export-dock landed fda90963** (Open-screen panel fix, worker queue off React state, selftest wait; archived) and **canvas-dnd landed 8a794489** (DnD refinements; archived). Open from them: `probe.sh selftest` not re-run and the 12-save probe pixel reference is stale until re-recorded (`bash Scripts/probe.sh reference --record`, owner's approval first); the export-dock `⏎ saves` selftest check still fails in WKWebView (fc67cc3b). **import-page landed 38969700** (Open is the Import dock: import line, ⏎ Pick, one Drop dock with Card / Drive / Phone / Folder tiles in the Save dock's chrome, no plumbing change; probe references not re-recorded; archived). **siglip-release landed 64177792** (matcher commit 05fad7e2: SigLIP 2 Core ML image match in the Release app; Release archive 727 MB, binary 2.8 MB, preflight green but for the known D2 WARN; 17 web suites green; LuminaLogicTests 767 run, 3 failures all pre-existing Skim shake tests; not run: `probe.sh`, a headless open of the archive's page; archived). **All seven workers are landed and archived.** Next DMG: `bash Scripts/release.sh dmg` from hot/dev, copy to `~/LuminaEvidence/releases/`, install, confirm the ask line and canvas show in Release on their merged tree, then fast-forward hot/dev themselves (siglip-release then starts the Release archive). If they are idle with the branch still ahead of hot/dev, send them one message to land, or land it yourself after the checks. Their wrap-up reports arrive as `<side-sessions-event>` notes; land what is green, then `archive_session`.

| name · session | branch | charter | state at handoff |
|---|---|---|---|
| export-dock · `local_49aedab9-2a65-4f60-87a2-8f97a3ad0cde` | `claude/export-dock-1308fd` | Export redone like Import: tethers, cached destinations, inline clean-up; owns the selftest 1/25 fail and the **Open-screen bug** (owner screenshot: the native export panel appeared over Open, "you fused export and import in open") | 2 commits unlanded: `1ca9142b` "Open: letting a drive in is access, not the export's panel" + a hot/dev merge. **Land first.** |
| import-page · `local_f72a1c12-3441-44c7-a8eb-9d7ca36e3a71` | `claude/import-page-06577a` | Bring the keep-sort Import wireframe (`design/handoff/wireframes/keep-sort/import-wf.html`) into the page's Open, matched to the export dock, then ship both | 0 ahead, working |
| canvas-dnd · `local_0934d478-2776-4ab9-972b-b7e2ea1e1a33` | `claude/canvas-dnd-cc3698` | Drag-and-drop on the fluid canvas: intuitive, reversible, flexible (landed 7bbafda9; auto-scroll at the edges not done) | 0 ahead, working |
| ask-autocomplete | `claude/ask-autocomplete-e7c856` | done: ask line = text + one grey ghost (⇥ takes / cycles) + one count or decline; word row, crumbs, ↑ button gone | **landed 2065d20f, archived**; not yet seen live in Lumina Dev |
| siglip-release · `local_c6c0e5dd-f4ea-4344-8939-ac17be52e98e` | `claude/siglip-release-03035a` | SigLIP 2 as Core ML inside the **Release** app (search for every user); makes `window.luminaAsk` + fluid canvas Release-visible (gate today `Component.dbg()||window.luminaAsk`); TRUST.md row | 0 ahead, working |
| cf-previews | `claude/cf-previews-8c2699` | done: lumina-beta / lumina-still / lumina-skim.pages.dev all serve hot/dev 9ade008a (recording script in `~/LuminaEvidence/recordings/`, not the repo) | **archived** |
| edit-as-zoom | `claude/edit-as-zoom-9b3793` | done (9ade008a) | **archived** |

A worker that stopped with "committed on branch, not landed" is landed by you (ff rule above) after
`node Tests/web/plumbing-harness.mjs`, the `Tests/web/ask-*.mjs` it touches, and `python3 Scripts/page_bytes.py`.

## 5. Argon (Gemini) state

Done and landed: A1, A6, A7, A9, A12, A13, A14. Held: **A8** (smaller readers; each download needs the owner's
yes). Ready and untaken: A2 (planner LoRA), A3 (thing-word set), A4 (culleval per user), A5 (panorama
signal), A10 (EdgeTAM → Core ML), A11 (nonsense asks). Argon's answers hand **two page edits to Claude**:

1. **A14 / tower**: the page's `WORDS.scene.tower` expands "not the tower" to "not tower, or not clock tower,
   or not skyscraper" (owner ruled 2026-12-02: "not the tower" does not drop skyscrapers). Trim the scene
   map so a `not` on a scene word stays exact.
2. **A9 / culleval join rule** for `lumina-core-v4.js` stacks: today `gap ≤ 2 s ∧ dHash ≤ 6` joins (≥ 28
   always splits). Proposed `gap ≤ 2 s ∧ (dHash ≤ 10 ∨ focusRatio ≥ 0.85)`: over-split 427 → 145, recall
   24 → 72 %, precision stays 100 % on the nine culleval shoots. Score with `make culleval` before adopting.

Numbers that matter (details in `docs/argon/EVALS.md` and the reports): planner prompt v3 **58 / 79** actions,
**29 / 39** held-out, p95 **510 ms**, **3240 MB** on llama.cpp Q4_K_M grammar on (what would ship);
plan path 35 → 38 / 96 after A14; technical asks LMS plan **101 / 157** steps right, 16 unsafe (must-decline
intents shown as do-steps); SigLIP `/text` during a fill p95 202 → 66 ms; stall: footer ≤ 21 ms, keys 7–19 ms
during a model stall, the result itself stalls (no timeout in the page).

Also running in Cursor on 2026-12-02 evening (owner's own prompts, not QUEUE rows): **Gemini is implementing
(1) fixing blown skies and (2) handling all common device inputs.** Both are app work (page / look / Swift),
allowed by the owner (QUEUE.md "App work by Argon"), so expect commits on `cursor/argon` (or another branch)
that touch `design/handoff/lumina-cull/`, `Lumina/Sets/Look/` or `plumbing.js`. Before landing: run the page
fixtures, `node Tests/web/plumbing-harness.mjs`, `page_bytes.py` 13 / 13, `trust_check.py`; a look change
needs the parity gate (`make parity-check`, held-out tolerance in AGENTS.md "Parity"); a device-input change
must keep the probe's key / scroll scenarios green (`probe.sh smoke`, ask first). Ask the owner which branch
Gemini is on if STATUS.md does not say.

## 6. Open owner decisions

- Notarised DMG: needs the notarytool keychain profile name (`NOTARY_PROFILE`).
- Archiving finished sessions: declined today; ask again only when asked.
- A8 downloads (Qwen3-1.7B / 0.6B / Qwen2.5-3B GGUF): waiting on a yes per file.
- Adopt the A9 join rule and the tower trim in the page (both change culling behaviour; show the numbers first).
- Deweed: 11 retired wordings ("keeps" → "keepers"), demo layer (`localStorage` 69×, "Chrome / own tab" 5×,
  zip 4×), one "Edit ⌘3" string, ≈ 20 dead page methods (`actSel backClear cacheBytes clearCache cssR extend
  extendRows hoDeleteInFinder hoForgetSave hoPutBack hoStars hoState hoText hoTrash hoUpdate landView
  mouseScrub regionDown removeAll renderVals rowAll simCard sweepOpen toggleSel`). Planned as its own
  session **after** export-dock and import-page land (they touch the same methods).

## 7. Next three steps

1. Read each worker's final report (`list_events`), land `claude/export-dock-1308fd` (fixes the Open-screen
   panel), then every other branch that is green; push `hot/dev`; `git -C ~/lumina-cursor/argon merge hot/dev`.
2. Re-run `bash Scripts/probe.sh smoke` (ask first) and the live ask-line pass with full computer use on
   Lumina Dev; screenshots to `~/LuminaEvidence/ask-line/live-<date>/`; forward misses to Argon as A15+ rows.
3. siglip-release has landed: `bash Scripts/release.sh dmg`, copy to `~/LuminaEvidence/releases/`, install to
   `/Applications`, relaunch, and confirm the ask line and fluid canvas show in Release. Then start the deweed
   session.
