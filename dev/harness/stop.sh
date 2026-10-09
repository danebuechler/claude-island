#!/bin/bash
pkill -f "gnome-shell --headles[s] --wayland --no-x11 --virtual-monitor 1920x1080" && echo stopped || echo "not running"
