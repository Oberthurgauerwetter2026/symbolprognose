#!/bin/bash
# Arbeitsverzeichnis = Datenordner (ausserhalb des Repos); TARGET = Beginn der verschobenen Prognosezeit (UTC)
export PYTHONPATH=/dev-server/scripts/experiments/resolution:/dev-server/scripts/experiments/d2native:/dev-server/scripts/experiments/advect:/dev-server/scripts
D=/dev-server/scripts/experiments/resolution
for g in 66x96 107x152 202x287; do
GRID=$g python $D/res_case.py front 2026-12-10T06 2026-12-10T08:00 2026-12-10T15:00
GRID=$g python $D/res_case.py stau 2026-12-09T21 2026-12-09T23:00 2026-12-10T06:00
GRID=$g python $D/res_case.py dez8 2026-12-08T12 2026-12-08T15:00 2026-12-08T22:00
done
for n in "front 2026-12-10T06" "stau 2026-12-09T21" "dez8 2026-12-08T12"; do python $D/res_render.py $n $TARGET 2>&1 | cut -c1-700; done
echo ALLDONE
