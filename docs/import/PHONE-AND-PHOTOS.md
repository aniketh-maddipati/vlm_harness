# The iPhone and Mac pictures: bridge ops, access, overlap

Debug builds only (2026-12-30). Release has neither the code nor the keys. Nothing on the phone or in Photos is ever
changed; copies are verified; nothing leaves the Mac. Copying from Photos may download the chosen originals from the owner's iCloud. Both ops answer Photos' page only (not Video's).

## `phoneBrowse`

| `act` | Does | Answers |
|---|---|---|
| none or `state` | nothing before the first yes (`ask: true`); after it, looks for a phone and opens one that was let in | the state |
| `allow` | the one gate: starts looking (**this is when macOS asks**), lets the phone in that shows up, remembered per phone, and opens it | the state |
| `forget`, `off` | forgets this phone · stops looking | the state |
| `list` | `from`, `n` (≤ 500), `kind`: `photo` / `clip`, `only`: `new` (all whose best original is not here yet) or one state | `{total, all, from, items}` |
| `thumb` | `id`, `px` (64 to 1024) | a JPEG `data:` URL, or null |
| `copy` | `ids` (≤ 5000), one file at a time | at the end `{copied: [{id, name, rel, folder, had}], failed: [{id, name, why}], stopped}` |
| `choose` | the folder panel for where copies go | the state |
| `cancel` | stops the copy | the state |
| `match` | works the marks out again (after a folder was added on Import) | the state |

- State: `{ask, link, name, allowed, n, photos, clips, other, counts: {new, better, cloud, maybe, here}, matching, icloud, why, arrived, coming, missed, line, waits, needs, copying: {done, of, failed} | null}`.
- `ask`: true means Lumina has not looked: show "Connect iPhone" and call `allow` on the click. Never call `allow` by itself.
  While macOS's question is open, or after a no, `link` stays `none`: the Mac does not say which.
- `link`: `none`, `seen` (show the gate), `opening`, `locked` (show `why`; it goes on by itself), `reading`, `ready`.
- Item: `{id, name, kind, bytes, at (ms), w, h, sec, live, edited, state, on: [{place: "photos", id} | {place: "folder", folder, rel}]}`. Newest first.
- `state`: `new` not on this Mac · `better` only a lesser copy is here · `cloud` Photos knows it, but the original
  is only in iCloud: the phone's own copy is the quick one · `maybe` could not be told · `here` the original is on this Mac.
- `copy`: `folder` is the Import (shelf) id of the dated folder, `rel` the path in it, `had` true when it was there already.
  `needs: true` means no folder is chosen yet: call `choose`, then copy again. Copies go to `iPhone <day>/iPhone/`, never
  into the open shoot.
- Pushed on every change, if the page defines it: `__lumina.phoneBrowseState(state)`.
- Photos taken while the phone is plugged in are copied by themselves, one at a time, never during a copy that was asked for: `arrived`, `coming`,
  `missed` count them, `line` is the key bar's text, `waits` says why they stay on the phone, `needs` that a folder has to be chosen (`choose`).
  In the open shoot's `iPhone/`, else the day's folder. Clips, and photos that turn up with an old date, are only listed. `__lumina.phoneArrived(listing)` joins them to the shoot.

## `macPhotos`

The same `list`, `thumb`, `copy`, `cancel`; `state`; `allow` (raises macOS's prompt, once); `again` (reads the library again).

- The list grows while `reading` is true (first 300 in 0.6 s, the rest in the background, newest first); marks are not final
  until `matching` is false.
- State: `{access: "ask" | "yes" | "no", reading, n, photos, clips, matching, copying}`. Pushed: `__lumina.macPhotosState(state)`.
- `copy` downloads an original that is only in iCloud (the owner's decision, 2026-12-30: "Allow on Copy"); call it on a click
  only. `copying` then also has `part`, 0 to 1 of the file in hand. Offline, or two minutes with nothing coming, it fails with
  `could not be downloaded from iCloud`; `cancel` ends the one in hand. Browsing, thumbnails and marks never go online.
- Items also have `cloud`: true once the original is known to be only in iCloud.
- Copies land in the same dated folder as the phone's, so one shot copied from both is there once.

Ordinary folders stay Import's. Its folders (cards left out) are what the marks are matched against.

## Access: what was measured, what was not

| | How it is known |
|---|---|
| **With a phone on the cable, looking raises one macOS prompt**: "… would like to access files on a removable volume". It comes from `ptpcamerad` the moment an app looks, before it opens anything; the phone is not shown to the app until the answer | measured on the owner's iPhone, 2026-12-30 (four times) |
| macOS remembers the answer for an app signed as the same developer (Lumina Dev and the shipped app are); an ad hoc build is asked again each time | measured |
| With no phone attached, looking raises no prompt | measured, sandboxed app |
| This phone was trusted by this Mac already: Trust and Allow accessory were not asked. "Locked" flashes by on an unlocked phone | measured; **a phone new to the Mac: not measured** |
| 357 files listed at once (under 0.1 s) after the answer: 197 photos, 145 clips shown. 24 thumbnails in 1.0 s | measured |
| Copying: 6 MB HEIC 0.2 s; 764 MB clip 19 s (39 MB/s). Reading it again to check takes about as long again (263 MB: 6.6 s + 8.4 s) | measured |
| The phone's fingerprint and the Mac's never agree on the same bytes (15 of 15 differ), so neither is used: the phone's bytes are read again and hashed | measured |
| The phone's times are the camera's clock read in this Mac's zone, not the true instant (159 of 159 photos to the second; the true instant for 1) | measured |
| Originals (HEIC as HEIC) can only be asked for after the session opened; asked then, they are given | measured |
| Reading the Photos status raises no prompt; before asking it is "not determined" | measured, sandboxed app |
| Apple's file fingerprint is of the bytes: a renamed copy has the same one, other bytes another; no key needed | measured on test files, sandboxed app |
| A sandboxed app sees no phone without `device.usb` | measured 2026-12-03 |
| ImageCaptureCore on macOS has no permission call of its own (iOS only) | SDK headers |
| macOS has no read-only Photos grant: "add only" or everything | SDK headers |
| With the network off, an original only in iCloud fails with its own error; it is not fetched | measured (242 of 242) |
| Downloading an original from iCloud on Copy: one 13 KB JPEG in 0.5 s, whole, with progress (0.5, 1) | measured on one photo, 2026-12-30; **large files and clips not measured** |
| **Photos keeps the downloaded original on this Mac afterwards**, in its own library, beside Lumina's copy: twice the disk space until macOS clears it | measured right after the copy; when macOS clears it is not known |
| A search for phones that is stopped loses the phone for the rest of the run: a second search never found it (12 s), so Tether → iPhone failed. `PhoneCable` is one search for both, never stopped: handed back and forth 3 times of 3, about 0.1 s each | measured 2026-12-31 (`measure.sh again`) |
| Photos' prompt: one, on the click on `allow`; remembered after that | measured on the owner's library, 2026-12-30 |
| Listing 14,051 items: 20 to 25 s, about 1 ms each to name a file, no faster in parallel. The first 300 in 0.6 s | measured |
| 24 thumbnails 0.2 s, with the network off | measured |
| **Originals on this Mac: 0 of 242** sampled over 2019 to 2026, and 0 of 55 asked another way. All are only in iCloud | measured |
| Asking whether an original is here: about 9 ms each (288 in 2.5 s) | measured; right before and after a download (no, then yes) |

`bash Tools/overlap/measure.sh phone` and `LUMINA_ASK=1 bash Tools/overlap/measure.sh photos` measure these again (the first changes nothing on the phone; the second raises Photos' prompt).

**Without a cable.** The headers name a "proximity" transport (macOS 14) but no way to ask for it, and nothing says an iPhone
offers its library over it. Not tested with a phone. Lumina takes a phone on USB only; AirDrop stays the way without a cable.

## Overlap

![Three ways to show a shot that is in more than one place](overlap-options.svg)

**Decided: A** (the owner, 2026-12-30, passed on by the Import session: "Use option A. Same name and second shows once;
edited exports can hide behind originals"). Contents are checked only when name and time leave it unclear. Accepted cost: an
edited export with its original's name and time has no tile of its own; it is behind the original. B and C are not built.

A is built (`OverlapRule.swift`). On the metadata of 579 real files (300 from an iPhone 15 Pro, the rest Sony RAWs, clips and exports;
`Tools/overlap/`), every file against every other: 11 groups were joined, all 11 the same shot (RAWs with their own
exports, one duplicate), **0 wrong**. Then each of the 300 phone files against a made-up copy of itself:

| The Mac's copy | Known | |
|---|---|---|
| in Photos, or "IMG_1234 (1)", or time zone lost | 297 of 300 | the 3 are JPEGs with no capture time |
| photos converted to JPEG | 297 of 300 | 73 said to be a lesser copy |
| renamed, or time lost, same bytes | 300 once the bytes are compared | `maybe` until then; at most 200 files are compared at a time |
| renamed **and** converted | 0 of 300 | comes up as new: copied twice, never lost |

The changes were made up; the files, names and times are real.

**The owner's phone against the owner's Photos (2026-12-30):** 288 of the phone's 342 shots were found among 14,051, every one with
the same size in bytes, none doubtful. Of the 54 left, 53 share only a reused name (no file of that size there), 1 only a size.
All 288 are `cloud`. Not yet run against folders the phone's shots were copied to.

## Tried in Lumina Dev (2026-12-31)

Mac Photos, whole path: Add tile → macOS's prompt → 12,898 photos and 1,200 clips by day → one HEIC grabbed → folder chosen → copied whole
(5712 × 4284) → Sort opened on it; back on Import it was dim, "1 on this Mac".

What was wrong, and is the page's to fix (`lumina-import.js`, `lumina-files.js`):

- ~~While Tether iPhone is on, the Add tile leaves "iPhone" out and says nothing.~~ Gone: one square, no Tether switch (2026-12-31).
- ~~File ▸ Add from Phone over Import: Import's squares are drawn on top of the phone page.~~ Fixed: the page is over all of Import, which takes no keys behind it.
- ~~The whole library can be grabbed with one ⌘A, and the copy then starts with no question and no look at the free space.~~ Fixed: more than 500 files or 20 GB
  is asked about on the button itself ("Copy all 12,898 photos · 48 GB?", the same press again starts it, esc or a change takes it back), and the Mac refuses a
  whole copy that does not fit before its first file (`PhoneBrowseHost.noRoom`).
- ~~After leaving Import and coming back, ⌘Z no longer takes a grab back.~~ Fixed: a grab's steps last as long as the grab does (not across a page reload).
