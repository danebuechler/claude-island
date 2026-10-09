#!/bin/bash
H=$(cd "$(dirname "$0")" && pwd)
"$H/sh.sh" gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell --method org.gnome.Shell.Eval "$1"
