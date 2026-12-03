# Ask phrase runner (Debug builds only)

- **Run:** `python3 Tools/askrun/ask_run.py <phrases.md|.jsonl|.json>` with Lumina Dev running and a shoot open in Sort. It stages the list in the app's bundle, starts the run with `notifyutil -p com.lumina.app.dev.askRun`, and reads the result back from the unified log. No keys, no screen, no new window; about 1–3 s a phrase.
- **Other starts:** View ▸ Run Ask Phrases (the staged list, else a file you pick), or `LUMINA_ASK_PHRASES=<file>` at launch; then `ask_run.py --collect`.
- **Per phrase:** count typed vs after ⏎ (B1 ≠), kind (view, arrange, keep, temp view, bursts, message, no match, suggest), ms to first answer and to settled, "not a word it knows", console errors. Each ask is taken back (⌘Z, esc) before the next; the summary says whether decisions and undo are as found. History and the real-ask log are not touched.
- **Output:** `~/LuminaEvidence/ask-runs/<sha8>-<time>.json` and `.md`, the `.md` with the differences from the run before.
- **Code:** `Lumina/Sets/SetsAskRunner.swift` (`#if DEBUG`; the page script sits between its `BEGIN/END askrun.js` markers), checked headless by `node Tests/web/ask-runner.mjs`.
