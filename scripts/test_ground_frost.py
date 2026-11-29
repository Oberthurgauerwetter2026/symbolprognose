from datetime import datetime, timedelta, timezone

import numpy as np
from _obs import ground_frozen
from _phase import ground_frost_gate

NOW = datetime(2026, 1, 10, 12, 0, tzinfo=timezone.utc)


def series(temps, soil=None, step=10):
    """Älteste zuerst, letzter Wert zum Zeitpunkt NOW."""
    n = len(temps)
    return [(NOW - timedelta(minutes=step * (n - 1 - i)), t, None, soil) for i, t in enumerate(temps)]


def test_three_hours_of_frost_means_frozen_ground():
    assert ground_frozen(series([2.0] + [-1.0] * 19), NOW) is True


def test_frost_for_less_than_three_hours_means_warm_ground():
    assert ground_frozen(series([2.0] * 10 + [-1.0] * 6), NOW) is False


def test_frozen_soil_wins_over_short_frost():
    assert ground_frozen(series([2.0] * 10 + [-1.0] * 6, soil=-0.2), NOW) is True


def test_warm_soil_wins_over_long_frost():
    assert ground_frozen(series([-1.0] * 30, soil=2.0), NOW) is False


def test_short_series_entirely_in_frost_stays_open():
    assert ground_frozen(series([-1.0] * 6), NOW) is None


def test_old_or_missing_readings_stay_open():
    assert ground_frozen([], NOW) is None
    assert ground_frozen(series([-1.0] * 30), NOW + timedelta(hours=4)) is None


def test_gap_in_series_does_not_prove_frost():
    old = [(NOW - timedelta(hours=6), -3.0, None, None)]
    assert ground_frozen(old + series([-1.0] * 6), NOW) is None


LAT, LON, EL = [47.55, 47.55, 47.0], [9.30, 9.32, 8.0], [430.0, 440.0, 430.0]


def test_warm_ground_nearby_cancels_freezing_rain_only_there():
    out = ground_frost_gate(LAT, LON, EL, [1.0, 1.0, 1.0], [(47.55, 9.31, 437, False)])
    np.testing.assert_array_equal(out, [0.0, 0.0, 1.0])


def test_frozen_ground_keeps_freezing_rain_and_never_adds_it():
    out = ground_frost_gate(LAT, LON, EL, [1.0, 0.0, 1.0], [(47.55, 9.31, 437, True)])
    np.testing.assert_array_equal(out, [1.0, 0.0, 1.0])


def test_no_station_statement_leaves_model_unchanged():
    np.testing.assert_array_equal(ground_frost_gate(LAT, LON, EL, [1.0, 1.0, 1.0], []), [1.0, 1.0, 1.0])


def test_nearer_frozen_station_outweighs_farther_warm_one():
    out = ground_frost_gate([47.55], [9.30], [430.0], [1.0], [(47.55, 9.30, 430, True), (47.60, 9.40, 430, False)])
    np.testing.assert_array_equal(out, [1.0])
