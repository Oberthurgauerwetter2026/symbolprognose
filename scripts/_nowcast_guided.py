"""Versuch «Nowcast geführt» (nur offline, nicht im Import verdrahtet).

Zwei Bausteine, beide ohne erfundene Zellen:
1. Ortsfester Anteil aus der Messung: was an einem Ort über die letzte halbe
   Stunde mindestens blieb (Stauregen), bleibt stehen; nur der Rest wird mit
   dem Radarvektor verlagert.
2. Modelltendenz: Verhältnis der flächig gemittelten Modellmenge zwischen
   Start und Ziel, gedämpft und begrenzt; multipliziert nur gemessenen
   Niederschlag, erzeugt also nie Niederschlag auf trockener Fläche.
Auswertung: scripts/experiments/nowcast/.
"""
from __future__ import annotations

import numpy as np

from _nowcast import _box_sum


def stationary_part(current: np.ndarray, earlier: list[np.ndarray]) -> np.ndarray:
    """Ortsfestes Minimum über die Messbilder; fehlende Werte gelten als trocken."""
    out = np.nan_to_num(current, nan=0.0).astype(float)
    for field in earlier:
        if field.shape != out.shape:
            raise ValueError("Messbilder haben unterschiedliche Raster")
        out = np.minimum(out, np.nan_to_num(field, nan=0.0))
    return np.maximum(out, 0.0)


def model_factor(model_start: np.ndarray | None, model_target: np.ndarray | None, *,
                 radius: int = 16, floor: float = 0.1, strength: float = 0.5,
                 cap: float = 3.0) -> np.ndarray | None:
    """Flächige Modelltendenz als Faktor; None (= neutral) ohne Modellfelder.

    `model_start` ist das Modell zum Messzeitpunkt, für verlagerten Niederschlag
    bereits gleich verlagert wie das Radar; `floor` (mm/h) dämpft Verhältnisse
    aus fast trockenen Modellflächen, `strength` 0.5 = halbe Tendenz.
    """
    if model_start is None or model_target is None or model_start.shape != model_target.shape:
        return None
    n = float((2 * radius + 1) ** 2)
    a = _box_sum(np.nan_to_num(model_start, nan=0.0).astype(float), radius) / n
    b = _box_sum(np.nan_to_num(model_target, nan=0.0).astype(float), radius) / n
    ratio = np.clip((b + floor) / (a + floor), 1.0 / cap, cap)
    return ratio ** strength


def guided(stationary: np.ndarray, moved: np.ndarray,
           factor_fixed: np.ndarray | None, factor_moved: np.ndarray | None) -> np.ndarray:
    """Zielbild: stehender Anteil am Ort plus bereits verlagerter Rest, je mit eigener Tendenz."""
    a = stationary if factor_fixed is None else stationary * factor_fixed
    b = moved if factor_moved is None else moved * factor_moved
    return np.maximum(a, 0.0) + np.maximum(b, 0.0)
