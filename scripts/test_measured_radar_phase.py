"""Measured ground/column -> fine radar/forecast PNG regression tests."""
import io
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
    assert project_aloft(obs, NOW, NOW+timedelta(hours=8), profiles)[0][3] == 3.
    hourly['temperature_850hPa'] = [1., -3.]
    assert project_aloft(obs, NOW, NOW+timedelta(hours=8), profiles)[0][3] == -1.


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