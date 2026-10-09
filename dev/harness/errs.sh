#!/bin/bash
H=$(cd "$(dirname "$0")" && pwd)
n=$(command grep -acE "JS ERROR|JS WARNING|gnome-shell.*claude-island" "$H/shell.log")
echo "test-shell log: $n error/warning line(s)"; command grep -a -A4 -E "JS ERROR|JS WARNING|gnome-shell.*claude-island" "$H/shell.log" | head -20
