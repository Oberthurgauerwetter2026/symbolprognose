# ICON-D2 check (10.12.2026)

One-off analysis scripts, not part of any import.
- `chk.py`: re-downloads DWD originals for six lead times, checks run/validity/accumulation keys, recomputes mm/h and compares with the cached import data and the rendered PNGs.
- `tex.py`: matches browser screenshots of the map against the published ICON-D2 PNGs to find which image was actually shown.
