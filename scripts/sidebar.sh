#!/bin/sh
# Lists each space's agents under it in the layout's sidebar and hides the separate Agents list.
# The sidebar is a patched copy of Herdr's sheet-side mod: run this again after a Herdr update.
# --undo puts Herdr's sidebar back.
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

edit() {
  jq "$1" --arg mod "$2" "$layout" > "$layout.next"
  mv "$layout.next" "$layout"
}

if $undo; then
  edit '(.. | objects | select(.id? == "spaces") | .content.mod) = $mod | (.. | objects | select(.id? == "agents")) |= del(.hidden)' sheet-side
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
cp "$here/sidebar/space-agents.js" "$here/sidebar/view.js" "$here/sidebar/fold-all.svg" "$here/sidebar/unfold-all.svg" "$APP/mods/$MOD/"
python3 "$here/sidebar/patch.py" "$APP/mods/$MOD" || restore "Herdr's sidebar changed: sidebar/patch.py needs new anchors"
herdr-app check "$APP/mods/$MOD" >/dev/null || restore "the patched sidebar fails herdr-app check"

edit '(.. | objects | select(.id? == "spaces") | .content.mod) = $mod | (.. | objects | select(.id? == "agents") | .hidden) = true' "$MOD"
echo "$name lists agents under their spaces"
