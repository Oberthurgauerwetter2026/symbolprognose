# pressure-map-generator
- Pressure-map fronts come from front_analysis.py (Python, tested): theta-w at 850 hPa, locator zero lines drawn first and masked afterwards, bridged breaks, type from the front speed, in the order of the Sansom & Catto (2024) reference code, because masking before drawing tore fronts into fragments. generate.mjs only draws its GeoJSON and soft-fails to a map without fronts.
- Thresholds stay at the reference calibration and the number of smoothing passes scales with the grid spacing, so a change of resolution keeps the same physical smoothing length.
- Occlusions are not analysed (no reliable objective criterion); the legend lists them only when the GeoJSON contains one.
