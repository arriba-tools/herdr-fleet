#!/bin/bash
# Keeps a Mattermost session, never the password, in the login keychain. mattermost.js runs it:
#   pipe FOLDER      makes a private pipe in a folder of its own there and prints that folder
#   login URL DIR    signs in with the JSON that is written to DIR/pipe
#   session          prints the server and the session
#   logout           ends the session and forgets it
set -u
SERVICE=herdr-fleet-mattermost
url() { security find-generic-password -s "$SERVICE" 2>/dev/null | sed -n 's/.*"acct"<blob>="\(.*\)"/\1/p'; }
token() { security find-generic-password -s "$SERVICE" -w 2>/dev/null; }
forget() { while security delete-generic-password -s "$SERVICE" >/dev/null 2>&1; do :; done; }

case "$1" in
  pipe)
    dir=$(mktemp -d "$2/.sign-in.XXXXXX") && mkfifo -m 600 "$dir/pipe" && echo "$dir" ;;
  login)
    server=$2 dir=$3
    # Opening both ends lets a writer go that nobody read from.
    trap '{ : 3<>"$dir/pipe"; } 2>/dev/null; rm -f "$dir/pipe"; rmdir "$dir"' EXIT
    reply=$(curl -sS -m 30 -i -H 'Content-Type: application/json' -H 'X-Requested-With: XMLHttpRequest' --data-binary @"$dir/pipe" "$server/api/v4/users/login" 2>&1 | tr -d '\r')
    session=$(printf '%s\n' "$reply" | sed -n 's/^[Tt]oken: *\([A-Za-z0-9]*\)$/\1/p' | head -1)
    [ -n "$session" ] || { printf '%s\n' "$reply" | tail -1 >&2; exit 1; }
    forget
    # security reads its command from standard input, which keeps the session out of the process list.
    printf 'add-generic-password -a "%s" -s "%s" -w "%s"\n' "$server" "$SERVICE" "$session" | security -i >/dev/null
    [ "$(token)" = "$session" ] || { echo "the keychain did not take the session" >&2; exit 1; } ;;
  session)
    server=$(url)
    [ -n "$server" ] || exit 1
    printf '%s\n%s\n' "$server" "$(token)" ;;
  logout)
    server=$(url)
    [ -z "$server" ] || curl -sS -m 15 -X POST -H @<(printf 'Authorization: Bearer %s' "$(token)") "$server/api/v4/users/logout" >/dev/null
    forget ;;
esac
