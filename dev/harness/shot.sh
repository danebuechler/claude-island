#!/bin/bash
# shot.sh out.png x y w h
H=$(cd "$(dirname "$0")" && pwd); OUT=$(realpath -m "$1")
"$H/sh.sh" gdbus call --session --dest org.gnome.Shell.Screenshot --object-path /org/gnome/Shell/Screenshot --method org.gnome.Shell.Screenshot.ScreenshotArea $2 $3 $4 $5 false "$OUT" >/dev/null && echo "$OUT"
