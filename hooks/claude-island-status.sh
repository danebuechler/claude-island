#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Claude Code hook for Claude Island.
# Usage (from ~/.claude/settings.json hooks): claude-island-status.sh <state>
#   state: working | waiting | done | idle | end (session closed)
#
# Each Claude session's latest state is kept in ~/.cache/claude-island/sessions,
# and the combined state is written to ~/.cache/claude-status:
#   waiting  if any live session is waiting on you
#   working  if any live session is working
#   otherwise the state this event reported (done / idle)
# Always exits 0 so it can never block or disturb Claude Code.

state="$1"
cache="${XDG_CACHE_HOME:-$HOME/.cache}"
dir="$cache/claude-island/sessions"
out="$cache/claude-status"
stale_min=30   # ignore "working"/"waiting" sessions silent for this long (crashed)

input=$(cat 2>/dev/null)
sid=$(printf '%s' "$input" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([A-Za-z0-9_.-]*\)".*/\1/p' | head -n1)
case "$sid" in .*) sid="" ;; esac   # never "." or ".." or a hidden name
mkdir -p "$dir" 2>/dev/null || exit 0

case "$state" in
    end)  # A session closing right after it finished should still read "done".
          [ -n "$sid" ] && rm -f "$dir/$sid"
          [ "$(cat "$out" 2>/dev/null)" = done ] && state=done || state=idle ;;
    working|waiting|done|idle) [ -n "$sid" ] && printf '%s\n' "$state" > "$dir/$sid" ;;
    *) exit 0 ;;
esac

combined="$state"
live=$(find "$dir" -maxdepth 1 -type f -mmin -"$stale_min" -exec cat {} + 2>/dev/null)
if printf '%s\n' "$live" | grep -qx waiting; then
    combined=waiting
elif printf '%s\n' "$live" | grep -qx working; then
    combined=working
fi

# Forget finished sessions after a day.
find "$dir" -maxdepth 1 -type f -mmin +1440 -delete 2>/dev/null

# Atomic replace so the extension never reads a half-written file.
tmp="$out.$$"
printf '%s\n' "$combined" > "$tmp" && mv -f "$tmp" "$out"
exit 0
