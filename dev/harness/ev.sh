#!/bin/bash
# ev.sh '<js expr>'  - evaluate in the test shell and print the plain result
H=$(cd "$(dirname "$0")" && pwd)
"$H/eval.sh" "$1" | python3 -I -c "
import sys, ast, json
raw = sys.stdin.read().strip()
ok, val = ast.literal_eval(raw.replace('(true,', '(True,').replace('(false,', '(False,'))
try: val = json.loads(val)
except Exception: pass
print(val if ok else 'EVAL ERROR: ' + str(val))"
