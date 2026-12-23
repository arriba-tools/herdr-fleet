#!/bin/sh
# Puts Fleet's GitHub bar, your unread notifications, along the bottom of the layout's work area, level
# with the sidebar's footer. --undo takes it out.
set -eu
APP="$HOME/.config/herdr-app"
undo=false
[ "${1:-}" = "--undo" ] && { undo=true; shift; }
name=${1:-main-fleet}
layout="$APP/layouts/$name.json"
[ -f "$layout" ] || { echo "no layout $name: run scripts/dock.sh first" >&2; exit 1; }
jq -e '.. | objects | select(.id? == "work" and .children?)' "$layout" >/dev/null \
  || { echo "$name has no work column" >&2; exit 1; }
command -v gh >/dev/null || echo "gh is not on PATH; the bar will say so until it is" >&2

bar='{"id":"github","type":"block","size":{"px":32},"content":{"mod":"fleet","props":{"github":true}}}'
work='(.. | objects | select(.id? == "work") | .children)'
if $undo; then
  jq "$work |= map(select(.id? != \"github\")) | (.. | objects | select(.id? == \"work-bottom\")) |= del(.hidden)" "$layout" > "$layout.next"
else
  jq --argjson bar "$bar" "$work |= map(select(.id? != \"github\")) + [\$bar] | (.. | objects | select(.id? == \"work-bottom\") | .hidden) = true" "$layout" > "$layout.next"
fi
mv "$layout.next" "$layout"
$undo && echo "$name has no GitHub bar" || echo "$name shows GitHub notifications along the bottom"
