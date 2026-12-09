"""Measured ground/column -> fine radar/forecast PNG regression tests."""
import io
import pytest
import zipfile
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import numpy as np
from PIL import Image
from _obs import parse_dwd, observations_at, DWD, MCH
from _column_trend import project_aloft
from _measured_phase import correct_pixels, thermal_fraction, reference_index
from _phase import ALPHA_SNOW, ALPHA_SLEET, station_correct
import ingest_openmeteo as forecast
import ingest_radar as radar

NOW = datetime(2026, 11, 29, 21, tzinfo=timezone.utc)


def pixel(t=0., observed=3.5, td=3.5, mountain=None, future_t=None):
    arr = lambda v: np.array([[v]], dtype=np.float32)
    obs = [(47.5531, 9.3204, 437., observed, td)]
    if mountain:
        obs += [mountain]
    return correct_pixels(arr(1.), arr(t if future_t is None else future_t),
        arr(t if future_t is None else future_t), arr(.5), arr(47.5531), arr(9.3204),
        arr(437.), obs, arr(t), arr(t))


def test_warm_saturated_ground_overrules_cold_model():
    fraction, temp = pixel()
    assert fraction[0, 0] == 0.
    assert temp[0, 0] > 2.5


def test_station_residual_has_full_priority_near_station():
    value = station_correct(np.array([47.5531]), np.array([9.3204]),
                            np.array([437.]), np.array([0.]), [(47.5531, 9.3204, 437., 3.5)])
    np.testing.assert_allclose(value, [3.5], atol=.001)


def test_equal_model_trend_stays_rain_at_hour_eight():
    assert pixel(future_t=0.)[0][0, 0] == 0.


def test_real_cooling_can_change_rain_to_snow():
    assert pixel(future_t=-4.)[0][0, 0] == 1.


def test_isothermy_still_allows_lowland_snow():
    assert pixel(observed=.2, td=.2)[0][0, 0] == 1.


def test_evaporation_cooling_not_blocked_by_positive_air_temperature():
    assert pixel(observed=3., td=-8.)[0][0, 0] >= .7


def test_warm_hoernli_melts_snow_below_but_summit_alone_does_not():
    hoernli = (47.37, 8.94, 1133., 4., 4.)
    saentis = (47.25, 9.34, 2501., 2., 2.)
    assert pixel(observed=-.2, td=-.2, mountain=hoernli)[0][0, 0] < .7
    assert pixel(observed=-.2, td=-.2, mountain=saentis)[0][0, 0] == 1.


def test_near_zero_hoernli_does_not_impose_rain():
    assert pixel(observed=.2, td=.2, mountain=(47.37, 8.94, 1133., .4, .4))[0][0, 0] == 1.


def test_fine_contours_have_rain_sleet_snow_without_fixed_altitudes():
    f = thermal_fraction(np.array([3., 2., 1.2, 0.]))
    assert f[0] == 0.
    assert f[1] < .3
    assert .3 <= f[2] < .7
    assert f[3] == 1.


def test_lake_shore_uses_actual_air_not_a_permanent_snow_ban():
    assert pixel(observed=4., td=4.)[0][0, 0] == 0.
    assert pixel(observed=-1., td=-1.)[0][0, 0] == 1.


def test_uncovered_pixels_keep_the_original_model_phase():
    arr = lambda v: np.array([[v]], dtype=np.float32)
    result, _ = correct_pixels(arr(1.), arr(3.), arr(3.), arr(.5), arr(47.55),
        arr(9.32), arr(437.), [(46.5, 7., 437., 4., 4.)])
    assert result[0, 0] == 1.


def test_positive_dry_mountain_measurement_still_allows_snow():
    arr = lambda v: np.array([[v]], dtype=np.float32)
    result, temp = correct_pixels(arr(1.), arr(0.), arr(0.), arr(.5), arr(47.3709),
        arr(8.9416), arr(1133.), [(47.3709, 8.9416, 1133., 2.2, -5.2)])
    assert temp[0, 0] < .5
    assert result[0, 0] == 1.


def test_upper_layer_uses_own_model_delta_not_ground_cooling():
    obs = [(47.37, 8.94, 1133., 3., 2.)]
    hourly = {'time': [NOW.isoformat(), (NOW+timedelta(hours=8)).isoformat()],
              'geopotential_height_925hPa': [800., 800.], 'temperature_925hPa': [2., 3.],
              'geopotential_height_850hPa': [1450., 1450.], 'temperature_850hPa': [1., 1.]}
    profiles = [{'latitude': 47.37, 'longitude': 8.94, 'hourly': hourly}]
    # 1133 m liegt zwischen 925 hPa (800 m, +1 K) und 850 hPa (1450 m, ±0 K):
    # die Änderung wird nach Höhe interpoliert, nicht von einer Fläche übernommen.
    share = (1133. - 800.) / (1450. - 800.)
    assert project_aloft(obs, NOW, NOW+timedelta(hours=8), profiles)[0][3] == pytest.approx(3. + (1. - share))
    hourly['temperature_850hPa'] = [1., -3.]
    assert project_aloft(obs, NOW, NOW+timedelta(hours=8), profiles)[0][3] == pytest.approx(3. + (1. - share) - 4. * share)


def _column(levels, elevation=None, lat=47.37, lon=8.94):
    hourly = {'time': [NOW.isoformat(), (NOW+timedelta(hours=8)).isoformat()]}
    for p, (height, change) in levels.items():
        hourly[f'geopotential_height_{p}hPa'] = [height, height]
        hourly[f'temperature_{p}hPa'] = [0., change]
    doc = {'latitude': lat, 'longitude': lon, 'hourly': hourly}
    if elevation is not None:
        doc['elevation'] = elevation
    return doc


def test_pressure_level_below_ground_is_discarded():
    # Säule mit Boden auf 1000 m: 925 hPa (780 m) liegt im Berg und meldet
    # eine erfundene Erwärmung; gültig sind nur 850 und 700 hPa.
    obs = [(47.37, 8.94, 1500., 0., None)]
    doc = _column({925: (780., 8.), 850: (1450., -2.), 700: (3000., -2.)}, elevation=1000.)
    assert project_aloft(obs, NOW, NOW+timedelta(hours=8), [doc])[0][3] == pytest.approx(-2.)
    # Ohne den Geländeschutz würde die unterirdische Fläche nichts ändern,
    # solange die Station zwischen gültigen Flächen liegt — unter der tiefsten
    # gültigen Fläche aber schon: dort darf sie nie einfliessen.
    low = [(47.37, 8.94, 1200., 0., None)]
    assert project_aloft(low, NOW, NOW+timedelta(hours=8), [doc])[0][3] == pytest.approx(-2.)


def test_no_extrapolation_beyond_valid_levels():
    doc = _column({850: (1450., -3.), 700: (3000., -5.)}, elevation=400.)
    # 250 m unter der tiefsten Fläche: deren Änderung wird gehalten, kein Gradient.
    near = [(47.37, 8.94, 1200., 0., None)]
    assert project_aloft(near, NOW, NOW+timedelta(hours=8), [doc])[0][3] == pytest.approx(-3.)
    # 650 m darunter: keine Aussage, Messung bleibt unverändert.
    far = [(47.37, 8.94, 800., 0., None)]
    assert project_aloft(far, NOW, NOW+timedelta(hours=8), [doc])[0][3] == 0.


def test_summit_between_850_and_700_is_interpolated_not_dropped():
    # 2200 m: bisher über 600 m von beiden Flächen entfernt und ohne Trend.
    obs = [(47.249, 9.343, 2200., -4., None)]
    doc = _column({850: (1500., -1.), 700: (3000., -4.)}, elevation=900., lat=47.25, lon=9.34)
    expected = -4. + (-1. + (-3.) * (2200. - 1500.) / 1500.)
    assert project_aloft(obs, NOW, NOW+timedelta(hours=8), [doc])[0][3] == pytest.approx(expected)


def test_nearby_column_outweighs_distant_one():
    obs = [(47.249, 9.343, 2000., 0., None)]
    near = _column({850: (1500., -6.), 700: (3000., -6.)}, elevation=800., lat=47.25, lon=9.34)
    distant = _column({850: (1500., 2.), 700: (3000., 2.)}, elevation=400., lat=47.25, lon=10.0)
    value = project_aloft(obs, NOW, NOW+timedelta(hours=8), [distant, near])[0][3]
    assert -6. <= value < -5.5
    # Jenseits von 60 km zählt eine Säule nur, wenn es keine nähere gibt.
    remote = _column({850: (1500., 2.), 700: (3000., 2.)}, elevation=400., lat=47.25, lon=11.0)
    assert project_aloft(obs, NOW, NOW+timedelta(hours=8), [remote, near])[0][3] == pytest.approx(-6.)


def test_missing_upper_forecast_keeps_measurement():
    obs = [(47.37, 8.94, 1133., 3., 2.)]
    assert project_aloft(obs, NOW, NOW+timedelta(hours=8), []) == obs


def test_dwd_parses_utc_temperature_humidity_and_missing_values():
    data = io.BytesIO()
    with zipfile.ZipFile(data, 'w') as z:
        z.writestr('produkt_zehn_min_tu.txt', 'MESS_DATUM;TT_10;RF_10\n202611292100;3.5;100\n202611292110;-999;99\n')
    rows = parse_dwd(data.getvalue())
    assert len(rows) == 1
    assert rows[0][0] == NOW
    assert rows[0][1] == 3.5
    assert abs(rows[0][2]-3.5) < .001


def test_stale_measurements_and_model_baseline_are_not_used():
    with patch('_obs._SERIES', [(47.55, 9.32, 437., [(NOW-timedelta(minutes=21), 4., 4.)])]):
        assert observations_at(NOW) == []
    assert reference_index([(NOW-timedelta(minutes=46)).isoformat()], NOW) is None


def test_station_network_covers_thurgau_and_north_shore():
    assert {s[0] for s in MCH} >= {'GUT', 'BIZ', 'TAE', 'HOE', 'SAE', 'STK'}
    assert {s[0] for s in DWD} >= {2712, 4094, 6258, 6263}


def test_station_directories_cover_the_whole_map_extent_only():
    import _obs
    assert _obs.MAP_BBOX == (7.4, 46.6, 11.6, 48.6)
    mch = ('station_abbr;station_height_masl;station_coordinates_wgs84_lat;station_coordinates_wgs84_lon\n'
           'BER;553.0;46.990744;7.464061\nCHU;556.0;46.870381;9.530675\nLUG;273.0;46.004217;8.960322\n')
    assert [s[0] for s in _obs.parse_mch_sites(mch)] == ['BER', 'CHU']
    dwd = ('Stations_id von_datum bis_datum Stationshoehe geoBreite geoLaenge Stationsname\n'
           '----------- --------- --------- ------------- --------- --------- -----\n'
           '03927 20040801 20261129            977     47.8009   11.0109 Hohenpeissenberg Bayern Frei\n'
           '00044 20070208 20261129             44     52.9336    8.2370 Grossenkneten Niedersachsen Frei\n'
           '01443 20040801 20250101            237     48.0232    7.8343 Freiburg Baden Frei\n')
    assert _obs.parse_dwd_sites(dwd, NOW.replace(year=2026, month=11, day=29)) == [(3927, 47.8009, 11.0109, 977.)]
    at = {'stations': [
        {'id': '11101', 'lat': 47.499, 'lon': 9.746, 'altitude': 424., 'is_active': True},
        {'id': '11035', 'lat': 48.249, 'lon': 16.356, 'altitude': 198., 'is_active': True},
        {'id': '11105', 'lat': 47.27, 'lon': 9.6, 'altitude': 438., 'is_active': False}]}
    assert _obs.parse_at_sites(at) == [('11101', 47.499, 9.746, 424.)]


def test_directory_only_adds_stations_to_the_verified_core():
    import _obs
    merged = _obs._merge(MCH, [('GUT', 0., 0., 0.), ('BER', 46.99, 7.46, 553.), ('BER', 1., 1., 1.)])
    assert merged[:len(MCH)] == MCH and [s[0] for s in merged[len(MCH):]] == ['BER']
    with patch('_obs.requests.get', side_effect=OSError('offline')):
        assert _obs._mch_sites() == MCH and _obs._dwd_sites() == DWD and _obs._load_at() == []


def test_austrian_series_keep_missing_values_out():
    import _obs
    doc = {'timestamps': ['2026-11-29T22:10+00:00', '2026-11-29T22:20+00:00'], 'features': [
        {'properties': {'station': '11101', 'parameters': {'TL': {'data': [1.9, None]}, 'TP': {'data': [1.2, None]}}}},
        {'properties': {'station': '99999', 'parameters': {'TL': {'data': [5., 5.]}}}}]}
    (la, lo, alt, ser), = _obs.parse_at_series(doc, [('11101', 47.499, 9.746, 424.)])
    assert (la, lo, alt) == (47.499, 9.746, 424.) and [(t, d) for _, t, d in ser] == [(1.9, 1.2)]


def test_late_german_batches_still_reach_the_newest_frame():
    import _obs
    late = [(NOW-timedelta(minutes=40), 3., 2.)]
    with patch('_obs._SERIES', [(47.8, 9.6, 441., late, _obs.DWD_MAX_GAP), (47.55, 9.32, 437., late)]):
        assert observations_at(NOW) == [(47.8, 9.6, 441., 3., 2.)]
    with patch('_obs._SERIES', [(47.8, 9.6, 441., [(NOW-timedelta(minutes=61), 3., 2.)], _obs.DWD_MAX_GAP)]):
        assert observations_at(NOW) == []


def test_distant_station_corrects_its_own_surroundings_and_nothing_else():
    lat = np.array([[46.95, 46.95, 47.55]], dtype=np.float32)
    lon = np.array([[7.45, 8.60, 9.32]], dtype=np.float32)
    dem = np.full((1, 3), 550., dtype=np.float32)
    cold = np.full((1, 3), -1., dtype=np.float32)
    snow = np.ones((1, 3), dtype=np.float32)
    frac, _ = correct_pixels(snow, cold, cold, np.ones((1, 3), dtype=np.float32), lat, lon, dem,
                             [(46.95, 7.45, 550., 4., 4.)])
    assert frac[0, 0] == 0. and frac[0, 1] == 1. and frac[0, 2] == 1.


def test_finer_radar_png_keeps_native_intensity_and_encodes_local_phase():
    rain = np.ones((radar.OUT_H, radar.OUT_W), dtype=np.float32)
    fraction = np.zeros(radar.PHASE_SHAPE, dtype=np.float32)
    fraction[:, :280] = 1.
    fraction[:, 280:560] = .5
    png = np.asarray(Image.open(io.BytesIO(radar.render_png(rain, radar.PRECIP_SCALE, fraction))))
    assert png.shape == (400, 840, 4)
    assert list(png[200, [100, 400, 700], 3]) == [ALPHA_SNOW, ALPHA_SLEET, 255]
    np.testing.assert_array_equal(png[200, 100, :3], png[200, 700, :3])


def test_forecast_png_at_eight_hours_uses_measurement_and_preserves_amounts():
    context = {'now': NOW, 'obs': [(47.5531, 9.3204, 437., 3.5, 3.5)],
               'temp': np.zeros(4), 'dew': np.zeros(4),
               'lats': [46.6, 48.6], 'lons': [7.4, 11.6]}
    kwargs = dict(n_lat=2, n_lon=2, mmh_row_major=[1.]*4, snow_cm_row_major=[.7]*4,
                  elev_row_major=[437.]*4, temp_c_row_major=[0.]*4,
                  raw_temp_row_major=[0.]*4, dew_row_major=[0.]*4)
    with patch('_column_trend.load_profiles', return_value=[]):
        before = np.asarray(Image.open(io.BytesIO(forecast._render_frame_png(**kwargs))))
        after = np.asarray(Image.open(io.BytesIO(forecast._render_frame_png(**kwargs,
            measured_context=context, frame_time=NOW+timedelta(hours=8)))))
    y, x = round((48.6-47.5531)/2*399), round((9.3204-7.4)/4.2*839)
    assert before[y,x,3] == ALPHA_SNOW
    assert after[y,x,3] == 255
    np.testing.assert_array_equal(before[..., :3], after[..., :3])


def test_later_forecast_png_remains_model_only():
    context = {'now': NOW, 'obs': [], 'temp': np.zeros(4), 'dew': np.zeros(4),
               'lats': [46.6, 48.6], 'lons': [7.4, 11.6]}
    kwargs = dict(n_lat=2, n_lon=2, mmh_row_major=[1.]*4, snow_cm_row_major=[.7]*4,
                  elev_row_major=[437.]*4, temp_c_row_major=[0.]*4,
                  raw_temp_row_major=[0.]*4, dew_row_major=[0.]*4)
    raw = forecast._render_frame_png(**kwargs)
    adjusted = forecast._render_frame_png(**kwargs, measured_context=context, frame_time=NOW+timedelta(hours=9))
    assert raw == adjusted