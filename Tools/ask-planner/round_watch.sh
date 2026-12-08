#!/bin/bash
# One pass over ~/LuminaEvidence/asks/ready-<n>.jsonl: the oldest file no round has taken yet goes through round.py
# (one round per pass, at most; the round's own lock keeps it to one at a time). Prints round.py's ROUND line (the inbox
# line) or why it didn't run. A driver calls it when a ready file appears; it never loops on its own.
#   bash Tools/ask-planner/round_watch.sh
H="$(cd "$(dirname "$0")" && pwd)"; EV=~/LuminaEvidence/ask-planner/tinker; L=$EV/rounds/ledger.jsonl; SK=$EV/rounds/skipped.txt
[ -e ~/LuminaEvidence/.tests-off ] && { echo '.tests-off present: no round'; exit 75; }
[ -e ~/LuminaEvidence/loop/rounds.off ] && { echo 'loop/rounds.off present: no round'; exit 75; }
[ -e $EV/rounds/STOPPED ] && { echo 'rounds/STOPPED: automatic rounds stopped (the owner clears it)'; exit 75; }   # before the key is read
mkdir -p $EV/rounds; touch $SK
for f in $(ls ~/LuminaEvidence/asks/ready-*.jsonl 2>/dev/null | sort -t- -k2 -n); do
  grep -qF "\"file\": \"$f\"" $L 2>/dev/null && continue
  grep -qxF "$f" $SK && continue
  out=$(TINKER_API_KEY="$(security find-generic-password -s tinker-api-key -w)" ~/LuminaEvidence/venv-tinker/bin/python -W ignore $H/round.py --file "$f" --local 2>&1)
  rc=$?; echo "$out" | grep -E '^ROUND|^REFUSED|not starting|no round|stop here|failed|Error' | tail -3
  # skipped for good: a file refused for held-out asks, or one that failed; a file under 50 rows stays, for a later pass
  if [ $rc -ne 0 ] && ! echo "$out" | grep -qE 'another round|no round yet|not starting|stop here'; then echo "$f" >> $SK; fi
  exit $rc
done
echo 'no new ready file'
