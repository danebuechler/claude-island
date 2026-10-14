#!/bin/bash
# Stop the test shell and every service it started (they all share its
# private runtime folder), then unmount its FUSE mounts.
H=$(cd "$(dirname "$0")" && pwd)
pids() {
    for p in $(pgrep -u "$(id -u)"); do
        [ "$p" = $$ ] && continue
        { tr '\0' '\n' < "/proc/$p/environ"; } 2>/dev/null | grep -aqx "XDG_RUNTIME_DIR=$H/run" && echo "$p"
    done
}
P=$(pids)
[ -z "$P" ] && { echo "not running"; exit 0; }
echo "$P" | xargs -r kill 2>/dev/null; sleep 1
P=$(pids); [ -n "$P" ] && echo "$P" | xargs -r kill -9 2>/dev/null
for m in "$H/run/doc" "$H/run/gvfs"; do
    mountpoint -q "$m" && { fusermount3 -u "$m" 2>/dev/null || fusermount -u "$m" 2>/dev/null; }
done
echo stopped
