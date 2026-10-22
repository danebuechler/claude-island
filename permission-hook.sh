#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# PermissionRequest hook for Claude Island: Claude's permission requests are
# answered from the dropdown (Allow / Deny / Always / Reply in terminal).
#
# Two ways it is used:
#   permission-hook.sh <dir>   the dropdown's own `claude -p` runs (passed
#                              with --settings); unanswered requests are
#                              denied after 5 minutes, since -p can't ask.
#   permission-hook.sh --all   every Claude Code session (from
#                              ~/.claude/settings.json). The terminal shows
#                              its own prompt at the same time; whichever
#                              you answer first wins (Claude stops this hook
#                              when you answer in the terminal).
#
# Never blocks Claude: with --all it exits at once, giving no answer (so the
# normal prompt is used), when neither Claude Island nor its phone bridge is
# listening, and it gives up
# quietly after 15 minutes, when the extension goes away, or when the
# extension drops the request.
#
# Flow: write the request (Claude's hook JSON) to <dir>/<id>.json, wait for
# the extension to write <dir>/<id>.answer, reply to Claude with it.
#
# The Always and "reply in terminal" options follow Coucou
# (https://github.com/Louis-CFM/coucou, MIT, Copyright (c) 2026 Louis
# Raillé); no code from it is used here.

mode=panel
dir="${1:-}"
if [ "$dir" = --all ]; then
    mode=all
    # The dropdown's own runs already have their own copy of this hook.
    [ -n "${CLAUDE_ISLAND_PANEL_RUN:-}" ] && exit 0
    dir="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/claude-island/permissions"
fi
[ -n "$dir" ] && [ -d "$dir" ] && [ -O "$dir" ] || exit 0

# Is Claude Island listening? The extension writes GNOME Shell's process
# id to .listening; the phone bridge writes its own to .listening-bridge
# while a phone is paired (so the phone can answer while the screen is
# locked).
listening() {
    local f pid
    for f in "$dir/.listening" "$dir/.listening-bridge"; do
        pid=$(cat "$f" 2>/dev/null) || continue
        case "$pid" in ''|*[!0-9]*) continue ;; esac
        kill -0 "$pid" 2>/dev/null && return 0
    done
    return 1
}
[ "$mode" = all ] && ! listening && exit 0

if [ "$mode" = all ]; then
    wait_s=900
    id="s-$(date +%s%N)-$$"
else
    wait_s=300
    id="p-$(date +%s%N)-$$"
fi
req="$dir/$id.json"
ans="$dir/$id.answer"

umask 077
cat > "$req.tmp" && mv -f "$req.tmp" "$req" || exit 0
trap 'rm -f "$req" "$req.tmp" "$ans"' EXIT
# Answered in the terminal: Claude stops this hook. Clean up and go.
trap 'exit 0' TERM HUP INT

answer=""
end=$((SECONDS + wait_s))
n=0
while [ $SECONDS -lt $end ]; do
    if [ -f "$ans" ]; then
        answer=$(cat "$ans")
        break
    fi
    [ -f "$req" ] || exit 0             # the extension dropped it
    n=$((n + 1))
    if [ "$mode" = all ] && [ $((n % 5)) -eq 0 ] && ! listening; then
        exit 0                          # Claude Island went away
    fi
    sleep 0.2
done

case "$answer" in
    '{"hookSpecificOutput":'*)
        # The full reply, written by the extension (Allow, Always, Deny).
        printf '%s' "$answer" ;;
    pass)
        # "Reply in terminal": no answer, the terminal prompt decides.
        ;;
    allow)
        printf '%s' '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}' ;;
    '')
        # Nobody answered here. A terminal session still has its own prompt;
        # the dropdown's own runs can't ask anywhere else, so deny.
        [ "$mode" = panel ] &&
            printf '%s' '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":"No answer in Claude Island within 5 minutes, so this was not allowed."}}}' ;;
    *)
        printf '%s' '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"deny","message":"The user chose Deny in Claude Island."}}}' ;;
esac
exit 0
