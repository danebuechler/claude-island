#!/bin/bash
# drag.sh X1 Y1 X2 Y2 [hold_s]: press at X1,Y1, drag to X2,Y2 (in steps), hold, release.
H=$(cd "$(dirname "$0")" && pwd)
"$H/eval.sh" "const {Clutter, GLib} = imports.gi; const seat = global.stage.context.get_backend().get_default_seat();
global._ciPtr ??= seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
global._ciPtr.notify_absolute_motion(GLib.get_monotonic_time(), $1, $2);
global._ciPtr.notify_button(GLib.get_monotonic_time() + 1000, Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED); 1" >/dev/null
sleep 0.3
for i in $(seq 1 12); do
  "$H/eval.sh" "global._ciPtr.notify_absolute_motion(imports.gi.GLib.get_monotonic_time(), $1 + ($3 - $1) * $i / 12, $2 + ($4 - $2) * $i / 12); 1" >/dev/null; sleep 0.08
done
sleep ${5:-1}
