#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# PermissionRequest hook for questions asked from the Claude Island panel.
#
# The panel passes this hook to its own `claude -p` runs with --settings,
# giving the requests folder as the first argument. Any other Claude session
# doesn't have the hook, and without a valid folder this exits silently so
# the normal permission flow runs.
#
# Flow: write the request (Claude's hook JSON) to <dir>/<id>.json, wait for
# the panel to write "allow" or "deny" to <dir>/<id>.answer, reply to Claude.

dir="${1:-}"
[ -n "$dir" ] && [ -d "$dir" ] && [ -O "$dir" ] || exit 0

wait_s=300
id="$(date +%s%N)-$$"
req="$dir/$id.json"
ans="$dir/$id.answer"

cat > "$req.tmp" && mv -f "$req.tmp" "$req" || exit 0
trap 'rm -f "$req" "$req.tmp" "$ans"' EXIT

answer=""
end=$((SECONDS + wait_s))
while [ $SECONDS -lt $end ]; do
    if [ -f "$ans" ]; then
        answer=$(cat "$ans")
        break
    fi
    sleep 0.2
done

if [ "$answer" = allow ]; then
    printf '%s' '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}'
elif [ -z "$answer" ]; then
    printf '%s' '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":"No answer in Claude Island within 5 minutes, so this was not allowed."}}}'
else
    printf '%s' '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":"The user chose Deny in Claude Island."}}}'
fi
exit 0
