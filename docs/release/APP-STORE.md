# Lumina: getting to the App Store

2026-10-01. What exists, what only the account holder can do, and the steps for each release.
Companion files: `THREAT-MODEL.md`, `STRESS-MATRIX.md`, `TASKS.md`. `docs/RELEASE.md` (PR #166)
stays the product-side checklist.

## Where it stands

| Piece | State |
|---|---|
| Release build settings (`Config/Release.xcconfig`): sandbox, hardened runtime, arm64, category, copyright, export compliance, version 1.0.0, build = commit count | Done. Applied by the script only; the project file and day-to-day builds are unchanged |
| Entitlements: `Config/Lumina.entitlements` (SAFETY.md 7) and `Config/Lumina-Sets.entitlements` (+ outgoing network, for the WebView) | Done |
| Privacy manifest (`Lumina/Resources/PrivacyInfo.xcprivacy`): nothing collected, no tracking; a reason for every required-reason API the binary names (user defaults, file dates, disk space, uptime) | Done, in the bundle. Preflight fails if the binary names one the manifest leaves out (2026-10-06) |
| `Scripts/release.sh local` (sandboxed, ad hoc) | Runs: 18 s, preflight passes with 4 warnings |
| `Scripts/release.sh dmg` (Developer ID, signed dmg) | Runs end to end, notarised and stapled (1.0.0 build 563, 2026-10-02; keychain profile `lumina-notary`) |
| `Scripts/release.sh store` (pkg for App Store Connect, `--validate`, `--upload`) | Runs: 1.0.0 build 568 validated and uploaded to App Store Connect on 2026-10-05 (TestFlight). `--upload` asks at a prompt, so it needs a terminal |
| `Scripts/release_preflight.sh` (signature, entitlement allowlist, Info.plist, arm64, page and vendor bytes, privacy manifest, stray files) | Runs; `--strict` fails on the open items |
| The app actually working in the sandbox | Yes on the probe suites: R1a–d, R3 (sandbox in every configuration) and R1e landed. Left: the R1e hand check and the card banner (Prompt 9). The page still needs `network.client` (D2); it blocks http, https, WebSocket and ftp loads itself |

## Decisions only you can make

| # | Decision | Recommendation |
|---|---|---|
| D1 | **Name and bundle id.** App Store names are unique and "Lumina" is very likely taken. `com.lumina.app` may also be registered by someone else. The id names the sandbox container, so it cannot change after the first TestFlight build without losing sessions. | Check both in App Store Connect first. Fallbacks: "Lumina Cull" / `com.anikethmaddipati.lumina`. One line in `Config/Release.xcconfig`. **Decided 2026-10-05: `com.aniketh.lumina`, registered for team QHB498M84T; the App Store Connect record is named "Lumina Editor" (SKU `lumina-mac`).** Day-to-day builds (`install_app.sh`, Xcode) keep the project's `com.lumina.app`, so they have their own container |
| D2 | **Which UI ships in 1.0.** The WebView UI needs the outgoing-network entitlement to start in a sandbox, so the system stops enforcing "nothing leaves the Mac" and SAFETY.md 7 must be amended. The native UI needs no network entitlement. | Ship the WebView with task S1 done and say "blocked by the app" rather than "by the system" in the privacy text. **Decided 2026-10-06: the WebView** (the SwiftUI UI was removed in Phase 6) |
| D3 | **Channels.** Store only, or also a notarised dmg. | Both. The dmg works today and gets friends a build while review runs. Same sandbox, same bundle id. TestFlight build 568 goes to testers now (2026-10-06); a v11 build follows |
| D4 | **Price and territories.** | **Decided 2026-10-06: free, all countries.** The EU listing needs the trader status declaration (App Store Connect ▸ Business) |
| D5 | **Minimum macOS.** | **Decided 2026-10-06: 15** (`Config/Release.xcconfig`, the project). The fresh-machine pass covers 15 and 26 |

## Once (account holder, about an hour)

1. App Store Connect ▸ Apps ▸ +: macOS, the name and bundle id from D1, SKU `lumina-mac`.
2. Certificates: Xcode ▸ Settings ▸ Accounts ▸ Manage Certificates ▸ + **Apple Distribution** and
   **Mac Installer Distribution**. (Only "Developer ID Application" is in the keychain now.)
3. An API key for uploads: App Store Connect ▸ Users and Access ▸ Integrations ▸ Team Keys, role
   App Manager. Save the file as `~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8`. Never in the repo.
4. Notarisation for the dmg:

```bash
xcrun notarytool store-credentials lumina-notary --key ~/.appstoreconnect/private_keys/AuthKey_<KEYID>.p8 --key-id <KEYID> --issuer <ISSUER>
```

5. A privacy policy URL and a support URL (both required by the listing). One static page each.

## Each release

```bash
bash Scripts/release.sh local
```

Sandboxed build for this Mac. Run the stress matrix against it.

```bash
NOTARY_PROFILE=lumina-notary bash Scripts/release.sh dmg --strict
```

The dmg for direct download: signed, notarised, stapled, Gatekeeper-checked, with its SHA-256.

To hand DMGs to people (both apps, checked from quarantine as a recipient's Mac sees them, into
`~/LuminaEvidence/release/<date>/` with SHA-256s and a changes list; nothing is uploaded):

```bash
bash Scripts/publish_dmg.sh both      # or lumina / skim; --ref <ref> (default origin/main)
```

```bash
ASC_KEY_ID=<KEYID> ASC_ISSUER_ID=<ISSUER> bash Scripts/release.sh store --strict --upload
```

Validates with App Store Connect, asks, uploads. The build appears under TestFlight after processing.

### TestFlight from hot/dev (owner 2026-12-03: "TestFlight + link", source hot/dev, standing yes)

```bash
bash Scripts/release.sh testflight --validate        # origin/hot/dev: clean worktree, build, strict preflight, validate
bash Scripts/release.sh testflight <sha> --yes       # … upload without asking, then poll processing
```

A new build of 1.0.0 (build = commit count) from a hot/dev commit, built by that commit's own `release.sh store`
in `~/Library/Caches/com.lumina.dev/testflight/src`, `PREFLIGHT_ALLOW=D2` strict. `--yes` is the owner's standing
yes and holds only when live-loop's tour passed on that commit (`~/LuminaEvidence/live-loop/<sha8>/tour.json`).
Without `--yes` or `--validate` it asks before the upload. After the upload `Scripts/asc.py wait` polls App Store
Connect read-only. Ends in one line: `TESTFLIGHT sha=… build=… processing=… link=…`. Evidence (xcarchive with
dSYMs, logs, `timings.tsv`) in `~/LuminaEvidence/release/testflight/<build>/`. The ids come from
`~/.appstoreconnect/lumina.env` (`ASC_KEY_ID`, `ASC_ISSUER_ID`; not secret, outside the repo); the .p8 stays where it is.

```bash
python3 Scripts/asc.py status        # read-only: 1.0.0's builds, beta review, groups, public link, tester counts
```

Measured 2026-12-03 (hot/dev 889a4b75, build 2113): build + export + strict preflight 105 s, validate 12 s. Every
API call and altool answered `FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED` until the account holder accepts
the pending agreement (App Store Connect ▸ Business).
Then: TestFlight internal group → fresh-machine pass → external group (first external build is
reviewed) → submit for review.

Version: `MARKETING_VERSION` in `Config/Release.xcconfig`, or `VERSION=1.0.1` for one run. The
build number is the commit count, so it rises by itself. A release is always a commit: the script
refuses a tree with uncommitted changes.

## The listing

| Field | Draft / note |
|---|---|
| Category | Photography (set in the build) |
| Subtitle | "Sort a Sony shoot, keys first" (30 characters max) |
| Privacy label | Data Not Collected. True for both UIs: no analytics, no account, no network use |
| Price, territories | Free; all countries (D4) |
| Drafts | `docs/release/listing/` (description, keywords, review notes, privacy and support pages) |
| Export compliance | Answered in the build: SHA-256 only, exempt |
| Screenshots | 2880 × 1800 or 2560 × 1600, 1 to 10. `docs/screenshots` are older keys: retake once the UI is final |
| Review notes | The reviewer has no Sony RAW files. Give a download link to five ARWs you own the rights to and three lines: Open the folder, P keeps, ⌘4 saves (v11). Say that "Save" writes `.xmp` next to the photos and why the folder panel appears |
| Age rating, copyright | 4+; © 2026 Aniketh Maddipati (in the build) |

## Review risks, most likely first

1. **Guideline 2.1, cannot be exercised**: no sample files. Covered by the review notes above.
2. **Sandbox entitlements questioned**: `network.client` with a "no network" claim (D2). Explain in
   the notes: WebKit needs it to start; all content is bundled.
3. **Trademarks (5.2.1, 2.3.7)**: "Lightroom", "Capture One", "Sony" in the description or
   screenshots. Say "writes standard XMP ratings" and "Sony ARW files"; no logos, no "Lightroom-style".
4. **2.3.1, hidden features**: the sample shoot, `?selftest` and the environment switches. Task S4.
5. **4.2, a web page in a wrapper**: the app is local and file-based, with native rendering. Low.
6. **Third-party licences**: React and Babel are MIT; the notice must ship. Task R6.

## Not measured, so not promised

- `release.sh store` has never produced a pkg (no distribution certificate here).
- Whether App Store Connect accepts an arm64-only build with macOS 15 as minimum: expected (the
  rule is 12 or later; build 568 with 14 was accepted), confirmed only by `--validate`.
- Whether the privacy manifest's reasons are checked for a Mac app at all. Shipping it costs nothing.
- The local sandbox check left a container at `~/Library/Containers/com.lumina.app.sandbox-check`
  on this Mac. It holds nothing; remove it in Finder if you like.
