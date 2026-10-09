#!/bin/bash
H=$(cd "$(dirname "$0")" && pwd)
export DBUS_SESSION_BUS_ADDRESS=$(cat "$H/run/bus") XDG_CONFIG_HOME="$H/cfg" XDG_RUNTIME_DIR="$H/run" XDG_CACHE_HOME="$H/cache" XDG_DATA_HOME="$H/userdata" GSETTINGS_BACKEND=keyfile
exec "$@"
