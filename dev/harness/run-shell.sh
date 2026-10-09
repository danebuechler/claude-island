#!/bin/bash
# Throwaway headless GNOME Shell on a private D-Bus with isolated settings and cache.
# Usage: run-shell.sh "<enabled-extension uuids, comma separated>"
H=$(cd "$(dirname "$0")" && pwd)
rm -rf "$H/cfg" "$H/run" "$H/cache"; mkdir -p "$H/cfg/glib-2.0/settings" "$H/run" "$H/cache"; chmod 700 "$H/run"
cp "$H/seed.keyfile" "$H/cfg/glib-2.0/settings/keyfile"
export XDG_CACHE_HOME="$H/cache" XDG_CONFIG_HOME="$H/cfg" XDG_RUNTIME_DIR="$H/run" GSETTINGS_BACKEND=keyfile
export XDG_DATA_HOME="$H/userdata"
export XDG_DATA_DIRS="$H/data:${XDG_DATA_DIRS:-/usr/local/share:/usr/share}"
unset WAYLAND_DISPLAY DISPLAY DBUS_SESSION_BUS_ADDRESS
LIST=$(echo "island-testhelper@local,$1" | sed "s/[^,]\+/'&'/g")
gsettings set org.gnome.shell enabled-extensions "[$LIST]"
gsettings set org.gnome.shell disabled-extensions "['ding@rastersoft.com','tiling-assistant@ubuntu.com','snapd-prompting@canonical.com','snapd-search-provider@canonical.com']"
gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'
exec dbus-run-session -- bash -c '
  echo "$DBUS_SESSION_BUS_ADDRESS" > "'"$H"'/run/bus"
  exec gnome-shell --headless --wayland --no-x11 --virtual-monitor 1920x1080 --mode=ubuntu --force-animations' > "$H/shell.log" 2>&1
