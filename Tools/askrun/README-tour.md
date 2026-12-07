# In-app tour (Debug builds only)

- **Run:** `python3 Tools/askrun/tour_run.py` with Lumina Dev running and a shoot open. It walks live-loop's 17 steps (Sort, ⏎ / R, stars and labels, the burst pass, five asks, a temporary view, the Save sheet, ⌘Z back) through the page's own handlers, with no key events and no screen, so the window may be behind others or on another Space. Under 60 s.
- **Output:** `~/LuminaEvidence/live-loop/<sha8>/<step>.png` (a web-view snapshot per step, 1×) and `tour.json` (step, pass, ms, note, the line and footer text). The app writes them to its own cache folder (`getconf DARWIN_USER_CACHE_DIR`/com.lumina.app.dev/tour/), which tour_run.py copies, because its container is closed to other processes.
- **Start state = end state:** every decision is taken back (⌘Z to the depth it found, temp views closed, asks undone); `end.restored` says marks, stars, labels, flags and cuts are as found. Ask history and "uses" are not touched.
- **Code:** `Lumina/Sets/SetsTourRunner.swift` (`#if DEBUG`; the page script between its `BEGIN/END tour.js` markers), checked headless by `node Tests/web/stills-tour.mjs [--shots DIR]`.
