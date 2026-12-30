#!/bin/sh
# Puts Fleet's GitHub bar, your unread notifications, under the layout's terminals, level with the
# sidebar's footer, and shows agents there instead of in Herdr's popups. --undo takes it out.
set -eu
APP="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
undo=false
[ "${1:-}" = "--undo" ] && { undo=true; shift; }
name=${1:-main-fleet}
layout="$APP/layouts/$name.json"
[ -f "$layout" ] || { echo "no layout $name: run scripts/dock.sh first" >&2; exit 1; }
jq -e '.. | objects | select(.id? == "sheet") | .children | any(.id? == "main" or .id? == "center")' "$layout" >/dev/null \
  || { echo "$name has no main block in its sheet" >&2; exit 1; }
command -v gh >/dev/null || echo "gh is not on PATH; the bar will say so until it is" >&2

bar='{"id":"github","type":"block","size":{"px":32},"content":{"mod":"fleet","props":{"github":true}}}'
jq --argjson bar "$bar" --argjson undo "$undo" '
  def without: map(select(.id? != "github"));
  walk(if type != "object" or (has("children") | not) then .
    elif .id? == "work" then .children |= (without | map(if .id? == "work-bottom" then (if $undo then del(.hidden) else .hidden = true end) else . end))
    elif .id? == "sheet" then .children |= (map(if .id? == "center" then .children | without | .[] else . end)
      | map(if .id? == "main" and ($undo | not) then {id: "center", type: "column", resizable: false, children: [., $bar]} else . end))
    else . end)
  | if $undo then (if .toast? == "fleet-toast" then del(.toast) else . end) else .toast //= "fleet-toast" end' "$layout" > "$layout.next"
mv "$layout.next" "$layout"
$undo && echo "$name has no GitHub bar" || echo "$name shows GitHub notifications under its terminals"
