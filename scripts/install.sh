#!/bin/sh
# Copies the fleet mods into the Herdr app, binds cmd-shift-f to a Fleet pane, and checks it.
# Herdr reloads a mod when its files change, so this also updates a running window.
set -eu

mods=$(cd "$(dirname "$0")/.." && pwd)/mods
src=$mods/fleet
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
dest=$app/mods/fleet

if [ -L "$dest" ]; then
  echo "$dest is a link; Herdr does not reload linked folders, so remove it first" >&2
  exit 1
fi
mkdir -p "$dest"
rsync -a --exclude '*.test.mjs' --exclude '*.d.ts' --exclude jsconfig.json "$src/" "$dest/"
mkdir -p "$app/mods/fleet-toast"
rsync -a "$mods/fleet-toast/" "$app/mods/fleet-toast/"
cp "$app/mods/toast/main.js" "$app/mods/fleet-toast/toast.js"

keys=$app/keys.json
pane='{"command":"pane.split","args":{"direction":"right","mod":"fleet"}}'
[ -f "$keys" ] || printf '{}\n' > "$keys"
bound=$(jq -c '.global["cmd-shift-f"] // ""' "$keys")
# An empty key, or this mod's older window binding, gets the pane.
if [ "$bound" = '""' ] || [ "$bound" = '"mod.open:fleet"' ]; then
  tmp=$(mktemp)
  jq --argjson pane "$pane" '.global["cmd-shift-f"] = $pane' "$keys" > "$tmp" && mv "$tmp" "$keys"
  echo "bound cmd-shift-f to the Fleet pane"
elif [ "$bound" != "$(printf '%s' "$pane" | jq -c .)" ]; then
  echo "cmd-shift-f already runs $bound; bind $pane to another key in $keys" >&2
fi

herdr-app check "$dest"
herdr-app check "$app/mods/fleet-toast"
