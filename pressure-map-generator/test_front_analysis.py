import unittest
import bz2
from unittest.mock import patch

import numpy as np

import front_analysis as fa

import datetime as dt

import icon_data

LON = np.arange(-30.0, 50.01, 1.0)
LAT = np.arange(20.0, 80.01, 1.0)


def level(u=12.0, amplitude=7.0, at=10.0, width=4.0, tongue=None, hole=None):
    """Warm air east of `at` degrees east, cold air to the west, boundary north-south.

    tongue: the warm air ends that many degrees east of the boundary.
    """
    tw = 285.0 + amplitude * np.tanh((LON - at) / width)
    if tongue is not None:
        tw = tw - amplitude * (1 + np.tanh((LON - at - tongue) / width))
    tw = np.tile(tw, (len(LAT), 1))
    if hole is not None:
        tw[hole] = np.nan
    return {"thetaw": tw, "u": np.full(tw.shape, float(u)), "v": np.zeros(tw.shape)}


def stack(now=None, earlier="same", before="same", **kw):
    now = now or {lev: level(**kw) for lev in (925, 850, 700)}
    pick = lambda v: now if isinstance(v, str) else v
    return {"lon": LON, "lat": LAT, "now": now, "earlier": pick(earlier), "before": pick(before)}


def fronts(st, **options):
    return fa.analyse(st, options)[0]["features"]


def kinds(st, **options):
    return [f["properties"]["type"] for f in fronts(st, **options)]


def mean_lon(f):
    return float(np.mean([p[0] for p in f["geometry"]["coordinates"]]))


def goes_north(f):
    c = f["geometry"]["coordinates"]
    return c[-1][1] > c[0][1]


class ThetaW(unittest.TestCase):
    def test_rises_with_temperature_and_moisture(self):
        self.assertGreater(fa.theta_w(10, 80), fa.theta_w(0, 80))
        self.assertGreater(fa.theta_w(10, 90), fa.theta_w(10, 30))

    def test_saturated_air_at_1000_hpa_keeps_its_temperature(self):
        self.assertAlmostEqual(float(fa.theta_w(15, 100, 1000.0)), 288.15, delta=0.3)

    def test_smoothing_scales_with_the_grid(self):
        self.assertEqual(fa.nsmooth_for(0.75), 8)
        self.assertEqual(fa.nsmooth_for(0.5), 18)
        self.assertEqual(fa.nsmooth_for(1.25), 3)


class Detection(unittest.TestCase):
    def test_westerly_wind_gives_one_cold_front_on_the_warm_edge(self):
        found = fronts(stack(u=12))
        self.assertEqual([f["properties"]["type"] for f in found], ["cold"])
        f = found[0]
        self.assertTrue(10 < mean_lon(f) < 18, mean_lon(f))
        # Symbols point east, into the warm air: right of a northbound line.
        self.assertEqual(f["properties"]["side"], -1 if goes_north(f) else 1)
        self.assertGreater(f["properties"]["length_km"], 3000)

    def test_easterly_wind_gives_a_warm_front_pointing_west(self):
        found = fronts(stack(u=-12))
        self.assertEqual([f["properties"]["type"] for f in found], ["warm"])
        self.assertEqual(found[0]["properties"]["side"], 1 if goes_north(found[0]) else -1)

    def test_no_wind_across_the_boundary_is_stationary(self):
        self.assertEqual(kinds(stack(u=0)), ["stationary"])

    def test_uniform_air_has_no_front(self):
        self.assertEqual(fronts(stack(amplitude=0.0)), [])

    def test_weak_contrast_below_the_reference_thresholds_is_no_front(self):
        self.assertEqual(fronts(stack(amplitude=1.0)), [])

    def test_front_continues_where_850_hpa_is_below_the_ground(self):
        hole = (slice(28, 33), slice(None))
        found = fronts(stack(hole=hole))
        self.assertEqual(len(found), 1)
        self.assertGreater(found[0]["properties"]["length_km"], 3000)

    def test_levels_entirely_below_the_ground_do_not_stop_the_analysis(self):
        now = {850: level(), 925: level(hole=(slice(None), slice(None))), 700: level()}
        self.assertEqual(kinds(stack(now=now)), ["cold"])


class Cores(unittest.TestCase):
    """A chart front needs a sharp core; the masking thresholds alone are not enough."""
    broad = dict(amplitude=7.0, width=7.0)

    def test_broad_contrast_passes_the_masking_but_is_not_drawn(self):
        st = stack(**self.broad)
        self.assertEqual(len(fa.level_candidates(LON, LAT, st["now"][850], fa.DEFAULTS)["fronts"]), 1)
        self.assertEqual(fronts(st, rescue_km=None), [])

    def test_sharp_line_on_925_hpa_keeps_a_shallow_front(self):
        now = {850: level(**self.broad), 925: level(), 700: level(**self.broad)}
        self.assertEqual(kinds(stack(now=now)), ["cold"])

    def test_sharp_line_on_925_hpa_far_away_does_not(self):
        now = {850: level(**self.broad), 925: level(at=-10.0), 700: level(**self.broad)}
        self.assertEqual(fronts(stack(now=now), rescue_km=None), [])

    def test_front_with_a_core_three_hours_ago_may_weaken_a_little(self):
        st = stack(**self.broad)
        core = fa.core_strength(fa.level_candidates(LON, LAT, st["now"][850], fa.DEFAULTS)["fronts"][0], 400.0)
        sharp = {lev: level() for lev in (925, 850, 700)}
        barely = dict(core_t=-core / 0.8, shallow_share=None, rescue_km=None)      # now at 80 % of the core threshold
        self.assertEqual(kinds(stack(earlier=sharp, before=sharp, **self.broad), **barely), ["cold"])
        self.assertEqual(fronts(st, **barely), [])
        self.assertEqual(fronts(stack(earlier=sharp, before=sharp, **self.broad), core_t=-core / 0.5, shallow_share=None, rescue_km=None), [])


class Rescue(unittest.TestCase):
    """A map without any sharp front shows its sharpest lines instead of staying empty."""
    broad = dict(amplitude=7.0, width=7.0)

    def test_map_without_a_sharp_front_draws_the_broad_line_marked_weak(self):
        got = fronts(stack(**self.broad))
        self.assertEqual([f["properties"]["type"] for f in got], ["cold"])
        self.assertTrue(got[0]["properties"]["weak"])

    def test_sharp_front_on_the_map_keeps_the_broad_line_away(self):
        tw = 285.0 + 7.0 * np.tanh((LON + 8.0) / 4.0) + 7.0 * np.tanh((LON - 26.0) / 7.0)
        tw = np.tile(tw, (len(LAT), 1))
        lev = {"thetaw": tw, "u": np.full(tw.shape, 12.0), "v": np.zeros(tw.shape)}
        st = stack(now={k: lev for k in (925, 850, 700)})
        self.assertEqual(len(fa.level_candidates(LON, LAT, lev, fa.DEFAULTS)["fronts"]), 2)
        got = fronts(st, shallow_share=None)
        self.assertEqual(len(got), 1)
        self.assertLess(mean_lon(got[0]), 0.0)
        self.assertNotIn("weak", got[0]["properties"])

    def test_line_far_below_the_core_threshold_is_not_rescued(self):
        st = stack(**self.broad)
        core = fa.core_strength(fa.level_candidates(LON, LAT, st["now"][850], fa.DEFAULTS)["fronts"][0], 400.0)
        self.assertEqual(fronts(st, core_t=-core / 0.5, shallow_share=None), [])     # at 50 %, floor is 55 %

    def test_rescued_line_still_has_to_exist_three_hours_earlier(self):
        far = {lev: level(at=-15.0, **self.broad) for lev in (925, 850, 700)}
        self.assertEqual(fronts(stack(earlier=far, before=far, **self.broad)), [])


class Time(unittest.TestCase):
    def test_front_that_did_not_exist_three_hours_earlier_is_dropped(self):
        near = {lev: level(at=7.0) for lev in (925, 850, 700)}
        far = {lev: level(at=-15.0) for lev in (925, 850, 700)}
        self.assertEqual(len(fronts(stack(earlier=near, before=near))), 1)
        self.assertEqual(fronts(stack(earlier=far, before=far)), [])

    def test_missing_earlier_fields_keep_the_analysis(self):
        self.assertEqual(kinds(stack(earlier=None, before=None)), ["cold"])

    def test_displacement_towards_the_warm_air_makes_a_cold_front_without_wind(self):
        # No wind across the line, but the boundary came 3 degrees from the west in six hours.
        was = {lev: level(u=0, at=7.0) for lev in (925, 850, 700)}
        self.assertEqual(kinds(stack(u=0, before=was)), ["cold"])

    def test_displacement_towards_the_cold_air_makes_a_warm_front_without_wind(self):
        was = {lev: level(u=0, at=13.0) for lev in (925, 850, 700)}
        self.assertEqual(kinds(stack(u=0, before=was)), ["warm"])

    def test_front_that_did_not_move_tempers_the_wind(self):
        # Wind alone says cold front (-3 m/s); the line stayed in place: stationary.
        self.assertEqual(kinds(stack(u=3)), ["stationary"])
        self.assertEqual(kinds(stack(u=3, earlier=None, before=None)), ["cold"])


class Occlusion(unittest.TestCase):
    def flagged(self, **kw):
        _, debug = fa.analyse(stack(**kw))
        return float(np.mean(debug["kept"][0]["occlusion"]))

    def test_warm_tongue_on_both_levels_with_cyclonic_wind_is_a_candidate(self):
        now = {lev: level(tongue=5.0) for lev in (925, 850, 700)}
        for lv in now.values():
            lv["v"] = np.tile((LON - 10.0) * 2.0, (len(LAT), 1))     # cyclonic shear
        st = stack(now=now)
        _, debug = fa.analyse(st)
        east = [f for f in debug["kept"] if np.mean(f["x"]) < 13]
        self.assertGreater(float(np.mean(east[0]["occlusion"])), 0.8)

    def test_step_like_front_is_no_candidate(self):
        self.assertEqual(self.flagged(), 0.0)

    def test_candidates_are_never_drawn_as_occlusions(self):
        now = {lev: level(tongue=5.0) for lev in (925, 850, 700)}
        self.assertNotIn("occluded", kinds(stack(now=now)))


class IconData(unittest.TestCase):
    grid = {"west": 0.0, "east": 2.0, "south": 40.0, "north": 41.0, "step": 1.0}

    def test_v1_pressure_levels_use_pascals_and_run_timestamp(self):
        run = dt.datetime(2026, 12, 4, 6)
        for lev in (925, 850, 700):
            for var in ("t", "relhum", "u", "v"):
                self.assertEqual(icon_data._url(run, 3, var, lev),
                    f"https://opendata.dwd.de/weather/nwp/v1/m/icon/p/{var.upper()}/lvt1/100/lv1/{lev * 100}/r/2026-12-04T06%3A00/s/PT003H00M.grib2")

    def test_v1_surface_and_geometry_paths(self):
        run = dt.datetime(2026, 12, 4, 0)
        for var in ("ps", "pmsl", "tot_prec"):
            self.assertEqual(icon_data._url(run, 6, var, None),
                f"https://opendata.dwd.de/weather/nwp/v1/m/icon/p/{var.upper()}/r/2026-12-04T00%3A00/s/PT006H00M.grib2")
        for var in ("clon", "clat"):
            self.assertEqual(icon_data._url(run, None, var, None),
                f"https://opendata.dwd.de/weather/nwp/v1/m/icon/p/{var.upper()}/r/2026-12-04T00%3A00/s/PT000H00M.grib2")

    def test_cache_distinguishes_parameters_levels_runs_and_steps(self):
        run = dt.datetime(2026, 12, 4, 6)
        urls = [icon_data._url(r, st, var, lev)
                for r in (run, run - dt.timedelta(hours=6))
                for st in (0, 3) for var in ("t", "v") for lev in (850, 700)]
        paths = [icon_data._cache_path(u, "/tmp/icon") for u in urls]
        self.assertEqual(len(set(paths)), 16)
        self.assertEqual(icon_data._cache_path(urls[0], "/tmp/icon"), paths[0])
        self.assertIsNone(icon_data._cache_path(urls[0], None))

    def test_raw_and_legacy_compressed_grib_are_decoded_and_released(self):
        import sys
        from unittest.mock import Mock
        raw = b"GRIB-test-field"
        decoder = Mock()
        decoder.codes_new_from_message.return_value = 123
        decoder.codes_get_values.return_value = np.array([1.0, 2.0])
        with patch.dict(sys.modules, {"eccodes": decoder}):
            for body in (raw, bz2.compress(raw)):
                np.testing.assert_array_equal(icon_data._values("unused", None, body), [1.0, 2.0])
                decoder.codes_new_from_message.assert_called_with(raw)
                decoder.codes_release.assert_called_with(123)

    def test_cells_are_averaged_into_their_box_not_interpolated(self):
        clon = np.array([0.1, -0.2, 0.4, 1.0, 2.6])
        clat = np.array([40.0, 40.3, 39.8, 41.2, 40.0])
        index, shape = icon_data.box_index(clon, clat, self.grid)
        self.assertEqual(index.tolist(), [0, 0, 0, 4, -1])
        mean = icon_data.box_mean(np.array([1.0, 2.0, 6.0, 5.0, 99.0]), index, shape)
        self.assertEqual(mean[0, 0], 3.0)
        self.assertEqual(mean[1, 1], 5.0)
        self.assertTrue(np.isnan(mean[0, 1]))                      # no cell: stays empty

    def test_box_mostly_below_the_ground_is_empty(self):
        index = np.zeros(4, int)
        self.assertTrue(np.isnan(icon_data.box_mean(np.array([1.0, np.nan, np.nan, np.nan]), index, (1, 1))[0, 0]))
        self.assertEqual(icon_data.box_mean(np.array([1.0, 3.0, np.nan, np.nan]), index, (1, 1))[0, 0], 2.0)

    def test_runs_that_reach_the_valid_time_are_tried_newest_first(self):
        plan = icon_data.plan_runs(dt.datetime(2026, 12, 3, 12), dt.datetime(2026, 12, 2, 16, 20))
        self.assertEqual(plan[0], (dt.datetime(2026, 12, 2, 12), 24))
        self.assertEqual(plan[1], (dt.datetime(2026, 12, 2, 6), 30))
        self.assertTrue(all(0 <= step <= icon_data.MAX_STEP_H for _, step in plan))

    def test_past_valid_time_uses_the_run_at_or_before_it(self):
        plan = icon_data.plan_runs(dt.datetime(2026, 12, 2, 9), dt.datetime(2026, 12, 2, 16, 20))
        self.assertEqual(plan[0], (dt.datetime(2026, 12, 2, 6), 3))


class Lines(unittest.TestCase):
    def setUp(self):
        self.opts = dict(fa.DEFAULTS, minlength=250.0)
        y = np.arange(40.0, 60.01, 0.5)
        self.x, self.y = np.zeros_like(y), y

    def sample(self, weak):
        def tfp(x, y):
            out = np.full(len(x), -5e-11)
            out[weak] = 0.0
            return out
        const = lambda v: (lambda x, y: np.full(len(x), v))
        return {"tfp": tfp, "maggrad": const(2e-5), "frspeed": const(-5.0),
                "dtdx": const(1e-5), "dtdy": const(0.0), "vort": const(0.0)}

    def test_break_within_the_search_radius_is_bridged(self):
        found, _ = fa.extract_fronts([(self.x, self.y)], self.sample(slice(20, 22)), self.opts)
        self.assertEqual(len(found), 1)
        self.assertEqual(len(found[0]["x"]), len(self.x))

    def test_break_beyond_the_search_radius_splits_the_line(self):
        found, rejected = fa.extract_fronts([(self.x, self.y)], self.sample(slice(17, 24)), self.opts)
        self.assertEqual(len(found), 2)
        self.assertTrue(any(r["reason"] == "schwach" for r in rejected))

    def test_short_line_is_dropped(self):
        found, rejected = fa.extract_fronts([(self.x[:4], self.y[:4])], self.sample(slice(0, 0)), self.opts)
        self.assertEqual(found, [])
        self.assertEqual(rejected[0]["reason"], "kurz")

    def test_hooked_end_is_cut(self):
        x = np.concatenate([np.zeros(21), np.arange(0.5, 3.01, 0.5)])
        y = np.concatenate([np.arange(40.0, 50.01, 0.5), np.full(6, 50.0)])
        lo, hi = fa.trim_hooks(x, y, 150.0, 60.0)
        self.assertEqual(lo, 0)
        self.assertLessEqual(x[hi], 1.0)
        self.assertGreaterEqual(y[hi], 47.0)

    def test_short_stretch_takes_the_type_of_its_longer_neighbour(self):
        types = ["cold", "cold", "cold", "warm", "cold", "cold"]
        self.assertEqual(fa.merge_short_runs(types, [0, 200, 400, 600, 700, 900], 280), ["cold"] * 6)

    def test_weaker_parallel_line_is_dropped(self):
        strong = {"x": self.x, "y": self.y, "maggrad": np.full(len(self.y), 3e-5)}
        weak = {"x": self.x + 1.5, "y": self.y, "maggrad": np.full(len(self.y), 1e-5)}
        far = {"x": self.x + 15, "y": self.y, "maggrad": np.full(len(self.y), 1e-5)}
        kept, dropped = fa.drop_duplicates([weak, strong, far], fa.DEFAULTS)
        self.assertEqual([k is strong or k is far for k in kept], [True, True])
        self.assertIs(dropped[0], weak)


if __name__ == "__main__":
    unittest.main()
