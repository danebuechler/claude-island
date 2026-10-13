#!/bin/bash
# key.sh KEYSYM_NAME  - real key press via a virtual keyboard, e.g. key.sh Escape
H=$(cd "$(dirname "$0")" && pwd)
"$H/eval.sh" "const {Clutter, GLib} = imports.gi; const seat = global.stage.context.get_backend().get_default_seat();
global._ciKbd ??= seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
const t = GLib.get_monotonic_time(); const k = Clutter.KEY_$1;
global._ciKbd.notify_keyval(t, k, Clutter.KeyState.PRESSED); global._ciKbd.notify_keyval(t + 20000, k, Clutter.KeyState.RELEASED); 'key $1'"
