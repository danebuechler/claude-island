#!/bin/bash
# click.sh X Y (real pointer click via a virtual device; first click after start may be dropped)
H=$(cd "$(dirname "$0")" && pwd)
"$H/eval.sh" "const {Clutter, GLib} = imports.gi; const seat = global.stage.context.get_backend().get_default_seat();
global._ciPtr ??= seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
const t = GLib.get_monotonic_time(); global._ciPtr.notify_absolute_motion(t, $1, $2);
global._ciPtr.notify_button(t + 1000, Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
global._ciPtr.notify_button(t + 60000, Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED); 'clicked'"
