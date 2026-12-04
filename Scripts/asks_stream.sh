#!/bin/bash
# The ask stream (owner, 2026-12-03): one launchd agent, com.lumina.asks.stream, runs
# Tools/ask-planner/collect-asks.py --follow, the one tail on the unified log. Each ask Lumina Dev logs (the ⏎, then its
# outcome) lands in ~/LuminaEvidence/asks/stream.jsonl as it is logged, and stream_to_train.py keeps labels.jsonl, train.jsonl
# and the ready files beside it. Debug builds only log asks; nothing is sent anywhere and nothing is trained.
#
#   bash Scripts/asks_stream.sh install     # copy the two scripts to ~/LuminaEvidence/asks/bin, load the agent
#   bash Scripts/asks_stream.sh status
#   bash Scripts/asks_stream.sh uninstall   # unload it and remove the plist (the asks stay)
set -euo pipefail
LABEL=com.lumina.asks.stream
ASKS="$HOME/LuminaEvidence/asks"
BIN="$ASKS/bin"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
HERE="$(cd "$(dirname "$0")/.." && pwd)"
DOMAIN="gui/$(id -u)"

case "${1:-status}" in
  install)
    mkdir -p "$BIN" "$HOME/Library/LaunchAgents"
    cp "$HERE/Tools/ask-planner/collect-asks.py" "$HERE/Tools/ask-planner/stream_to_train.py" "$BIN/"
    cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key><string>$LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>/usr/bin/python3</string>
		<string>-u</string>
		<string>$BIN/collect-asks.py</string>
		<string>--follow</string>
		<string>--last</string>
		<string>1h</string>
	</array>
	<key>EnvironmentVariables</key>
	<dict><key>HOME</key><string>$HOME</string><key>LANG</key><string>en_US.UTF-8</string></dict>
	<key>RunAtLoad</key><true/>
	<key>KeepAlive</key><true/>
	<key>ThrottleInterval</key><integer>30</integer>
	<key>ProcessType</key><string>Background</string>
	<key>LowPriorityIO</key><true/>
	<key>StandardOutPath</key><string>$ASKS/stream.log</string>
	<key>StandardErrorPath</key><string>$ASKS/stream.log</string>
</dict>
</plist>
EOF
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    launchctl bootstrap "$DOMAIN" "$PLIST"
    echo "asks stream: loaded ($LABEL) → $ASKS/stream.jsonl, log $ASKS/stream.log"
    ;;
  uninstall)
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
    rm -f "$PLIST"
    echo "asks stream: unloaded; $ASKS kept"
    ;;
  status)
    if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
      launchctl print "$DOMAIN/$LABEL" | grep -E '^\s*(state|pid|last exit code)' || true
    else echo "asks stream: not loaded"; fi
    [ -f "$ASKS/stream.jsonl" ] && echo "stream.jsonl: $(wc -l < "$ASKS/stream.jsonl" | tr -d ' ') lines" || true
    [ -f "$ASKS/train.jsonl" ] && echo "train.jsonl: $(wc -l < "$ASKS/train.jsonl" | tr -d ' ') rows" || true
    ;;
  *) echo "usage: $0 install|status|uninstall" >&2; exit 2 ;;
esac
