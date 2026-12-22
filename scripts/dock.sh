#!/bin/sh
# Copies Herdr's main layout to a layout of your own (default main-fleet) with a Fleet column on
# the right of the terminals, switches to it, and binds cmd-shift-f there to show or hide the column.
# Herdr replaces its own layouts on every start, so the column can only live in a copy.
set -eu

app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
name=${1:-main-fleet}
file=$app/layouts/$name.json
column='{"id":"fleet","type":"block","size":{"px":400},"min":300,"max":720,"content":{"mod":"fleet","props":{"column":true}}}'
toggle='{"command":"layout.toggle","args":{"id":"fleet"}}'

if [ ! -f "$file" ]; then
  herdr-app do layout.clone "$(jq -nc --arg as "$name" '{name: "main", as: $as}')" >/dev/null
  echo "copied the main layout to $name"
fi
if ! jq -e '[.. | objects | select(.id? == "fleet")] | length > 0' "$file" >/dev/null; then
  tmp=$(mktemp)
  jq --argjson col "$column" '(.. | objects | select(.id? == "sheet") | .children) += [$col]' "$file" > "$tmp"
  mv "$tmp" "$file"
  echo "added the Fleet column to $name"
fi

keys=$app/keys.json
[ -f "$keys" ] || printf '{}\n' > "$keys"
tmp=$(mktemp)
jq --arg section "layout:$name" --argjson toggle "$toggle" '.[$section]["cmd-shift-f"] = $toggle' "$keys" > "$tmp"
mv "$tmp" "$keys"

herdr-app do layout.switch "$(jq -nc --arg name "$name" '{name: $name}')" >/dev/null
echo "showing $name; cmd-shift-f shows or hides the column"
