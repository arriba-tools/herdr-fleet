#!/bin/sh
# Lists agents by status in the layout's sidebar, in place of its spaces, and hides the separate Agents list.
# The sidebar is a patched copy of Herdr's sheet-side mod: run this again after a Herdr update.
# It also puts Fleet's usage section at the bottom of that list. --undo puts Herdr's sidebar back.
set -eu
APP="$HOME/.config/herdr-app"
MOD=sheet-side-fleet
here=$(cd "$(dirname "$0")/.." && pwd)
undo=false
[ "${1:-}" = "--undo" ] && { undo=true; shift; }
name=${1:-main-fleet}
layout="$APP/layouts/$name.json"
[ -f "$layout" ] || { echo "no layout $name: run scripts/dock.sh first" >&2; exit 1; }
jq -e '.. | objects | select(.id? == "spaces" and .content.mod? != null)' "$layout" >/dev/null \
  || { echo "$name has no spaces block" >&2; exit 1; }

rows=$(jq length "$APP/fleet-credits.json" 2>/dev/null || echo 0) # besides the Claude accounts
[ -d "${CODEX_HOME:-$HOME/.codex}/sessions" ] && rows=$((rows + 1))
usage="{\"id\":\"usage\",\"type\":\"block\",\"size\":{\"px\":$((140 + 27 * rows))},\"min\":120,\"content\":{\"mod\":\"fleet\",\"props\":{\"usage\":true}}}"
edit() {
  jq "$1" --arg mod "$2" --argjson usage "$usage" "$layout" > "$layout.next"
  mv "$layout.next" "$layout"
}
under='(.. | objects | select(.children? and any(.children[]; .id? == "spaces")) | .children)'

if $undo; then
  edit "$under |= map(select(.id? != \"usage\")) | (.. | objects | select(.id? == \"spaces\") | .content.mod) = \$mod | (.. | objects | select(.id? == \"agents\")) |= del(.hidden)" sheet-side
  echo "$name uses Herdr's sidebar again"
  exit 0
fi

old=""
if [ -d "$APP/mods/$MOD" ]; then
  old="$HOME/.Trash/$MOD-$(date +%Y%m%d-%H%M%S)"
  mv "$APP/mods/$MOD" "$old"
fi
restore() {
  echo "$1" >&2
  [ -d "$APP/mods/$MOD" ] && mv "$APP/mods/$MOD" "$HOME/.Trash/$MOD-failed-$(date +%Y%m%d-%H%M%S)"
  [ -n "$old" ] && mv "$old" "$APP/mods/$MOD"
  exit 1
}
herdr-app do mod.clone "{\"name\":\"sheet-side\",\"as\":\"$MOD\"}" >/dev/null || restore "could not copy sheet-side"
[ -d "$APP/mods/$MOD" ] || restore "the copy did not appear in $APP/mods"
for f in status.js view.js threads.js files.js filesmenu.js actions.js wrote.py link.svg fold-all.svg unfold-all.svg; do cp "$here/sidebar/$f" "$APP/mods/$MOD/"; done
for f in base64.js later.js copy.svg pull-request.svg issue.svg release.svg jira.svg; do cp "$here/mods/fleet/$f" "$APP/mods/$MOD/"; done
python3 "$here/sidebar/patch.py" "$APP/mods/$MOD" || restore "Herdr's sidebar changed: sidebar/patch.py needs new anchors"
herdr-app check "$APP/mods/$MOD" >/dev/null || restore "the patched sidebar fails herdr-app check"

edit "$under |= map(select(.id? != \"usage\")) + [\$usage] | (.. | objects | select(.id? == \"spaces\") | .content.mod) = \$mod | (.. | objects | select(.id? == \"agents\") | .hidden) = true" "$MOD"
echo "$name lists agents by status"
