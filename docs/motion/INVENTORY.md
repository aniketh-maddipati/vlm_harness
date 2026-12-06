# Every animation on Lumina's pages (generated: node Tests/web/motion-inventory.mjs > docs/motion/INVENTORY.md)


| file | rows | token | raw | js | loop | off | bound | dead |
|---|---|---|---|---|---|---|---|---|
| Lumina Skim v3.dc.html | 141 | 13 | 37 | 3 | 15 | 3 | 15 | 51 |
| Lumina Sets v12.dc.html | 190 | 156 | 8 | 2 | 2 | 6 | 13 | 0 |
| Lumina Edit v23.dc.html | 67 | 0 | 58 | 0 | 3 | 2 | 4 | 0 |
| lumina-canvas.js | 10 | 8 | 0 | 2 | 0 | 0 | 0 | 0 |
| lumina-views.js | 2 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| lumina-motion.js | 7 | 7 | 0 | 0 | 0 | 0 | 0 | 0 |

### Lumina Skim v3.dc.html

| line | what | property | as written | kind | → token |
|---|---|---|---|---|---|
| 83 | *,*::before,*::after | transition | `none` | off |  |
| 106 | supports (js) | animation-timing-function | `linear(0,1)){` | other |  |
| 108 | lumina=storage-rows],[data-lumina=progress],[data-lumina=ws-find-list] | animation-duration | `400ms` | raw | t3 (was 400 ms) |
| 108 | lumina=storage-rows],[data-lumina=progress],[data-lumina=ws-find-list] | animation-timing-function | `linear(0,0.0351,0.1203,0.2315,0.3521,0.4706,0.5801,0.6768,0.7591,0.8268,0.881,0.923,0.9546` | other |  |
| 109 | [data-lumina=ws-menu] | animation | `lmPop 450ms linear(0,0.0314,0.11,0.216,0.3343,0.4542,0.5679,0.6708,0.7603,0.8353,0.896,0.9` | raw | release spring |
| 110 | [data-rot] | transition | `transform 400ms linear(0,0.0351,0.1203,0.2315,0.3521,0.4706,0.5801,0.6768,0.7591,0.8268,0.` | raw | release spring |
| 111 | [data-knob] | transition | `left 400ms linear(0,0.0314,0.11,0.216,0.3343,0.4542,0.5679,0.6708,0.7603,0.8353,0.896,0.94` | raw | release spring |
| 112 | [data-press] | transition | `transform 400ms linear(0,0.0314,0.11,0.216,0.3343,0.4542,0.5679,0.6708,0.7603,0.8353,0.896` | raw | release spring |
| 113 | [data-press]:active | transition | `transform 90ms ease-out` | raw | t1 |
| 119 | [data-lumina=furled-takes] button[data-strip]::after | transition | `opacity 120ms ease-out` | dead |  |
| 125 | [data-lumina=furled-takes] button[data-strip] | transition | `transform 220ms cubic-bezier(0.2,0.8,0.2,1)` | dead |  |
| 127 | [data-lumina=furled-takes] button[data-strip]:active | transition-duration | `90ms` | dead |  |
| 129 | supports (js) | transition-timing-function | `linear(0,1)){` | dead |  |
| 131 | [data-lumina=furled-takes] button[data-strip] | transition | `transform 450ms linear(0,0.0314,0.11,0.216,0.3343,0.4542,0.5679,0.6708,0.7603,0.8353,0.896` | dead |  |
| 141 | [data-lumina=ws-row][data-loading=true]::after | animation | `lmShimmer 1.1s linear infinite` | loop | loop: stays, still under Reduce Motion |
| 142 | [data-lumina=ws-find-list] | animation | `lmDrop 150ms cubic-bezier(0.2,0.8,0.2,1) backwards` | raw | t1 |
| 144 | [data-lumina=ws-load] span,[data-lumina=ws-find-dots] span | animation | `breathe 1.6s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 145 | ta-lumina=ws-row][data-loading=true]::after,[data-lumina=ws-find-list] | animation | `none` | off |  |
| 148 | t],[data-lumina=ex-details],[data-lumina=ws-new],[data-lumina=ws-plan] | animation | `lmFoldIn 160ms cubic-bezier(0.2,0.8,0.2,1) backwards` | raw | t2 |
| 149 | [data-lumina=memory] | animation | `lmDrop 170ms cubic-bezier(0.2,0.8,0.2,1) backwards` | raw | t2 |
| 150 | [data-lumina=storage-rows] | animation | `lmRise 170ms cubic-bezier(0.2,0.8,0.2,1) backwards` | raw | t2 |
| 151 | [data-lumina=progress] | animation | `lmSlide 200ms cubic-bezier(0.2,0.8,0.2,1) backwards` | raw | t2 |
| 152 | [data-lumina=session] | animation | `fade 180ms ease-out backwards` | raw | t2 |
| 152 | [data-lumina=session] | transition | `background-color 120ms ease-out` | dead |  |
| 153 | [data-lumina=session][data-level="2"] [data-lumina=session-dot] | animation | `breathe 1.2s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 154 | [data-lumina=session-dot] | transition | `background-color 200ms ease-out` | dead |  |
| 155 | [data-lumina=session-fill],[data-lumina=session-bar] | transition | `width 320ms cubic-bezier(0.2,0.8,0.2,1),background-color 200ms ease-out` | dead |  |
| 156 | [data-lumina=session-free] | transition | `background-color 120ms ease-out,color 200ms ease-out` | dead |  |
| 157 | [data-held] | animation | `fade 200ms ease-out backwards` | raw | t2 |
| 158 | [data-lumina=session-fig] | transition | `color 200ms ease-out` | dead |  |
| 159 | [data-lumina=session-said]:not(:empty) | animation | `fade 200ms ease-out` | raw | t2 |
| 160 | [data-rot] | transition | `transform 180ms cubic-bezier(0.2,0.8,0.2,1)` | raw | t2 |
| 227 | -preference){button:not([data-press]):not([aria-disabled=true]):active | transition | `transform 80ms ease-out` | dead |  |
| 267 | [data-lumina=sides-pill],[data-lumina=steps]>div:first-child | transition | `transform var(--t2) var(--ease)` | token | (on tokens) |
| 268 | data-lumina=progress],[data-lumina=ws-find-list],[data-lumina=ws-menu] | animation-duration | `var(--t2)` | token | (on tokens) |
| 268 | data-lumina=progress],[data-lumina=ws-find-list],[data-lumina=ws-menu] | animation-timing-function | `var(--ease)` | token | (on tokens) |
| 269 | [data-rot],[data-knob],[data-press] | transition-duration | `var(--t2)` | token | (on tokens) |
| 269 | [data-rot],[data-knob],[data-press] | transition-timing-function | `var(--ease)` | token | (on tokens) |
| 270 | [data-press]:active | transition-duration | `var(--t1)` | token | (on tokens) |
| 271 | html body [data-lumina=furled-takes] button[data-strip] | transition | `transform var(--t2) var(--ease)` | token | (on tokens) |
| 273 | ? | animation | `fade` | other |  |
| 273 | [style*="animation:fade"] | animation-duration | `var(--t1)` | token | (on tokens) |
| 273 | [style*="animation:fade"] | animation-timing-function | `var(--ease)` | token | (on tokens) |
| 274 | ? | animation | `rise` | other |  |
| 274 | [style*="animation:rise"] | animation-duration | `var(--t2)` | token | (on tokens) |
| 274 | [style*="animation:rise"] | animation-timing-function | `var(--ease)` | token | (on tokens) |
| 276 | abel=Takes],[data-screen-label=Reel],[data-screen-label='Skim empty']) | animation | `fade var(--t1) var(--ease) backwards` | token | (on tokens) |
| 277 | [data-screen-label=Clip] | animation | `fade var(--t2) var(--ease) backwards` | token | (on tokens) |
| 284 | @media (prefers-reduced-motion:reduce){*,*::before,*::after | animation-duration | `1ms` | off |  |
| 289 | ex-ask (inline) | animation | `lmFoldIn 220ms ease-out` | raw | t3 |
| 296 | stale (inline) | animation | `lmFoldIn 220ms ease-out` | raw | t3 |
| 297 | span (inline) | animation | `breathe 1.6s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 306 | sides-pill (inline) | transition | `transform 180ms ease-out` | dead |  |
| 308 | div (inline) | transition | `transform 180ms ease-out` | dead |  |
| 322 | span (inline) | transition | `background 120ms ease-out` | dead |  |
| 322 | span (inline) | transition | `left 120ms ease-out` | dead |  |
| 355 | div (inline) | transition | `transform 180ms ease-out` | dead |  |
| 362 | span (inline) | animation | `breathe 1.2s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 363 | marks-back (inline) | animation | `fade 160ms ease-out` | raw | t2 |
| 364 | span (inline) | animation | `{{ loadAnim` | bound |  |
| 369 | cancel-ask (inline) | animation | `fade 140ms ease-out` | raw | t1 |
| 375 | div (inline) | transition | `width 400ms linear` | dead |  |
| 403 | add-drop (inline) | animation | `fade 120ms ease-out` | raw | t1 |
| 406 | too-big-add (inline) | animation | `fade 140ms ease-out` | raw | t1 |
| 407 | div (inline) | animation | `rise 160ms ease-out` | raw | t2 |
| 416 | mix (inline) | animation | `fade 140ms ease-out` | raw | t1 |
| 417 | div (inline) | animation | `lmFoldIn 180ms ease-out` | raw | t2 |
| 443 | Open (inline) | animation | `rise 160ms ease-out` | raw | t2 |
| 449 | cache-pop (inline) | animation | `rise 160ms ease-out` | raw | t2 |
| 475 | drop (inline) | transition | `background 120ms ease-out, box-shadow 120ms ease-out` | dead |  |
| 480 | airdrop (inline) | transition | `background 120ms ease-out` | dead |  |
| 480 | span (inline) | animation | `{{ adAnim` | bound |  |
| 483 | span (inline) | animation | `breathe 1.2s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 485 | too-big (inline) | animation | `rise 160ms ease-out` | raw | t2 |
| 500 | span (inline) | animation | `{{ rc.anim` | bound |  |
| 511 | card (inline) | transition | `background 120ms ease-out` | dead |  |
| 528 | div (inline) | transition | `width 200ms ease-out` | dead |  |
| 612 | Export (inline) | animation | `{{ exAnim` | bound |  |
| 629 | export-result (inline) | animation | `fade 140ms ease-out` | raw | t1 |
| 644 | rot (inline) | transition | `transform 120ms ease` | dead |  |
| 673 | span (inline) | animation | `lmDot 0.9s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 673 | span (inline) | animation | `lmDot 0.9s ease-in-out 0.15s infinite` | loop | loop: stays, still under Reduce Motion |
| 673 | span (inline) | animation | `lmDot 0.9s ease-in-out 0.3s infinite` | loop | loop: stays, still under Reduce Motion |
| 676 | span (inline) | animation | `lmBar 1.1s cubic-bezier(0.4,0,0.2,1) infinite` | loop | loop: stays, still under Reduce Motion |
| 694 | span (inline) | animation | `lmBar 1.1s cubic-bezier(0.4,0,0.2,1) infinite` | loop | loop: stays, still under Reduce Motion |
| 698 | ws-row (inline) | transition | `background 80ms ease-out` | dead |  |
| 699 | ws-chev (inline) | transition | `transform 120ms ease-out` | dead |  |
| 726 | {{ b.id }} (inline) | transition | `background 80ms ease-out` | dead |  |
| 760 | rot (inline) | transition | `transform 120ms ease-out` | dead |  |
| 770 | rot (inline) | transition | `transform 120ms ease-out` | dead |  |
| 802 | rot (inline) | transition | `transform 120ms ease-out` | dead |  |
| 862 | strip (inline) | animation | `{{ ts.anim` | bound |  |
| 869 | time-step (inline) | animation | `fade 100ms ease-out` | raw | t1 |
| 943 | span (inline) | transition | `transform 160ms ease-out` | dead |  |
| 952 | curve-pt (inline) | transition | `transform 120ms ease-out` | dead |  |
| 960 | slider (inline) | transition | `background 120ms ease-out` | dead |  |
| 966 | slider-value (inline) | transition | `color 120ms ease-out` | dead |  |
| 969 | svgd (inline) | transition | `fill 120ms ease-out` | dead |  |
| 971 | div (inline) | transition | `background 120ms ease-out` | dead |  |
| 972 | div (inline) | transition | `{{ s.tr` | bound |  |
| 973 | slider-detent (inline) | transition | `left 120ms ease-out` | dead |  |
| 974 | div (inline) | transition | `{{ s.tr` | bound |  |
| 974 | slider-thumb (inline) | transition | `background 80ms ease-out,box-shadow 80ms ease-out` | dead |  |
| 984 | Chapters (inline) | animation | `unfurl 180ms ease-out` | raw | t2 |
| 998 | div (inline) | animation | `{{ g.anim` | bound |  |
| 1016 | Takes (inline) | animation | `unfurl 180ms ease-out` | raw | t2 |
| 1027 | div (inline) | animation | `{{ f.anim` | bound |  |
| 1049 | Clip (inline) | animation | `unfurl 180ms ease-out` | raw | t2 |
| 1051 | nav-back (inline) | animation | `{{ backAnim` | bound |  |
| 1060 | pic (inline) | transition | `opacity 120ms` | dead |  |
| 1062 | div (inline) | animation | `{{ it.anim` | bound |  |
| 1063 | video (inline) | transition | `opacity 120ms` | dead |  |
| 1064 | viewer-preview (inline) | transition | `opacity 120ms ease-out` | dead |  |
| 1065 | viewer-look (inline) | transition | `opacity 120ms ease-out` | dead |  |
| 1077 | scrub-skim (inline) | transition | `opacity 0.1s` | dead |  |
| 1095 | no-keep (inline) | animation | `fade 100ms ease-out` | raw | t1 |
| 1125 | span (inline) | transition | `transform 160ms ease-out` | dead |  |
| 1134 | curve-pt (inline) | transition | `transform 120ms ease-out` | dead |  |
| 1142 | slider (inline) | transition | `background 120ms ease-out` | dead |  |
| 1148 | slider-value (inline) | transition | `color 120ms ease-out` | dead |  |
| 1151 | svgd (inline) | transition | `fill 120ms ease-out` | dead |  |
| 1153 | div (inline) | transition | `background 120ms ease-out` | dead |  |
| 1154 | div (inline) | transition | `{{ s.tr` | bound |  |
| 1155 | slider-detent (inline) | transition | `left 120ms ease-out` | dead |  |
| 1156 | div (inline) | transition | `{{ s.tr` | bound |  |
| 1156 | slider-thumb (inline) | transition | `background 80ms ease-out,box-shadow 80ms ease-out` | dead |  |
| 1184 | dock (inline) | animation | `{{ dt.anim` | bound |  |
| 1220 | kbd (inline) | transition | `background-color 240ms ease-out` | dead |  |
| 1223 | span (inline) | animation | `{{ progAnim` | bound |  |
| 1232 | span (inline) | animation | `fade 100ms ease-out` | raw | t1 |
| 1238 | well (inline) | transition | `background 120ms ease-out, box-shadow 120ms ease-out` | dead |  |
| 4655 | try | Element.animate | `.animate([{transformOrigin:'0 0', transform:'translate(' + dx + 'px,' + dy + 'px) scale('` | js |  |
| 4657 | else if (fade) { try | Element.animate | `.animate([{opacity:0.3}, {opacity:1}], {duration:200, easing:'ease-out'}); } catch (x) {}` | js |  |
| 4680 | if (Component.MOTION && !now && Math.abs(s - 1) > 0.004) { try | Element.animate | `.animate([{transform:'scale(' + s + ')'}, {transform:'scale(1)'}], {duration:280, easing:'` | js |  |
| 5943 | backAnim (js) | animation (js value) | `press 140ms ease-out` | raw | t1 |
| 6171 | return | animation (js value) | `cutIn 220ms ease-out ` | raw | t3 |
| 6290 | return this.recentList().map(r => | animation (js value) | `breathe 1.6s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 7258 | adVals() | animation (js value) | `breathe 1.6s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 7910 | loadAnim (js) | animation (js value) | `breathe 1.2s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 7912 | progAnim (js) | animation (js value) | `breathe 1.4s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 10523 | Object.assign(v, | animation (js value) | `rise 160ms ease-out` | raw | t2 |

### Lumina Sets v12.dc.html

| line | what | property | as written | kind | → token |
|---|---|---|---|---|---|
| 28 | @media (prefers-reduced-motion: reduce){* | animation-duration | `1ms` | off |  |
| 28 | @media (prefers-reduced-motion: reduce){* | transition-duration | `1ms` | off |  |
| 39 | [data-lumina="landing"] [data-l="glow"] | animation | `landBloom var(--m-soft) both, landBreathe 9s ease-in-out 1600ms infinite alternate` | loop | loop: stays, still under Reduce Motion |
| 40 | [data-lumina="landing"] [data-l="word"] | animation | `landWord var(--m-soft) 150ms both` | raw | t1 |
| 41 | [data-lumina="landing"] [data-lumina="enter"] | animation | `landRise var(--m-soft) 650ms both` | raw | t3 (was 650 ms) |
| 43 | [data-lumina="landing"][data-out="1"] | animation | `landGone var(--m-soft) 60ms forwards` | raw | t1 |
| 44 | [data-lumina="landing"][data-out="1"] [data-l="glow"] | animation | `landOpen var(--m-soft) forwards` | token | (on tokens) |
| 45 | -l="word"],[data-lumina="landing"][data-out="1"] [data-lumina="enter"] | animation | `landAway var(--m-soft) forwards` | token | (on tokens) |
| 53 | enter (inline) | transition | `transform var(--m-settle), box-shadow var(--m-snap), filter var(--m-snap)` | token | (on tokens) |
| 57 | home (inline) | transition | `color var(--m-snap)` | token | (on tokens) |
| 57 | sides-pill (inline) | transition | `transform var(--m-settle)` | token | (on tokens) |
| 57 | {{ sd.id }} (inline) | transition | `color var(--m-snap)` | token | (on tokens) |
| 58 | shoot-name (inline) | transition | `box-shadow var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 59 | crumb-part (inline) | transition | `color var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 62 | div (inline) | transition | `transform var(--m-settle)` | token | (on tokens) |
| 64 | tip (inline) | transition | `color var(--m-snap)` | token | (on tokens) |
| 69 | cache-pill (inline) | transition | `box-shadow var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 69 | div (inline) | transition | `background var(--m-snap)` | token | (on tokens) |
| 73 | 0 Open (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 73 | 0 Open (inline) | transition | `box-shadow var(--m-snap)` | token | (on tokens) |
| 76 | access (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 79 | access-settings (inline) | transition | `transform var(--m-snap), box-shadow var(--m-snap), filter var(--m-snap), background var(--` | token | (on tokens) |
| 80 | div (inline) | transition | `transform var(--m-snap), box-shadow var(--m-snap), filter var(--m-snap), background var(--` | token | (on tokens) |
| 84 | no-sample (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 91 | card (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 96 | div (inline) | transition | `transform var(--m-snap)` | token | (on tokens) |
| 96 | div (inline) | transition | `transform var(--m-snap)` | token | (on tokens) |
| 101 | tether-tile (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 101 | tether-tile (inline) | transition | `background var(--m-snap), box-shadow var(--m-snap)` | token | (on tokens) |
| 102 | tether (inline) | transition | `background var(--m-snap), transform var(--m-snap)` | token | (on tokens) |
| 103 | tether-more (inline) | transition | `background var(--m-snap)` | token | (on tokens) |
| 103 | span (inline) | transition | `transform var(--m-settle)` | token | (on tokens) |
| 106 | open-phone (inline) | transition | `background var(--m-snap), border-color var(--m-snap)` | token | (on tokens) |
| 107 | open-folder (inline) | transition | `background var(--m-snap), border-color var(--m-snap)` | token | (on tokens) |
| 110 | open-shoot (inline) | animation | `fade var(--m-settle)` | token | (on tokens) |
| 110 | open-shoot-pick (inline) | transition | `transform var(--m-snap)` | token | (on tokens) |
| 110 | open-shoot-new (inline) | transition | `color var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 110 | open-shoot-warn (inline) | animation | `fade var(--m-settle)` | token | (on tokens) |
| 115 | tether-folder (inline) | animation | `{{ r.anim` | bound |  |
| 115 | tether-folder (inline) | transition | `background var(--m-snap)` | token | (on tokens) |
| 117 | tether-note (inline) | animation | `{{ teNoteAnim` | bound |  |
| 121 | open-again (inline) | transition | `transform var(--m-snap), box-shadow var(--m-snap), filter var(--m-snap), background var(--` | token | (on tokens) |
| 122 | span (inline) | transition | `transform var(--m-snap), box-shadow var(--m-snap), filter var(--m-snap), background var(--` | token | (on tokens) |
| 122 | a (inline) | transition | `background var(--m-snap)` | token | (on tokens) |
| 132 | phone-page (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 143 | div (inline) | transition | `background var(--m-snap), box-shadow var(--m-snap)` | token | (on tokens) |
| 175 | div (inline) | transition | `width 400ms linear` | raw | t3 (was 400 ms) |
| 182 | import-notes (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 184 | tip (inline) | transition | `transform var(--m-snap)` | token | (on tokens) |
| 186 | span (inline) | transition | `transform var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 204 | div (inline) | transition | `top var(--m-settle), height var(--m-settle)` | token | (on tokens) |
| 215 | 1 Cull (inline) | animation | `fade var(--m-settle)` | token | (on tokens) |
| 225 | row (inline) | transition | `height {{ r.hT` | other |  |
| 227 | head (inline) | transition | `background var(--m-snap)` | token | (on tokens) |
| 230 | row-progress (inline) | transition | `color var(--m-snap)` | token | (on tokens) |
| 237 | div (inline) | transition | `height var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 240 | {{ p.kind }} (inline) | transition | `width {{ twT` | other |  |
| 241 | div (inline) | transition | `width {{ twT` | other |  |
| 242 | img (inline) | transition | `opacity var(--m-snap), filter var(--m-snap)` | token | (on tokens) |
| 243 | edited-tile (inline) | transition | `opacity var(--m-snap), filter var(--m-snap)` | token | (on tokens) |
| 244 | div (inline) | transition | `opacity var(--m-snap)` | token | (on tokens) |
| 245 | tile-flaws (inline) | animation | `fade var(--m-settle) {{ p.flDl` | token | (on tokens) |
| 246 | edited (inline) | transition | `background var(--m-snap)` | token | (on tokens) |
| 246 | fixable (inline) | animation | `fade var(--m-settle)` | token | (on tokens) |
| 252 | div (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 253 | div (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 257 | tile-measure (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 261 | tile-keys (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 262 | tile-keep-unused (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 276 | ask-rest-dock (inline) | transition | `{{ chromeT` | bound |  |
| 277 | ask-rest (inline) | animation | `askRise var(--m-settle) both` | token | (on tokens) |
| 277 | ask-rest-act (inline) | transition | `background var(--m-snap)` | token | (on tokens) |
| 277 | ask-hide (inline) | transition | `background var(--m-snap), color var(--m-snap)` | token | (on tokens) |
| 280 | keepers-tray (inline) | transition | `{{ chromeT` | bound |  |
| 281 | tip (inline) | transition | `transform var(--m-snap)` | token | (on tokens) |
| 285 | tray (inline) | animation | `{{ tk.anim` | bound |  |
| 289 | removed-dock (inline) | transition | `background var(--m-snap), box-shadow var(--m-snap)` | token | (on tokens) |
| 292 | removed (inline) | animation | `{{ rk.anim` | bound |  |
| 292 | removed (inline) | transition | `opacity var(--m-snap)` | token | (on tokens) |
| 304 | 2 Edit (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 310 | 2 Handoff (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 313 |  Handoff"] [role=button],[data-screen-label="2 Handoff"] [role=switch] | transition | `background var(--m-snap),color var(--m-snap),border-color var(--m-snap),opacity var(--m-sn` | token | (on tokens) |
| 315 | edia (prefers-reduced-motion:reduce){[data-screen-label="2 Handoff"] * | animation-duration | `1ms` | off |  |
| 315 | edia (prefers-reduced-motion:reduce){[data-screen-label="2 Handoff"] * | transition-duration | `1ms` | off |  |
| 321 | work-line (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 325 | save-dock (inline) | transition | `border-color var(--m-snap)` | token | (on tokens) |
| 325 | save-dock (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 329 | source-tile (inline) | transition | `border-color var(--m-snap)` | token | (on tokens) |
| 335 | dest-tile (inline) | transition | `border-color var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 337 | dest-choose (inline) | transition | `border-color var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 341 | handoff-result (inline) | animation | `hoWait var(--m-settle)` | token | (on tokens) |
| 343 | result-actions (inline) | transition | `opacity var(--m-snap), transform 420ms var(--ho-spring)` | raw | t3 (was 420 ms) |
| 345 | span (inline) | transition | `opacity var(--m-snap), transform 520ms var(--ho-spring)` | raw | t3 (was 520 ms) |
| 345 | strip-stars (inline) | transition | `opacity var(--m-snap)` | token | (on tokens) |
| 348 | ho-say (inline) | animation | `hoWait var(--m-settle)` | token | (on tokens) |
| 349 | cleanup (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 355 | large (inline) | animation | `{{ big.anim` | bound |  |
| 356 | large-stage (inline) | animation | `{{ big.animI` | bound |  |
| 358 | div (inline) | transition | `{{ big.zTr` | bound |  |
| 360 | large-shot (inline) | transition | `opacity var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 364 | large-check (inline) | transition | `opacity var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 380 | large-frame (inline) | transition | `width var(--m-settle), height var(--m-settle), box-shadow var(--m-snap)` | token | (on tokens) |
| 382 | div (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 393 | div (inline) | transition | `height var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 417 | sources (inline) | animation | `pop var(--m-snap)` | token | (on tokens) |
| 443 | phone-arrived (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 451 | div (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 452 | merge-preview (inline) | animation | `pop var(--m-settle)` | token | (on tokens) |
| 460 | back-to-save (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 464 | known-issues (inline) | animation | `pop var(--m-snap)` | token | (on tokens) |
| 471 | finder-hint (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 478 | cache (inline) | animation | `pop var(--m-snap)` | token | (on tokens) |
| 486 | div (inline) | transition | `background var(--m-snap), box-shadow var(--m-snap)` | token | (on tokens) |
| 492 | tour (inline) | animation | `fade var(--m-settle)` | token | (on tokens) |
| 493 | div (inline) | animation | `pop var(--m-settle)` | token | (on tokens) |
| 495 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 496 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 497 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 498 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 499 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 506 | div (inline) | transition | `width var(--m-settle), background var(--m-snap)` | token | (on tokens) |
| 516 | grammar (inline) | animation | `fade var(--m-settle)` | token | (on tokens) |
| 517 | div (inline) | animation | `pop var(--m-settle)` | token | (on tokens) |
| 519 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 520 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 521 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 522 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 523 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 524 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 525 | div (inline) | animation | `rise var(--m-settle)` | token | (on tokens) |
| 533 | div (inline) | transition | `width var(--m-settle), background var(--m-snap)` | token | (on tokens) |
| 543 | div (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 545 | settings (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 546 | div (inline) | animation | `pop var(--m-settle)` | token | (on tokens) |
| 550 | div (inline) | transition | `transform var(--m-snap), box-shadow var(--m-snap), filter var(--m-snap), background var(--` | token | (on tokens) |
| 563 | div (inline) | transition | `transform var(--m-snap), box-shadow var(--m-snap), filter var(--m-snap), background var(--` | token | (on tokens) |
| 568 | shift-sheet (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 569 | div (inline) | animation | `pop var(--m-settle)` | token | (on tokens) |
| 582 | acks (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 583 | div (inline) | animation | `pop var(--m-settle)` | token | (on tokens) |
| 593 | faq (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 594 | div (inline) | animation | `pop var(--m-settle)` | token | (on tokens) |
| 595 | span (inline) | transition | `transform var(--m-snap), box-shadow var(--m-snap), filter var(--m-snap), background var(--` | token | (on tokens) |
| 606 | pre-open (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 607 | div (inline) | animation | `pop var(--m-settle)` | token | (on tokens) |
| 616 | div (inline) | transition | `transform var(--m-snap), box-shadow var(--m-snap), filter var(--m-snap), background var(--` | token | (on tokens) |
| 617 | pre-go (inline) | transition | `transform var(--m-snap), box-shadow var(--m-snap), filter var(--m-snap), background var(--` | token | (on tokens) |
| 624 | div (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 642 | sort-dock-card (inline) | animation | `sdkRise var(--m-settle) both` | token | (on tokens) |
| 644 | hot (inline) | transition | `background var(--m-snap),border-color var(--m-snap)` | token | (on tokens) |
| 649 | people (inline) | animation | `askRise 200ms cubic-bezier(0.2,0.7,0.2,1) both` | raw | t2 |
| 652 | people-slot (inline) | transition | `box-shadow 120ms ease-out` | raw | t1 |
| 672 | [data-lumina="ask-card"] | transition | `opacity var(--m-snap)` | token | (on tokens) |
| 675 | @media (prefers-reduced-motion:reduce){[data-lumina="ask-card"] | animation | `none` | off |  |
| 676 | [data-lumina="ask-rest"] | transition | `box-shadow var(--m-snap), background var(--m-snap)` | token | (on tokens) |
| 678 | @media (prefers-reduced-motion:reduce){[data-lumina="ask-rest"] | animation | `none` | off |  |
| 680 | [data-lumina="ask-crumb"][data-cut="1"]>span:not([aria-hidden]) | transition | `text-decoration-color var(--m-snap)` | token | (on tokens) |
| 685 | [data-ask]>div:first-child::after | transition | `opacity var(--m-snap)` | token | (on tokens) |
| 692 | ask-refining (inline) | animation | `askBreathe 2.6s ease-in-out infinite` | loop | loop: stays, still under Reduce Motion |
| 693 | ask-dock (inline) | transition | `bottom var(--m-settle)` | token | (on tokens) |
| 694 | ask-card (inline) | animation | `askRise var(--m-settle) both` | token | (on tokens) |
| 695 | ask-up (inline) | transition | `height var(--m-settle), opacity var(--m-snap)` | token | (on tokens) |
| 697 | ask-crumb (inline) | animation | `{{ ac.an` | bound |  |
| 697 | ask-crumb (inline) | transition | `color var(--m-snap)` | token | (on tokens) |
| 698 | ask-glimpse (inline) | animation | `{{ ask.gAn` | bound |  |
| 699 | ask-chip (inline) | animation | `askIn var(--m-settle) both` | token | (on tokens) |
| 699 | ask-chip (inline) | transition | `background var(--m-snap)` | token | (on tokens) |
| 702 | k (inline) | transition | `color var(--m-snap)` | token | (on tokens) |
| 702 | ask-say (inline) | transition | `color var(--m-snap)` | token | (on tokens) |
| 706 | keybar (inline) | transition | `{{ chromeT` | bound |  |
| 706 | keybar (inline) | transition | `{{ chromeT` | bound |  |
| 707 | footer (inline) | animation | `fade var(--m-snap)` | token | (on tokens) |
| 716 | div (inline) | transition | `background var(--m-snap), transform var(--m-snap)` | token | (on tokens) |
| 716 | div (inline) | transition | `background var(--m-snap), transform var(--m-snap)` | token | (on tokens) |
| 833 | gone.forEach((it,i)=> | Element.animate | `.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(-6px)'}],{duration` | token | (on tokens) |
| 835 | el.querySelectorAll('[data-tile]').forEach(n=> | Element.animate | `.animate([{opacity:0,transform:'translateY(-6px)'},{opacity:1,transform:'none'}],{duration` | token | (on tokens) |
| 967 | 120, (inline) | smooth scroll | `smooth` | js |  |
| 1048 | ,alt:LuminaV4.fmt.base(f.file),draggable:false,decoding:'async',style: | transition | `'transform var(--m-settle)'` | token | (on tokens) |
| 1055 | ),style: | transition | `'opacity var(--m-snap), box-shadow var(--m-snap)'` | token | (on tokens) |
| 1067 | return h('div',{key:t.k,style: | animation | `'bigIn var(--m-settle)'` | token | (on tokens) |
| 1155 | return h('div',{key:'bv',style: | animation | `'bigIn var(--m-settle)'` | token | (on tokens) |
| 1929 | else { this.visNow(to); el.scrollTo( | smooth scroll | `smooth` | js |  |
| 1943 | ids.forEach(id=> | Element.animate | `.animate([{opacity:1},{opacity:0}],{duration:window.LuminaMotion?window.LuminaMotion.ms({s` | token | (on tokens) |
| 1958 | , go=(n,kf)=> | Element.animate | `.animate(kf,O); this._fa.push(a); return a; }, mv=(n,dx,dy,o)=>Mo?Mo.move(n,dx,dy,{...(o\|\|` | token | (on tokens) |
| 1964 | a-tile="'+CSS.escape(id)+'"]')).filter(Boolean).slice(0,1).forEach(n=> | Element.animate | `.animate([{transform:'none'},{transform:'scale(1.02)',offset:0.25},{transform:'none'}],{du` | token | (on tokens) |
| 1969 | a (js) | Element.animate | `.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translate('+Math.round(er.wid` | token | (on tokens) |
| 1969 | 0,delay:Mo?Mo.stagger(dl-1,gone.length):(dl-1)*35,easing:Mo?Mo.easing( | Element.animate | `.animate([{opacity:1,transform:'none'},into],E):n.animate([{opacity:1,transform:'none'},OU` | token | (on tokens) |
| 1969 | ):into?n.animate([ | Element.animate | `.animate([{opacity:1,transform:'none'},OUT],Mo?E:{...O,fill:'forwards'}); a.onfinish=a.onc` | token | (on tokens) |
| 2793 | if(!el\|\|!el.animate\|\|this._rm) return fin(); this._askOut=true; try | Element.animate | `.animate([{opacity:getComputedStyle(el).opacity,transform:'none'},{opacity:0,transform:'tr` | token | (on tokens) |
| 3309 | querySelector('[data-tile="'+c.id+'"]'), b=t&&t.firstElementChild; try | Element.animate | `.animate([{opacity:1,boxShadow:off},{opacity:1,boxShadow:glow,offset:0.35},{opacity:1,boxS` | token | (on tokens) |

### Lumina Edit v23.dc.html

| line | what | property | as written | kind | → token |
|---|---|---|---|---|---|
| 17 | @media (prefers-reduced-motion: reduce){* | animation-duration | `1ms` | off |  |
| 17 | @media (prefers-reduced-motion: reduce){* | transition-duration | `1ms` | off |  |
| 22 | div (inline) | transition | `opacity 120ms ease-out` | raw | t1 |
| 37 | div (inline) | animation | `rise 160ms ease-out` | raw | t2 |
| 42 | div (inline) | animation | `rise 120ms ease-out` | raw | t1 |
| 55 | div (inline) | transition | `{{ zTr` | bound |  |
| 56 | div (inline) | transition | `transform 220ms cubic-bezier(0.2,0.8,0.2,1)` | raw | t3 |
| 58 | img (inline) | transition | `opacity 150ms ease-out` | raw | t1 |
| 59 | img (inline) | transition | `opacity 150ms ease-out` | raw | t1 |
| 70 | span (inline) | animation | `spin 800ms linear infinite` | loop | loop: stays, still under Reduce Motion |
| 73 | div (inline) | transition | `{{ zTr` | bound |  |
| 80 | rot (inline) | transition | `border-color 120ms ease-out` | raw | t1 |
| 81 | rot (inline) | transition | `border-color 120ms ease-out` | raw | t1 |
| 82 | rot (inline) | transition | `border-color 120ms ease-out` | raw | t1 |
| 83 | rot (inline) | transition | `border-color 120ms ease-out` | raw | t1 |
| 86 | div (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 88 | div (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 100 | div (inline) | transition | `transform 80ms linear` | raw | t1 |
| 102 | div (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 103 | mask-rail (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 104 | mask (inline) | transition | `opacity 120ms ease-out,box-shadow 160ms ease-out` | raw | t1 |
| 105 | div (inline) | animation | `spin 800ms linear infinite` | loop | loop: stays, still under Reduce Motion |
| 108 | handle (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 111 | div (inline) | animation | `bloom 120ms ease-out` | raw | t1 |
| 111 | div (inline) | transition | `transform 120ms ease-out,box-shadow 120ms ease-out` | raw | t1 |
| 116 | scene-review (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 122 | tile (inline) | transition | `opacity 160ms` | raw | t2 |
| 123 | img (inline) | transition | `transform 90ms linear` | raw | t1 |
| 133 | spectrum (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 140 | img (inline) | transition | `transform 90ms linear` | raw | t1 |
| 150 | contact-sheet (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 170 | div (inline) | transition | `opacity 100ms ease-out` | raw | t1 |
| 179 | facts (inline) | transition | `opacity 120ms ease-out` | raw | t1 |
| 187 | Controls (inline) | transition | `opacity 120ms ease-out` | raw | t1 |
| 193 | div (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 199 | div (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 200 | div (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 204 | path (inline) | transition | `d 90ms linear` | raw | t1 |
| 205 | div (inline) | transition | `opacity 160ms ease-out` | raw | t2 |
| 206 | div (inline) | transition | `opacity 160ms ease-out` | raw | t2 |
| 208 | div (inline) | transition | `background 120ms ease-out` | raw | t1 |
| 211 | div (inline) | transition | `transform 120ms ease-out` | raw | t1 |
| 220 | span (inline) | animation | `spin 700ms linear infinite` | loop | loop: stays, still under Reduce Motion |
| 220 | span (inline) | transition | `background 120ms ease-out` | raw | t1 |
| 220 | span (inline) | transition | `transform 140ms cubic-bezier(0.2,0.8,0.2,1)` | raw | t1 |
| 224 | task (inline) | transition | `color 120ms ease-out` | raw | t1 |
| 232 | div (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 233 | span (inline) | transition | `box-shadow 120ms ease-out` | raw | t1 |
| 239 | path (inline) | transition | `d 120ms ease-out` | raw | t1 |
| 240 | div (inline) | transition | `background 120ms ease-out` | raw | t1 |
| 242 | div (inline) | transition | `transform 120ms ease-out` | raw | t1 |
| 253 | slider (inline) | transition | `background 120ms ease-out` | raw | t1 |
| 259 | slider-value (inline) | transition | `color 120ms ease-out` | raw | t1 |
| 262 | path (inline) | transition | `fill 120ms ease-out` | raw | t1 |
| 264 | div (inline) | transition | `background 120ms ease-out` | raw | t1 |
| 265 | div (inline) | transition | `{{ s.tr` | bound |  |
| 266 | slider-detent (inline) | transition | `left 120ms ease-out` | raw | t1 |
| 267 | div (inline) | transition | `{{ s.tr` | bound |  |
| 267 | slider-thumb (inline) | transition | `background 80ms ease-out,box-shadow 80ms ease-out` | raw | t1 |
| 273 | span (inline) | transition | `background 160ms ease-out` | raw | t2 |
| 273 | span (inline) | transition | `transform 160ms ease-out` | raw | t2 |
| 298 | div (inline) | transition | `background 120ms ease-out,color 120ms ease-out` | raw | t1 |
| 319 | div (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 332 | div (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 333 | div (inline) | animation | `rise 180ms ease-out` | raw | t2 |
| 354 | photo-menu (inline) | animation | `born 120ms ease-out` | raw | t1 |
| 360 | div (inline) | transition | `background 120ms, box-shadow 120ms` | raw | t1 |

### lumina-canvas.js

| line | what | property | as written | kind | → token |
|---|---|---|---|---|---|
| 315 | ata-row] [data-tile="'+String(c.id).replace(/"/g,'')+'"]').join(',')+' | transition | `opacity var(--m-snap)` | token | (on tokens) |
| 322 | if(!b) | transition | `transform var(--m-snap),opacity var(--m-snap)'` | token | (on tokens) |
| 755 | elSpring(n,side) | Element.animate | `.animate([{opacity:0,transform:f},{opacity:1,transform:o,offset:0.62},{opacity:1,transform` | js |  |
| 762 | ); else if(!now&&n.animate&&n.isConnected) | Element.animate | `.animate([{opacity:1},{opacity:0}],{duration:window.LuminaMotion?window.LuminaMotion.ms({s` | token | (on tokens) |
| 827 | motion (js) | Element.animate | `.animate([{backgroundPosition:'100% 0'},{backgroundPosition:'0 0'}],{duration:1400,iterati` | js |  |
| 926 | D.neigh.forEach(n=> | LuminaMotion.move | `M.move(n,q,0,{v:{x:v,y:0}}); });` | token | (on tokens) |
| 927 | D.frames.forEach(f=> | LuminaMotion.move | `M.move(f.n,f.dx*p,f.dy*p,{v:{x:f.dx/D.W*v,y:f.dy/D.W*v}}); });` | token | (on tokens) |
| 929 | D.cards.forEach(cd=> | Element.animate | `.animate([{transform:'translateX('+x+'px)',opacity:cd.n.style.opacity\|\|'0'},{transform:'no` | token | (on tokens) |
| 960 | chromeVals() | LuminaMotion.css | `M.css('height','settle')+', '+M.css('padding','settle'):'none';` | token | (on tokens) |
| 960 | chromeVals() | LuminaMotion.css | `M.css('padding','settle'):'none';` | token | (on tokens) |

### lumina-views.js

| line | what | property | as written | kind | → token |
|---|---|---|---|---|---|
| 474 | const M = Mo(); if (M && M.enter) M.enter(k, | Element.animate | `.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });` | token | (on tokens) |
| 474 | if (js) | LuminaMotion.enter | `M.enter(k, { spring: 'snap', delay: M.stagger ? M.stagger(i, o.ids.len` | token | (on tokens) |

### lumina-motion.js

| line | what | property | as written | kind | → token |
|---|---|---|---|---|---|
| 16 | ? | LuminaMotion.css | `M.css(prop, spring)                a CSS transition on the spring: 'he` | token | (on tokens) |
| 17 | ? | LuminaMotion.move | `M.move(node, dx, dy, o)            FLIP: from (dx, dy) px off to where` | token | (on tokens) |
| 19 | ? | LuminaMotion.enter | `M.enter(node, o) / M.exit(node, o) a new tile fades and scales in from` | token | (on tokens) |
| 19 | enter (js) | LuminaMotion.exit | `M.exit(node, o) a new tile fades and scales in from 0.96; a removed on` | token | (on tokens) |
| 21 | ? | LuminaMotion.lift | `M.lift(node, on)                   pressed: 1.02 and a shadow on snap;` | token | (on tokens) |
| 46 | function run(n, kf, o, rec) | Element.animate | `.animate(kf, { duration: ms(o), easing: easing(o), delay: o.delay \|\| 0, fill: o.fill \|\| (o` | token | (on tokens) |
| 64 | transitions (js) | transition | `transform var(--m-settle)` | token | (on tokens) |
