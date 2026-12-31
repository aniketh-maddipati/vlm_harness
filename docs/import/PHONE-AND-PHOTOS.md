# The iPhone and Mac pictures: bridge ops, access, overlap

Debug builds only (2026-12-30). Release has neither the code nor the keys. Nothing on the phone or in Photos is ever
changed; copies are verified; nothing leaves the Mac. Both ops answer Photos' page only (not Video's).

## `phoneBrowse`

| `act` | Does | Answers |
|---|---|---|
| none or `state` | starts looking for a phone; opens one that was let in before | the state |
| `allow` | the one gate: lets this phone in, remembered per phone, and opens it | the state |
| `forget`, `off` | forgets this phone · stops looking | the state |
| `list` | `from`, `n` (≤ 500), `kind`: `photo` / `clip`, `only`: `new` (all whose best original is not here yet) or one state | `{total, all, from, items}` |
| `thumb` | `id`, `px` (64 to 1024) | a JPEG `data:` URL, or null |
| `copy` | `ids` (≤ 5000), one file at a time | at the end `{copied: [{id, name, rel, folder, had}], failed: [{id, name, why}], stopped}` |
| `choose` | the folder panel for where copies go (the tether's folder) | the state |
| `cancel` | stops the copy | the state |
| `match` | works the marks out again (after a folder was added on Import) | the state |

- State: `{link, name, allowed, n, photos, clips, other, counts: {new, better, maybe, here}, matching, icloud, tether, why, copying: {done, of, failed} | null}`.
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
| Looking for a phone raises no prompt, with or without the USB key | measured, sandboxed app, no phone attached |
| Reading the Photos status raises no prompt; before asking it is "not determined" | measured, sandboxed app |
| Apple's file fingerprint is of the bytes: a renamed copy has the same one, other bytes another; no key needed | measured on test files, sandboxed app |
| A sandboxed app sees no phone without `device.usb` | measured 2026-12-03 |
| ImageCaptureCore on macOS has no permission call of its own (iOS only) | SDK headers |
| macOS has no read-only Photos grant: "add only" or everything | SDK headers |
| With the network off, an original only in iCloud fails with its own error; it is not fetched | SDK headers; the code path tested on a fake |
| **Which prompts a real phone raises, and when** (Allow accessory, Trust, locked) | **not measured: needs the phone** |
| **List time, thumbnail and copy speed, whether the phone gives fingerprints** | **not measured: needs the phone** |
| **Photos' prompt, list time, share of originals only in iCloud** | **not measured: needs the owner's click** |

`bash Tools/overlap/measure.sh phone` and `LUMINA_ASK=1 bash Tools/overlap/measure.sh photos` measure the last three.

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

The changes were made up; the files, names and times are real. Not yet run against a real phone's list or a real Photos library.
