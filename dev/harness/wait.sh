#!/bin/bash
H=$(cd "$(dirname "$0")" && pwd)
for i in $(seq 1 40); do [ -s "$H/run/bus" ] && "$H/eval.sh" 'global.context.unsafe_mode' 2>/dev/null | command grep -q true && { sleep 2; echo ready; exit 0; }; sleep 1; done; echo timeout; exit 1
