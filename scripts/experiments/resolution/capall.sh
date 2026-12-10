#!/bin/bash
cd /dev-server/node_modules/.cache/restest; D=/dev-server/scripts/experiments/resolution
one() { # case zoom suffix
  i=0; for g in 66x96 107x152 202x287; do
    (PORT=$i ZOOM_IN=$2 python $D/capture_res.py $1-r$g cap/$1$3-$g "Do 22:00" "Fr 05:00" > cap_$1$3_$g.out 2>&1; tail -1 cap_$1$3_$g.out) &
    i=$((i+1)); done; wait; }
mkdir -p cap
one front 0 ""; one front 2 z; one stau 0 ""; one dez8 0 ""; one stau 2 z
echo CAPDONE
