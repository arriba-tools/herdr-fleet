#!/bin/sh
# Copies the fleet mod into the Herdr app, binds cmd-shift-f to it, and checks it.
# Herdr reloads a mod when its files change, so this also updates a running window.
set -eu

src=$(cd "$(dirname "$0")/.." && pwd)/mods/fleet
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
dest=$app/mods/fleet

if [ -L "$dest" ]; then
  echo "$dest is a link; Herdr does not reload linked folders, so remove it first" >&2
  exit 1
fi
mkdir -p "$dest"
rsync -a --exclude '*.test.mjs' --exclude '*.d.ts' --exclude jsconfig.json "$src/" "$dest/"

keys=$app/keys.json
[ -f "$keys" ] || printf '{}\n' > "$keys"
bound=$(jq -r '.global["cmd-shift-f"] // ""' "$keys")
if [ -z "$bound" ]; then
  tmp=$(mktemp)
  jq '.global["cmd-shift-f"] = "mod.open:fleet"' "$keys" > "$tmp" && mv "$tmp" "$keys"
  echo "bound cmd-shift-f to the fleet window"
elif [ "$bound" != "mod.open:fleet" ]; then
  echo "cmd-shift-f already runs $bound; bind mod.open:fleet to another key in $keys" >&2
fi

herdr-app check "$dest"
