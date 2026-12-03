# The page suites come from Scripts/web_suites.sh (its --list: fixtures, units, pages); this adds the
# Linux-capable checks it doesn't run, one per line: NAME|LIMIT_SECONDS|NEEDS|COMMAND (bash, repo root).
# NEEDS: node, py (the venv with Tools/parity/requirements.txt), webkit (WebKitGTK + xvfb: Linux only, and
# left out of --all: Debian 12's WebKitGTK fails its selftest read, see README).
SOLARI_EXTRA='
ask-ops|60|node|node Tools/ask-examples/ops.mjs --check
trust|60|py|python3 Scripts/trust_check.py
culleval-test|180|py|make culleval-test
parity-test|300|py|make parity-test PY=python3
masklab-test|180|py|make masklab-test PY=python3
webkit|900|webkit|xvfb-run -a -s "-screen 0 2000x1300x24" /usr/bin/python3 Tests/web/webkit.py
'
# The table run.sh hands the runner: every web_suites.sh suite (through its own --one, so a suite runs here
# exactly as it runs on the Mac) + the rows above. ALONE suites (timing-sensitive) get NEEDS=alone: the
# runner runs them one at a time after the rest. MAC_ONLY suites read the owner's fixtures in ~/LuminaEvidence,
# which never leave the Mac: NEEDS=mac, left out of --all.
MAC_ONLY=" speed "
solari_table() {
  local alone; alone="$(sed -n 's/^ALONE="\(.*\)"$/\1/p' Scripts/web_suites.sh)"
  bash Scripts/web_suites.sh --list | while read -r name kind; do
    local needs=page; [[ " $alone " == *" $name "* ]] && needs=alone; [[ $MAC_ONLY == *" $name "* ]] && needs=mac
    printf '%s|600|%s|out="$(bash Scripts/web_suites.sh --one %s %s /tmp/ws-%s.log)"; cat /tmp/ws-%s.log; echo "$out"; [[ $out == PASS* ]]\n' \
      "$name" "$needs" "$name" "$kind" "$name" "$name"
  done
  awk 'NF' <<<"$SOLARI_EXTRA"
}
