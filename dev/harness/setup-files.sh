#!/bin/bash
# setup-files.sh DIR: start the test shell with a Files window on DIR at 300,300.
H=$(cd "$(dirname "$0")" && pwd)
"$H/stop.sh" >/dev/null; sleep 1
(setsid "$H/run-shell.sh" "claude-island@danebuechler" &)
for i in $(seq 30); do sleep 1; "$H/eval.sh" "1" 2>/dev/null | grep -q "true" && break; done; sleep 4
"$H/eval.sh" "Main.overview.hide(); 1" >/dev/null; sleep 1.5
WD=$(ls "$H/run" | grep -m1 '^wayland-[0-9]*$')
(setsid "$H/sh.sh" env WAYLAND_DISPLAY=$WD GDK_BACKEND=wayland nautilus --new-window "$1" > "$H/naut.log" 2>&1 &); sleep 5
"$H/eval.sh" "const w=global.display.list_all_windows().find(w=>w.get_wm_class()==='org.gnome.Nautilus'); w.move_resize_frame(true, 300, 300, 900, 500); 1" >/dev/null; sleep 1
"$H/click.sh" 900 700 >/dev/null; sleep 0.4; "$H/click.sh" 900 700 >/dev/null; sleep 0.4
