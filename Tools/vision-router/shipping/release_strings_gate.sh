#!/usr/bin/env bash
# The ask line's Release gate (LANDING-PLAN.md, PR 3; run by Scripts/release_preflight.sh, "binary"): a Release binary of
# Lumina must not name the Debug-only loopback route or its language-model ops. Debug builds compile SetsAskModel.swift
# and SetsAskSiglip.swift (whole files inside #if DEBUG); Release compiles none of it, so none of these strings may appear
# in the binary's text. The image match itself (`askSiglip`, `askMatch`, SigLIP 2 as Core ML in the bundle, SetsAskMatch)
# ships in every build since 2026-12-02 and is not gated here.
#   bash Tools/vision-router/shipping/release_strings_gate.sh <Lumina.app | binary>     exit 0 ok, 1 a forbidden string
set -euo pipefail
P="${1:?app bundle or binary}"
[[ -d "$P" ]] && BIN="$P/Contents/MacOS/$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$P/Contents/Info.plist")" || BIN="$P"
FORBID=('127.0.0.1' ':1234' ':1236' 'askModel' 'askIndex' 'askLocate' 'v1/chat/completions' 'lmstudio' 'siglip_server' 'LUMINA_ASK_SIGLIP')
TEXT="$(strings - "$BIN" 2>/dev/null)"
bad=0
for s in "${FORBID[@]}"; do
  n="$(grep -c -F -i -- "$s" <<<"$TEXT" || true)"
  if [[ "$n" != 0 ]]; then printf '  FAIL  %-22s %s line(s): %s\n' "$s" "$n" "$(grep -F -i -m2 -- "$s" <<<"$TEXT" | tr '\n' ' ' | cut -c1-120)"; bad=1
  else printf '  ok    %s\n' "$s"; fi
done
# the language-model ops the page could reach: Release must answer none of the three
OPS="$( (grep -oE 'ask(Model|Locate|Index)' <<<"$TEXT" || true) | sort -u | tr '\n' ' ')"
[[ -z "$OPS" ]] && printf '  ok    no language-model op name in the binary\n' || { printf '  FAIL  language-model ops compiled in: %s\n' "$OPS"; bad=1; }
exit $bad
