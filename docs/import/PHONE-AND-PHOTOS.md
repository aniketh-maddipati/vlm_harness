# The iPhone and Mac pictures: bridge ops, access, overlap

Debug builds only (2026-12-30). Release has neither the code nor the keys. Nothing on the phone or in Photos is ever
changed; copies are verified; nothing leaves the Mac. Both ops answer Photos' page only (not Video's).

## `phoneBrowse`

| `act` | Does | Answers |
|---|---|---|
| none or `state` | nothing before the first yes (`ask: true`); after it, looks for a phone and opens one that was let in | the state |
| `allow` | the one gate: starts looking (**this is when macOS asks**), lets the phone in that shows up, remembered per phone, and opens it | the state |
| `forget`, `off` | forgets this phone · stops looking | the state |
| `list` | `from`, `n` (≤ 500), `kind`: `photo` / `clip`, `only`: `new` (all whose best original is not here yet) or one state | `{total, all, from, items}` |
| `thumb` | `id`, `px` (64 to 1024) | a JPEG `data:` URL, or null |
| `copy` | `ids` (≤ 5000), one file at a time | at the end `{copied: [{id, name, rel, folder, had}], failed: [{id, name, why}], stopped}` |
| `choose` | the folder panel for where copies go (the tether's folder) | the state |
| `cancel` | stops the copy | the state |
| `match` | works the marks out again (after a folder was added on Import) | the state |

- State: `{ask, link, name, allowed, n, photos, clips, other, counts: {new, better, maybe, here}, matching, icloud, tether, why, copying: {done, of, failed} | null}`.
- `ask`: true means Lumina has not looked: show "Connect iPhone" and call `allow` on the click. Never call `allow` by itself.
  While macOS's question is open, or after a no, `link` stays `none`: the Mac does not say which.
- `link`: `none`, `seen` (show the gate), `opening`, `locked` (show `why`; it goes on by itself), `reading`, `ready`.
- Item: `{id, name, kind, bytes, at (ms), w, h, sec, live, edited, state, on: [{place: "photos", id} | {place: "folder", folder, rel}]}`. Newest first.
- `state`: `new` not on this Mac · `better` only a lesser copy is here · `maybe` could not be told · `here`.
- `copy`: `folder` is the Import (shelf) id of the dated folder, `rel` the path in it, `had` true when it was there already.
  `needs: true` means no folder is chosen yet: call `choose`, then copy again. Copies go to `iPhone <day>/iPhone/`, never
  into the open shoot.
- Pushed on every change, if the page defines it: `__lumina.phoneBrowseState(state)`.
- While Tether iPhone is on, `tether` is true and there is no list: one of them holds the phone at a time.

## `macPhotos`

The same `list`, `thumb`, `copy`, `cancel`; `state`; `allow` (raises macOS's prompt, once); `again` (reads the library again).

- State: `{access: "ask" | "yes" | "no", reading, n, photos, clips, matching, copying}`. Pushed: `__lumina.macPhotosState(state)`.
- Items also have `cloud`: true once a copy found the original only in iCloud (`failed` says `only in iCloud`).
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
| With the network off, an original only in iCloud fails with its own error; it is not fetched | SDK headers; the code path tested on a fake |
| **Photos' prompt, list time, share of originals only in iCloud** | **not measured: needs the owner's click** |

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

The changes were made up; the files, names and times are real. A real phone's list and copies have been read
(2026-12-30), but not yet matched against the folders its shots were copied to, nor against a real Photos library.
