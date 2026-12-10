"""Versuch «Nowcast geführt». Offline-Bausteine (stationary_part, model_factor, guided)
plus `choose_speed_factor`, das als einziger Teil im Radarimport für die getrennte
Testbildfolge `radar/nowcast-test/` verwendet wird (opt-in, soft-fail).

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


#: Geprüfte Anteile des Radarvektors; der volle Vektor steht zuerst und gewinnt bei Gleichstand.
SPEED_FACTORS = (1.0, 0.75, 0.5, 0.25, 0.0)


def choose_speed_factor(hindcast, current: np.ndarray, *, min_wet_share: float = 0.005,
                        wet_mmh: float = 0.1) -> tuple[float, dict[float, float]]:
    """Welcher Anteil des Radarvektors hätte die letzte halbe Stunde am besten erklärt?

    `hindcast(anteil)` liefert das mit diesem Anteil bis jetzt verlagerte ältere
    Messbild. Verglichen wird der mittlere absolute Fehler gegen die aktuelle
    Messung. Ohne nennenswerten Niederschlag oder ohne klar besseren Anteil
    bleibt der volle Radarvektor (Faktor 1.0): die Messung senkt die
    Geschwindigkeit nur, sie erfindet nie eine Richtung oder mehr Tempo.
    """
    cur = np.nan_to_num(current, nan=0.0)
    if float((cur >= wet_mmh).mean()) < min_wet_share:
        return 1.0, {}
    errors: dict[float, float] = {}
    for f in SPEED_FACTORS:
        guess = np.nan_to_num(hindcast(f), nan=0.0)
        if guess.shape != cur.shape:
            raise ValueError("Rückblick und Messung haben unterschiedliche Raster")
        errors[f] = float(np.abs(guess - cur).mean())
    best = 1.0
    for f in SPEED_FACTORS:
        if errors[f] < errors[best]:
            best = f
    return best, errors
