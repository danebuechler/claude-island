#!/bin/bash
# dropto.sh hold|ask: drag the dragsrc test window's file onto that drop target.
H=$(cd "$(dirname "$0")" && pwd)
[ -z "$SRC" ] && SRC=$("$H/eval.sh" "const w=global.display.list_all_windows().find(w=>w.title==='dragsrc'); const r=w.get_frame_rect(); (r.x+r.width/2)+' '+(r.y+r.height/2)" | sed "s/.*'\"*\([0-9. ]*\)\"*'.*/\1/")
read SX SY <<< "$SRC"
"$H/drag.sh" $SX $SY 900 300 0.3
for i in $(seq 1 25); do
  "$H/eval.sh" "String(global.display.list_all_windows().some(w=>w.title==='Claude Island drop zone' && w.showing_on_its_workspace()))" | grep -q true && break; sleep 0.2
done
sleep 0.3
Z=$("$H/eval.sh" "const w=global.display.list_all_windows().find(w=>w.title==='Claude Island drop zone' && w.showing_on_its_workspace()); const r=w.get_frame_rect(); [r.x,r.y,r.width,r.height].join(' ')" | sed "s/.*'\"*\([0-9 ]*\)\"*'.*/\1/")
read ZX ZY ZW ZH <<< "$Z"
[ "$1" = ask ] && TX=$((ZX + ZW*3/4)) || TX=$((ZX + ZW/4)); TY=$((ZY + ZH/2))
for i in 1 2 3 4 5 6; do "$H/eval.sh" "global._ciPtr.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(), 900 + ($TX - 900) * $i / 6, 300 + ($TY - 300) * $i / 6); 1" >/dev/null; sleep 0.08; done
sleep 0.6
[ -n "$2" ] && "$H/shot.sh" "$2" $((ZX-30)) 0 $((ZW+60)) $((ZY+ZH+20)) >/dev/null
"$H/release.sh"; sleep 1.2
echo "zone was at $ZX,$ZY ${ZW}x$ZH; dropped at $TX,$TY"
