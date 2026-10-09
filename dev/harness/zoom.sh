#!/bin/bash
# zoom.sh out.png x y w h [factor]
H=$(cd "$(dirname "$0")" && pwd)
"$H/shot.sh" "$1" $2 $3 $4 $5 >/dev/null && python3 -I -c "
import sys; from PIL import Image
im=Image.open(sys.argv[1]); f=int(sys.argv[2]); im.resize((im.width*f, im.height*f), Image.NEAREST).save(sys.argv[1])" "$1" "${6:-6}"
