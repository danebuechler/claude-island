#!/bin/bash
# ctrlkey.sh KEYSYM_NAME - Ctrl+key via a virtual keyboard, e.g. ctrlkey.sh v
H=$(cd "$(dirname "$0")" && pwd)
"$H/eval.sh" "const {Clutter, GLib} = imports.gi; const seat = global.stage.context.get_backend().get_default_seat();
global._ciKbd ??= seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
const t = GLib.get_monotonic_time(); const k = Clutter.KEY_$1;
global._ciKbd.notify_keyval(t, Clutter.KEY_Control_L, Clutter.KeyState.PRESSED);
global._ciKbd.notify_keyval(t + 20000, k, Clutter.KeyState.PRESSED); global._ciKbd.notify_keyval(t + 40000, k, Clutter.KeyState.RELEASED);
global._ciKbd.notify_keyval(t + 60000, Clutter.KEY_Control_L, Clutter.KeyState.RELEASED); 'ctrl $1'"
