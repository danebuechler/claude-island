#!/bin/bash
H=$(cd "$(dirname "$0")" && pwd)
"$H/eval.sh" "global._ciPtr.notify_button(imports.gi.GLib.get_monotonic_time(), imports.gi.Clutter.BUTTON_PRIMARY, imports.gi.Clutter.ButtonState.RELEASED); 1" >/dev/null
